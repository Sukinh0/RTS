import { describe, expect, it } from 'vitest';
import type { Team } from '../../map/MapGrid';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { seconds } from '../races/testKit';
import {
  combatMicro, focusTarget, kiteSpot, knightMayHit, MAX_MELEE_PER_TARGET, siegeOrders, splitTargets,
} from './combatMicro';
import { harassShouldRetreat, harassSize, harassTarget, pickHarassers } from './harass';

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

describe('combat micro', () => {
  it('never puts more than three melee attackers on the same 1×1 enemy while others are free', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const attackers = Array.from({ length: 6 }, (_, i) => put(simulation, 'blue', 'soldier', x + (i % 2), y + Math.floor(i / 2)));
    const front = [put(simulation, 'red', 'soldier', x + 4, y), put(simulation, 'red', 'soldier', x + 4, y + 1)];
    const orders = splitTargets(attackers, front, new Map());
    const perTarget = new Map<string, number>();
    for (const target of orders.values()) perTarget.set(target, (perTarget.get(target) ?? 0) + 1);
    expect(orders.size).toBe(6);
    expect([...perTarget.values()]).toEqual([3, 3]);
    expect(Math.max(...perTarget.values())).toBeLessThanOrEqual(MAX_MELEE_PER_TARGET);
  });

  it('has the archers shoot the most valuable enemy in range, the weakest first', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const archer = put(simulation, 'blue', 'archer', x, y);
    const soldier = put(simulation, 'red', 'soldier', x + 2, y);
    const enemyArcher = put(simulation, 'red', 'archer', x + 3, y);
    const weak = put(simulation, 'red', 'archer', x + 3, y + 1);
    weak.hp = 1;
    const far = put(simulation, 'red', 'hypnotist', x + 8, y);
    expect(focusTarget(archer, [soldier, enemyArcher, weak, far])?.id).toBe(weak.id);
    expect(focusTarget(archer, [far])).toBeNull();
  });

  it('steps an archer back only while its weapon recovers and a melee enemy is on top of it', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const archer = put(simulation, 'blue', 'archer', x + 5, y + 3);
    const enemy = put(simulation, 'red', 'soldier', x + 6, y + 3);
    archer.cooldownUntilTick = 100;
    expect(kiteSpot(simulation, archer, [enemy], 200)).toBeNull();
    const spot = kiteSpot(simulation, archer, [enemy], 50)!;
    expect(spot[0]).toBeLessThan(archer.x);
    enemy.x = x + 12;
    expect(kiteSpot(simulation, archer, [enemy], 50)).toBeNull();
  });

  it('keeps the knight off a shieldbearer while an archer is within reach outside its taunt', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const knight = put(simulation, 'blue', 'knight', x, y);
    const shield = put(simulation, 'red', 'shieldbearer', x + 2, y);
    const archer = put(simulation, 'red', 'archer', x + 8, y + 3);
    expect(knightMayHit(knight, shield, [shield, archer])).toBe(false);
    expect(knightMayHit(knight, shield, [shield])).toBe(true);
    // Covered by the shieldbearer's taunt, the archer is no free target.
    archer.x = x + 3;
    archer.y = y + 1;
    expect(knightMayHit(knight, shield, [shield, archer])).toBe(true);
  });

  it('splits the group at the enemy base: half on the base, half on what feeds it', () => {
    const simulation = new Simulation(1);
    const base = simulation.entities.get('red-base')!;
    const barracks = simulation.entities.createBuilding('red', 'barracks', base.x - 8, base.y);
    const group = Array.from({ length: 6 }, (_, i) => put(simulation, 'blue', 'soldier', base.x - 4, base.y + i));
    const orders = siegeOrders(group, base as never, [barracks]);
    const targets = [...orders.values()];
    expect(targets.filter((t) => t === base.id)).toHaveLength(3);
    expect(targets.filter((t) => t === barracks.id)).toHaveLength(3);
  });

  it('gives orders in a real skirmish, and nothing when no enemy is near', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const mine = [put(simulation, 'blue', 'soldier', x, y), put(simulation, 'blue', 'soldier', x, y + 1), put(simulation, 'blue', 'archer', x - 2, y)];
    const visible = [put(simulation, 'red', 'soldier', x + 4, y), put(simulation, 'red', 'soldier', x + 4, y + 1)];
    expect(combatMicro(simulation, 'blue', simulation.clock.ticks, mine, visible)).toBeGreaterThan(0);
    expect(combatMicro(simulation, 'blue', simulation.clock.ticks, mine, [])).toBe(0);
    seconds(simulation, 3);
  });
});

describe('harass group', () => {
  it('needs a home guard, prefers knights and grows to three with a bigger army', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const kinds: UnitKind[] = ['soldier', 'soldier', 'soldier', 'soldier', 'knight', 'soldier'];
    const army = kinds.map((kind, i) => put(simulation, 'blue', kind, x + i, y));
    expect(pickHarassers(army.slice(0, 5))).toBeNull();
    const picked = pickHarassers(army)!;
    expect(picked).toHaveLength(2);
    expect(picked[0].kind).toBe('knight');
    expect(harassSize(6)).toBe(2);
    expect(harassSize(9)).toBe(3);
  });

  it('goes for workers no tower covers, and falls back when outnumbered by one', () => {
    const simulation = new Simulation(1);
    const [x, y] = openGround(simulation);
    const near = put(simulation, 'red', 'worker', x + 5, y);
    const covered = put(simulation, 'red', 'worker', x + 2, y);
    const from = { x, y };
    expect(harassTarget(from, [near, covered], (e) => e.x === covered.x)?.id).toBe(near.id);
    expect(harassTarget(from, [covered], () => true)).toBeNull();
    expect(harassShouldRetreat(2, 2)).toBe(false);
    expect(harassShouldRetreat(3, 2)).toBe(true);
  });
});
