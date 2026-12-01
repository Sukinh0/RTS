import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import { FIXED_STEP_MS, TICKS_PER_SECOND } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import { dispatchGroupAttack } from '../commands/dispatchGroupAttack';
import { dispatchGroupMove } from '../commands/dispatchGroupMove';
import type { Stance, UnitEntity } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';

function advanceSeconds(simulation: Simulation, seconds: number): void {
  simulation.advance(FIXED_STEP_MS * TICKS_PER_SECOND * seconds);
}

/** An open stretch of the map, far from both bases and the villages. */
function field() {
  const simulation = new Simulation(1);
  const spawn = (team: Team, kind: UnitEntity['kind'], x: number, y = 100) => {
    const unit = simulation.entities.spawnUnit(team, kind, x, y);
    simulation.fog.update();
    return unit;
  };
  const setStance = (unit: UnitEntity, stance: Stance) => simulation.issueCommand(
    { type: 'set-stance', team: unit.team, unitId: unit.id, stance });
  /** An enemy that takes hits but never strikes or moves, to watch the other side alone. */
  const dummy = (team: Team, x: number, y = 100) => {
    const unit = spawn(team, 'soldier', x, y);
    unit.stance = 'passive';
    unit.hp = unit.maxHp = 500;
    return unit;
  };
  return { simulation, spawn, dummy, setStance };
}

describe('combat stances', () => {
  it.each([
    ['soldier', 'alert'], ['archer', 'alert'], ['shieldbearer', 'alert'],
    ['worker', 'passive'], ['builder', 'passive'], ['scout', 'passive'],
  ] as const)('a new %s starts as %s', (kind, stance) => {
    expect(field().spawn('blue', kind, 95).stance).toBe(stance);
  });

  it.each(['blue', 'red'] as const)('only the owner changes a stance (%s)', (team) => {
    const { simulation, spawn } = field();
    const unit = spawn(team, 'soldier', 95);
    const other: Team = team === 'blue' ? 'red' : 'blue';
    expect(simulation.issueCommand({ type: 'set-stance', team: other, unitId: unit.id, stance: 'hold' }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
    expect(simulation.issueCommand({ type: 'set-stance', team, unitId: unit.id, stance: 'hold' }))
      .toEqual({ accepted: true });
    expect(unit.stance).toBe('hold');
  });

  it.each(['blue', 'red'] as const)('alert (%s) goes after an enemy in sight and then returns', (team) => {
    const { simulation, spawn, dummy } = field();
    const soldier = spawn(team, 'soldier', 95);
    const enemy = dummy(team === 'blue' ? 'red' : 'blue', 100);
    advanceSeconds(simulation, 3);
    expect(soldier.x).toBeGreaterThan(95);
    expect(enemy.hp).toBeLessThan(500);
    simulation.entities.remove(enemy.id);
    advanceSeconds(simulation, 8);
    expect([soldier.x, soldier.y]).toEqual([95, 100]);
    expect(simulation.stances.statusFor(soldier.id)).toBeNull();
  });

  it('alert gives up past the leash and goes back', () => {
    const { simulation, spawn, dummy } = field();
    const soldier = spawn('blue', 'soldier', 95);
    const enemy = dummy('red', 100);
    let farthest = 0;
    // The enemy keeps backing away, one cell ahead of the chase.
    for (let x = 101; x <= 125; x += 1) {
      advanceSeconds(simulation, 1);
      simulation.entities.moveUnit(enemy.id, x, 100);
      simulation.fog.update();
      farthest = Math.max(farthest, soldier.x - 95);
    }
    advanceSeconds(simulation, 10);
    expect(farthest).toBeGreaterThan(0);
    expect(farthest).toBeLessThanOrEqual(BALANCE.stances.alertLeash);
    expect([soldier.x, soldier.y]).toEqual([95, 100]);
  });

  it('alert ignores buildings it cannot reach from where it stands', () => {
    const { simulation, spawn } = field();
    const soldier = spawn('blue', 'soldier', 95);
    simulation.entities.createBuilding('red', 'house', 99, 100);
    simulation.fog.update();
    advanceSeconds(simulation, 5);
    expect([soldier.x, soldier.y]).toEqual([95, 100]);
  });

  it('hold shoots what is in range and never walks', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const archer = spawn('blue', 'archer', 95);
    setStance(archer, 'hold');
    const far = dummy('red', 100);
    advanceSeconds(simulation, 5);
    expect([archer.x, far.hp]).toEqual([95, 500]);
    const near = dummy('red', 98, 101);
    advanceSeconds(simulation, 1);
    expect(near.hp).toBeLessThan(500);
    expect(archer.x).toBe(95);
  });

  it('passive does not react, but obeys an attack order', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const soldier = spawn('blue', 'soldier', 95);
    setStance(soldier, 'passive');
    const enemy = dummy('red', 97);
    advanceSeconds(simulation, 5);
    expect([soldier.x, enemy.hp]).toEqual([95, 500]);
    expect(simulation.issueCommand({ type: 'attack', team: 'blue', unitId: soldier.id, targetId: enemy.id }))
      .toEqual({ accepted: true });
    expect(enemy.hp).toBe(495);
  });

  it('an idle unit attacks as soon as an enemy is in range', () => {
    const { simulation, spawn, dummy } = field();
    spawn('blue', 'soldier', 95);
    const enemy = dummy('red', 97);
    simulation.advance(FIXED_STEP_MS);
    expect(enemy.hp).toBe(495);
  });

  it('a move order is not interrupted, and its destination becomes the new origin', () => {
    const { simulation, spawn, dummy } = field();
    const soldier = spawn('blue', 'soldier', 95);
    dummy('red', 100);
    advanceSeconds(simulation, 2);
    expect(simulation.stances.statusFor(soldier.id)).not.toBeNull();
    // The path a click takes: it also keeps an order given during the cooldown.
    dispatchGroupMove(simulation, 'blue', [soldier.id], [80, 100]);
    expect(simulation.stances.statusFor(soldier.id)).toBeNull();
    advanceSeconds(simulation, 20);
    expect([soldier.x, soldier.y]).toEqual([80, 100]);
  });

  it.each(['hold', 'passive'] as const)('switching to %s stops a chase', (stance) => {
    const { simulation, spawn, dummy, setStance } = field();
    const soldier = spawn('blue', 'soldier', 95);
    dummy('red', 100);
    simulation.advance(FIXED_STEP_MS * 2);
    setStance(soldier, stance);
    const stopped = soldier.x;
    advanceSeconds(simulation, 8);
    expect(soldier.x).toBe(stopped);
    expect(simulation.stances.statusFor(soldier.id)).toBeNull();
  });

  it('switching stance does not cancel a plain march', () => {
    const { simulation, spawn, setStance } = field();
    const soldier = spawn('blue', 'soldier', 95);
    simulation.issueCommand({ type: 'move', team: 'blue', unitId: soldier.id, destination: [105, 100] });
    setStance(soldier, 'hold');
    advanceSeconds(simulation, 10);
    expect(soldier.x).toBe(105);
  });
});

describe('shieldbearer', () => {
  it('has more life', () => {
    expect(field().spawn('blue', 'shieldbearer', 95).hp).toBe(35);
  });

  it('on alert walks up to the enemy and touches it without striking', () => {
    const { simulation, spawn, dummy } = field();
    const shield = spawn('blue', 'shieldbearer', 95);
    spawn('blue', 'scout', 94, 101); // his own sight is short; an ally spots for him
    const enemy = dummy('red', 100);
    advanceSeconds(simulation, 8);
    expect(Math.max(Math.abs(shield.x - enemy.x), Math.abs(shield.y - enemy.y))).toBe(1);
    expect(enemy.hp).toBe(500);
  });

  it('does not chase what nobody on his side sees', () => {
    const { simulation, spawn, dummy } = field();
    const shield = spawn('blue', 'shieldbearer', 95);
    dummy('red', 100);
    advanceSeconds(simulation, 5);
    expect(shield.x).toBe(95);
  });

  it('on hold stays put', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const shield = spawn('blue', 'shieldbearer', 95);
    setStance(shield, 'hold');
    dummy('red', 100);
    advanceSeconds(simulation, 5);
    expect(shield.x).toBe(95);
  });

  it.each(['blue', 'red'] as const)('draws the automatic blow within 3 cells (%s defending)', (team) => {
    const { simulation, spawn, dummy, setStance } = field();
    const enemyTeam: Team = team === 'blue' ? 'red' : 'blue';
    const archer = spawn(enemyTeam, 'archer', 95);
    setStance(archer, 'hold');
    const closer = dummy(team, 96, 101);
    const shield = spawn(team, 'shieldbearer', 98);
    setStance(shield, 'hold');
    simulation.combat.update(0);
    expect([closer.hp, shield.hp]).toEqual([500, 27]);
  });

  it('does not hold an enemy more than 3 cells away', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const archer = spawn('red', 'archer', 95);
    setStance(archer, 'hold');
    const closer = dummy('blue', 96, 101);
    setStance(spawn('blue', 'shieldbearer', 99), 'hold');
    simulation.combat.update(0);
    expect(closer.hp).toBe(492);
  });

  it('overrides an attack order, single or in group, and the blow lands on him', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const archer = spawn('red', 'archer', 95);
    const wanted = dummy('blue', 96, 101);
    const shield = spawn('blue', 'shieldbearer', 98);
    setStance(shield, 'hold');
    simulation.issueCommand({ type: 'attack', team: 'red', unitId: archer.id, targetId: wanted.id });
    expect([wanted.hp, shield.hp]).toEqual([500, 27]);
    dispatchGroupAttack(simulation, 'red', [archer.id], wanted.id, { queueOnCooldown: true });
    expect(simulation.combat.manualTargetFor(archer.id)).toBe(shield.id);
  });

  it('makes a melee attacker just out of reach walk to him', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const soldier = spawn('red', 'soldier', 95);
    const wanted = dummy('blue', 95, 101);
    simulation.issueCommand({ type: 'attack', team: 'red', unitId: soldier.id, targetId: wanted.id });
    const shield = spawn('blue', 'shieldbearer', 98);
    setStance(shield, 'hold');
    advanceSeconds(simulation, 8);
    expect(simulation.combat.distance(soldier, shield)).toBeLessThanOrEqual(soldier.range);
    expect(shield.hp).toBeLessThan(35);
  });

  it('does not stop a retreat or wake a passive unit', () => {
    const { simulation, spawn, setStance } = field();
    const retreating = spawn('red', 'soldier', 96);
    const passive = spawn('red', 'worker', 97, 101);
    const shield = spawn('blue', 'shieldbearer', 98);
    setStance(shield, 'hold');
    simulation.issueCommand({ type: 'move', team: 'red', unitId: retreating.id, destination: [85, 100] });
    advanceSeconds(simulation, 12);
    expect(retreating.x).toBe(85);
    expect([shield.hp, passive.x]).toEqual([35, 97]);
  });

  it('pulls a unit that is attack-moving', () => {
    const { simulation, spawn, dummy, setStance } = field();
    const soldier = spawn('red', 'soldier', 104);
    dummy('blue', 97, 103);
    const shield = spawn('blue', 'shieldbearer', 98);
    setStance(shield, 'hold');
    simulation.issueCommand({ type: 'attack-move', team: 'red', unitId: soldier.id, destination: [80, 100] });
    advanceSeconds(simulation, 6);
    expect(shield.hp).toBeLessThan(35);
  });

  it('gets between a ranged enemy and the group on alert', () => {
    const { simulation, spawn, dummy } = field();
    const shield = spawn('blue', 'shieldbearer', 95);
    spawn('blue', 'scout', 94, 101);
    const enemy = dummy('red', 101);
    advanceSeconds(simulation, 10);
    expect(simulation.combat.distance(shield, enemy)).toBeLessThanOrEqual(1.5);
  });
});

describe('taunt marker', () => {
  it('points at the shieldbearer only while the unit is held by it', () => {
    const simulation = new Simulation(1);
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 40, 99);
    const shield = simulation.entities.spawnUnit('red', 'shieldbearer', 42, 99);
    shield.stance = 'hold';
    simulation.fog.update();
    soldier.stance = 'passive';
    expect(simulation.tauntHolding(soldier)).toBeNull();
    soldier.stance = 'hold';
    expect(simulation.tauntHolding(soldier)?.id).toBe(shield.id);
    // Marching away on an order, it is not held.
    soldier.moveTarget = [30, 99];
    expect(simulation.tauntHolding(soldier)).toBeNull();
    soldier.moveTarget = null;
    simulation.entities.moveUnit(shield.id, 50, 99);
    expect(simulation.tauntHolding(soldier)).toBeNull();
  });
});
