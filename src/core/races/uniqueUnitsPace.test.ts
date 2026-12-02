/** The unique units under cell-by-cell movement, where a step and a blow have separate timers. */
import { describe, expect, it } from 'vitest';
import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { strikePauseTicks } from '../systems/CombatSystem';
import type { Race } from './races';
import { seconds } from './testKit';

const ticks = (simulation: Simulation, count: number) => {
  for (let i = 0; i < count; i += 1) simulation.advance(FIXED_STEP_MS);
};

/** A match with an open patch of ground, far from bases and villages. */
function field(race: Race) {
  const simulation = new Simulation(1);
  simulation.setRace('blue', race);
  const open = (): [number, number] => {
    for (let y = 5; y < 190; y++) {
      for (let x = 45; x < 140; x++) {
        if (simulation.entities.isAreaFreeForBuilding(x, y, 24, 7)) return [x + 1, y + 3];
      }
    }
    throw new Error('no open ground');
  };
  const [x, y] = open();
  // Room for whoever the hypnotist takes.
  const base = simulation.entities.get('blue-base')!;
  for (let dx = 6; dx < 20; dx++) {
    if (!simulation.entities.isAreaFreeForBuilding(base.x + dx, base.y, 3, 3)) continue;
    simulation.entities.createBuilding('blue', 'barracks', base.x + dx, base.y);
    break;
  }
  const put = (team: Team, kind: UnitKind, px: number, py: number): UnitEntity => {
    const unit = simulation.entities.spawnUnit(team, kind, px, py);
    simulation.fog.update();
    return unit;
  };
  const march = (unit: UnitEntity, to: [number, number]) => simulation.issueCommand({
    type: 'move', team: unit.team as Team, unitId: unit.id, destination: to,
  });
  return { simulation, x, y, put, march };
}

describe('ambusher at the new pace', () => {
  it('strikes with double damage an enemy marching past its hiding place', () => {
    const { simulation, x, y, put, march } = field('raffitz');
    const ambusher = put('blue', 'ambusher', x + 8, y);
    seconds(simulation, 4);
    expect(ambusher.hidden).toBe(true);
    const runner = put('red', 'soldier', x, y + 1);
    runner.stance = 'passive';
    expect(march(runner, [x + 18, y + 1]).accepted).toBe(true);
    seconds(simulation, 5);
    expect(runner.x).toBe(x + 18);
    expect(runner.hp).toBe(runner.maxHp - ambusher.damage * 2);
  });

  it('stays in sight during a whole march, between one step and the next', () => {
    const { simulation, x, y, put, march } = field('raffitz');
    const ambusher = put('blue', 'ambusher', x, y);
    expect(march(ambusher, [x + 20, y]).accepted).toBe(true);
    while (ambusher.moveTarget) {
      ticks(simulation, 1);
      expect(ambusher.hidden).toBeFalsy();
    }
    seconds(simulation, 3.1);
    expect(ambusher.hidden).toBe(true);
  });

  it('is held by the strike pause before it can walk away', () => {
    const { simulation, x, y, put, march } = field('raffitz');
    const ambusher = put('blue', 'ambusher', x + 5, y);
    const enemy = put('red', 'shieldbearer', x + 7, y);
    enemy.stance = 'hold';
    seconds(simulation, 4);
    simulation.entities.moveUnit(enemy.id, x + 6, y);
    simulation.fog.update();
    simulation.combat.drainEvents();
    ticks(simulation, 1);
    expect(simulation.combat.drainEvents().some((event) => event.attackerId === ambusher.id)).toBe(true);
    expect(march(ambusher, [x, y]).accepted).toBe(true);
    ticks(simulation, strikePauseTicks('ambusher') - 1);
    expect(ambusher.x).toBe(x + 5);
    ticks(simulation, 1);
    expect(ambusher.x).toBe(x + 4);
  });
});

describe('hypnotist at the new pace', () => {
  it('walks to a target on an order given right after a step', () => {
    const { simulation, x, y, put, march } = field('tengui');
    const hypnotist = put('blue', 'hypnotist', x, y);
    const target = put('red', 'shieldbearer', x + 6, y);
    target.stance = 'passive';
    expect(march(hypnotist, [x + 2, y]).accepted).toBe(true);
    ticks(simulation, 2);
    expect(hypnotist.x).toBe(x + 1);
    expect(simulation.issueCommand({ type: 'hypnotize', team: 'blue', unitId: hypnotist.id, targetId: target.id }))
      .toEqual({ accepted: true });
    expect(hypnotist.moveTarget).not.toBeNull();
    seconds(simulation, 4);
    expect(target.team).toBe('blue');
  });

  it('stops a marching target it takes, which then obeys its new side at once', () => {
    const { simulation, x, y, put, march } = field('tengui');
    const hypnotist = put('blue', 'hypnotist', x, y);
    const target = put('red', 'shieldbearer', x + 2, y);
    expect(simulation.issueCommand({ type: 'hypnotize', team: 'blue', unitId: hypnotist.id, targetId: target.id }).accepted)
      .toBe(true);
    seconds(simulation, 2.1);
    expect(target.team).toBe('blue');
    expect(target.moveTarget).toBeNull();
    expect(march(target, [x + 12, y]).accepted).toBe(true);
    seconds(simulation, 3);
    expect(target.x).toBe(x + 12);
  });
});

describe('strategist at the new pace', () => {
  it('shortens the wait between blows and leaves the strike pause as it is', () => {
    const { simulation, x, y, put } = field('puggnas');
    const archer = put('blue', 'archer', x, y);
    put('blue', 'strategist', x, y + 2);
    const enemy = put('red', 'shieldbearer', x + 3, y);
    enemy.stance = 'hold';
    simulation.combat.drainEvents();
    ticks(simulation, 1);
    const blow = simulation.combat.drainEvents().find((event) => event.attackerId === archer.id)!;
    expect(archer.cooldownUntilTick - blow.tick).toBe(100);
    expect(archer.moveReadyTick - blow.tick).toBe(strikePauseTicks('archer'));
  });
});
