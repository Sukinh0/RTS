import { describe, expect, it } from 'vitest';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import type { Team } from '../../map/MapGrid';
import type { Race } from './races';
import { choose, hold, seconds } from './testKit';

function match(race: Race | null) {
  const simulation = new Simulation(1);
  simulation.setRace('blue', race);
  Object.assign(simulation.teams.blue, { coins: 2000, wood: 500 });
  return simulation;
}

/** An open patch of ground, so units can be put at exact distances. */
function openGround(simulation: Simulation): [number, number] {
  for (let y = 5; y < 190; y++) {
    for (let x = 45; x < 150; x++) {
      if (simulation.entities.isAreaFreeForBuilding(x, y, 14, 7)) return [x + 1, y + 3];
    }
  }
  throw new Error('no open ground');
}

function put(simulation: Simulation, team: Team, kind: UnitKind, x: number, y: number): UnitEntity {
  const unit = simulation.entities.spawnUnit(team, kind, x, y);
  simulation.fog.update();
  return unit;
}

function barracks(simulation: Simulation) {
  const base = simulation.entities.get('blue-base')!;
  for (let dx = 6; dx < 20; dx++) {
    if (simulation.entities.isAreaFreeForBuilding(base.x + dx, base.y, 3, 3)) {
      return simulation.entities.createBuilding('blue', 'barracks', base.x + dx, base.y);
    }
  }
  throw new Error('no room');
}

describe('unique units at the barracks', () => {
  it.each([
    ['raffitz', 'ambusher', 180], ['tengui', 'hypnotist', 400], ['puggnas', 'strategist', 300],
  ] as const)('%s trains the %s and nobody else does', (race, kind, cost) => {
    for (const other of ['raffitz', 'tengui', 'puggnas', null] as const) {
      const simulation = match(other);
      const result = simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks(simulation).id, unitKind: kind });
      expect(result.accepted).toBe(other === race);
      if (other !== race) continue;
      expect(simulation.teams.blue.coins).toBe(2000 - cost);
      seconds(simulation, 9);
      expect(simulation.entities.all().some((e) => e.kind === kind)).toBe(true);
      expect(simulation.production.getCapacity('blue').militaryUnits).toBe(1);
    }
  });
});

describe('ambusher', () => {
  it('hides after standing still, and is then seen only from up close', () => {
    const simulation = match('raffitz');
    const [x, y] = openGround(simulation);
    const ambusher = put(simulation, 'blue', 'ambusher', x, y);
    put(simulation, 'red', 'scout', x + 5, y);
    seconds(simulation, 2);
    expect(simulation.fog.isEntityVisible('red', ambusher)).toBe(true);
    seconds(simulation, 2);
    expect(ambusher.hidden).toBe(true);
    expect(simulation.fog.isEntityVisible('red', ambusher)).toBe(false);
    expect(simulation.fog.isEntityVisible('blue', ambusher)).toBe(true);
    const near = put(simulation, 'red', 'shieldbearer', x + 3, y);
    expect(simulation.fog.isEntityVisible('red', ambusher)).toBe(true);
    simulation.entities.remove(near.id);
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: ambusher.id, destination: [x, y + 2] }).accepted).toBe(true);
    seconds(simulation, 0.1);
    expect(ambusher.hidden).toBe(false);
  });

  it('doubles only the first strike out of hiding', () => {
    const simulation = match('raffitz');
    const [x, y] = openGround(simulation);
    const ambusher = put(simulation, 'blue', 'ambusher', x, y);
    seconds(simulation, 4);
    const enemy = put(simulation, 'red', 'shieldbearer', x + 1, y);
    ambusher.cooldownUntilTick = 0;
    // The shield sends part of the blow back, so only the damage dealt is measured.
    seconds(simulation, 0.1);
    expect(enemy.hp).toBe(enemy.maxHp - 10);
    expect(ambusher.hidden).toBe(false);
    ambusher.hp = ambusher.maxHp;
    seconds(simulation, 3.1);
    expect(enemy.hp).toBe(enemy.maxHp - 15);
    // With the enemy still in reach it cannot hide again; once alone, it can.
    ambusher.hp = ambusher.maxHp;
    seconds(simulation, 2);
    expect(ambusher.hidden).toBe(false);
    simulation.entities.remove(enemy.id);
    seconds(simulation, 3.1);
    expect(ambusher.hidden).toBe(true);
  });
});

describe('strategist', () => {
  it('speeds up attacks within 5 cells by 20%, without stacking', () => {
    const simulation = match('puggnas');
    const [x, y] = openGround(simulation);
    const soldier = put(simulation, 'blue', 'soldier', x, y);
    expect(simulation.abilities.attackSpeed(soldier)).toBe(1);
    put(simulation, 'blue', 'strategist', x + 5, y);
    put(simulation, 'blue', 'strategist', x + 4, y);
    expect(simulation.abilities.attackSpeed(soldier)).toBeCloseTo(1.2);
    put(simulation, 'red', 'shieldbearer', x, y + 1);
    soldier.cooldownUntilTick = 0;
    simulation.combat.drainEvents();
    seconds(simulation, 0.1);
    const blow = simulation.combat.drainEvents().find((event) => event.attackerId === soldier.id)!;
    // 3 s between blows becomes 2.5 s.
    expect(soldier.cooldownUntilTick - blow.tick).toBe(75);
  });
});

describe('hypnotist', () => {
  function setup(targetKind: UnitKind = 'soldier', distance = 2) {
    const simulation = match('tengui');
    barracks(simulation);
    const [x, y] = openGround(simulation);
    const hypnotist = put(simulation, 'blue', 'hypnotist', x, y);
    const target = put(simulation, 'red', targetKind, x + distance, y);
    // The enemy only stands there.
    target.damage = 0;
    const order = () => simulation.issueCommand({ type: 'hypnotize', team: 'blue', unitId: hypnotist.id, targetId: target.id });
    return { simulation, hypnotist, target, order, x, y };
  }

  it('takes the target for good after 2 seconds, even if the hypnotist then dies', () => {
    const { simulation, hypnotist, target, order } = setup();
    expect(order()).toEqual({ accepted: true });
    seconds(simulation, 1.5);
    expect(target.team).toBe('red');
    seconds(simulation, 1);
    expect(target.team).toBe('blue');
    expect(simulation.production.getCapacity('blue').militaryUnits).toBe(2);
    expect(simulation.abilities.rechargeSeconds(hypnotist.id, simulation.clock.ticks)).toBeGreaterThan(11);
    simulation.entities.remove(hypnotist.id);
    seconds(simulation, 1);
    expect(target.team).toBe('blue');
    expect(simulation.issueCommand({
      type: 'move', team: 'blue', unitId: target.id, destination: [target.x, target.y + 1],
    }).accepted).toBe(true);
  });

  it.each([['hypnotist'], ['strategist']] as const)('cannot take a %s', (kind) => {
    expect(setup(kind).order()).toEqual({ accepted: false, reason: 'target-immune' });
  });

  it('walks up to a target out of range and then takes it', () => {
    const { simulation, hypnotist, target, order } = setup('soldier', 5);
    expect(order()).toEqual({ accepted: true });
    expect(simulation.abilities.pursuitOf(hypnotist.id)).toBe(target.id);
    expect(simulation.abilities.channelOf(hypnotist.id, simulation.clock.ticks)).toBeNull();
    seconds(simulation, 5);
    expect(target.team).toBe('blue');
    expect(Math.hypot(target.x - hypnotist.x, target.y - hypnotist.y)).toBeLessThanOrEqual(2);
  });

  it('follows a target that moves away while it walks', () => {
    const { simulation, target, order, x, y } = setup('soldier', 5);
    order();
    // The target steps aside before the first cell chosen is reached.
    simulation.entities.moveUnit(target.id, x + 5, y + 3);
    seconds(simulation, 8);
    expect(target.team).toBe('blue');
  });

  it('calls off the walk on any other order, without spending the recharge', () => {
    const { simulation, hypnotist, target, order, x, y } = setup('soldier', 6);
    order();
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: hypnotist.id, destination: [x, y + 2] }).accepted)
      .toBe(true);
    expect(simulation.abilities.pursuitOf(hypnotist.id)).toBeNull();
    seconds(simulation, 6);
    expect(target.team).toBe('red');
    expect([hypnotist.x, hypnotist.y]).toEqual([x, y + 2]);
    // Classic fog: the target must be in live sight, not just on ground seen earlier.
    simulation.entities.spawnUnit('blue', 'scout', target.x, target.y - 1);
    simulation.fog.update();
    expect(order()).toEqual({ accepted: true });
  });

  it('gives up on a target that goes out of sight, without spending the recharge', () => {
    const { simulation, hypnotist, target, order, x, y } = setup('soldier', 5);
    order();
    simulation.entities.moveUnit(target.id, x + 13, y);
    simulation.fog.update();
    expect(simulation.fog.isEntityVisible('blue', target)).toBe(false);
    seconds(simulation, 0.1);
    expect(simulation.abilities.pursuitOf(hypnotist.id)).toBeNull();
    expect(simulation.abilities.rechargeSeconds(hypnotist.id, simulation.clock.ticks)).toBe(0);
  });

  it('needs a free slot for a target that used one', () => {
    const { simulation, order, x, y } = setup();
    for (let i = 0; i < 5; i++) put(simulation, 'blue', 'soldier', x + i, y + 3);
    expect(order()).toEqual({ accepted: false, reason: 'military-capacity-reached' });
  });

  it('fails when the target gets away, and is ready again 5 seconds later', () => {
    const { simulation, target, order, x, y } = setup();
    order();
    seconds(simulation, 1);
    simulation.entities.moveUnit(target.id, x + 6, y);
    seconds(simulation, 0.1);
    simulation.entities.moveUnit(target.id, x + 2, y);
    expect(order()).toEqual({ accepted: false, reason: 'cooldown' });
    seconds(simulation, 5);
    expect(order()).toEqual({ accepted: true });
    expect(target.team).toBe('red');
  });

  it('keeps a hypnotized village fighter free of barracks room', () => {
    const simulation = match('tengui');
    hold(simulation, 'red', 'village-blue');
    choose(simulation, 'red', 'village-blue', 'ally');
    seconds(simulation, 0.1);
    const [levyId] = [...simulation.villages.stateOf('village-blue')!.levy];
    const target = simulation.entities.get(levyId) as UnitEntity;
    simulation.movement.cancel(target.id);
    target.attackMoveTarget = null;
    target.damage = 0;
    const [x, y] = openGround(simulation);
    simulation.entities.moveUnit(target.id, x + 1, y);
    const hypnotist = put(simulation, 'blue', 'hypnotist', x, y);
    // No barracks at all, so there is no room, yet a village fighter needs none.
    expect(simulation.issueCommand({
      type: 'hypnotize', team: 'blue', unitId: hypnotist.id, targetId: target.id,
    })).toEqual({ accepted: true });
    seconds(simulation, 2.1);
    expect(target.team).toBe('blue');
    expect(simulation.villages.stateOf('village-blue')!.levy.has(target.id)).toBe(false);
    expect(simulation.production.getCapacity('blue').militaryUnits).toBe(1);
  });
});
