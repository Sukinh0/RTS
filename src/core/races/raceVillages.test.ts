import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import type { Race } from './races';
import { choose, hold, seconds } from './testKit';

const match = (race: Race | null) => {
  const simulation = new Simulation(1);
  simulation.setRace('blue', race);
  return simulation;
};

/** What one village pays over one interval, with the starting workers taken off the map. */
function payOf(race: Race | null, villageId: string) {
  const simulation = match(race);
  for (const unit of simulation.entities.all()) if (unit.category === 'unit') simulation.entities.remove(unit.id);
  hold(simulation, 'blue', villageId);
  choose(simulation, 'blue', villageId, 'colonize');
  const before = { ...simulation.teams.blue };
  seconds(simulation, 10.5);
  const after = simulation.teams.blue;
  return [after.coins - before.coins, after.wood - before.wood, after.stone - before.stone];
}

describe('colonized villages by race', () => {
  it.each([
    [null, 'village-blue', [20, 10, 6]],
    ['raffitz', 'village-blue', [30, 10, 9]],
    ['raffitz', 'village-center-1', [60, 20, 18]],
    ['puggnas', 'village-blue', [35, 10, 6]],
    ['puggnas', 'village-center-1', [70, 20, 12]],
    ['tengui', 'village-center-1', [0, 0, 0]],
  ] as const)('%s at %s pays %j', (race, village, expected) => {
    expect(payOf(race, village)).toEqual(expected);
  });
});

describe('allied villages by race', () => {
  const levy = (race: Race, villageId: string, wait: number) => {
    const simulation = match(race);
    hold(simulation, 'blue', villageId);
    choose(simulation, 'blue', villageId, 'ally');
    seconds(simulation, wait);
    return [...simulation.villages.stateOf(villageId)!.levy].map((id) => simulation.entities.get(id)!);
  };

  it('gives Raffitz a bigger band', () => {
    expect(levy('raffitz', 'village-blue', 100)).toHaveLength(6);
  });

  it('gives Tengui a few disciples, tougher than their own trained soldiers', () => {
    const disciples = levy('tengui', 'village-blue', 70);
    expect(disciples).toHaveLength(2);
    expect(disciples[0]).toMatchObject({ kind: 'soldier', hp: 27, maxHp: 27, damage: 6 });
  });

  it('gives Puggnas far-seeing vassals of two kinds', () => {
    const vassals = levy('puggnas', 'village-blue', 100);
    expect(vassals.map((u) => u.category === 'unit' && `${u.kind}:${u.vision}`).sort())
      .toEqual(['archer:9', 'archer:9', 'soldier:8', 'soldier:8']);
  });
});

describe('Tengui sanctuaries', () => {
  it('give no aura without a sanctuary, nor to other races', () => {
    expect(match('tengui').sanctuaries.circles('blue')).toEqual([]);
    const other = match('puggnas');
    hold(other, 'blue', 'village-blue');
    choose(other, 'blue', 'village-blue', 'colonize');
    expect(other.sanctuaries.circles('blue')).toEqual([]);
  });

  it('grow every circle with each sanctuary and shrink at once when one is lost', () => {
    const simulation = match('tengui');
    hold(simulation, 'blue', 'village-blue');
    choose(simulation, 'blue', 'village-blue', 'colonize');
    expect(simulation.sanctuaries.circles('blue').map((c) => c.radius)).toEqual([15, 15]);
    hold(simulation, 'blue', 'village-center-1');
    choose(simulation, 'blue', 'village-center-1', 'colonize');
    expect(simulation.sanctuaries.circles('blue').map((c) => c.radius)).toEqual([20, 20, 20]);
    hold(simulation, 'red', 'village-center-1');
    expect(simulation.sanctuaries.circles('blue').map((c) => c.radius)).toEqual([15, 15]);
  });

  it('centre the circles wherever the base and the village stand', () => {
    const simulation = match('tengui');
    hold(simulation, 'blue', 'village-center-2');
    choose(simulation, 'blue', 'village-center-2', 'colonize');
    const [base, village] = ['blue-base', 'village-center-2'].map((id) => simulation.entities.get(id)!);
    expect(simulation.sanctuaries.circles('blue').map((c) => [c.x, c.y]))
      .toEqual([[base.x + 1.5, base.y + 1.5], [village.x + 1.5, village.y + 1.5]]);
  });

  it('heal a quarter of a unit\'s life every ten seconds, once even where circles overlap', () => {
    const simulation = match('tengui');
    hold(simulation, 'blue', 'village-blue');
    choose(simulation, 'blue', 'village-blue', 'colonize');
    const base = simulation.entities.get('blue-base')!;
    const inside = simulation.instantSpawn('blue', 'soldier', base.x + 6, base.y)!;
    const outside = simulation.instantSpawn('blue', 'soldier', 100, 20)!;
    inside.hp = outside.hp = 1;
    seconds(simulation, 9.5);
    expect(inside.hp).toBe(1);
    seconds(simulation, 1);
    expect(inside.hp).toBe(1 + Math.ceil(inside.maxHp * 0.25));
    expect(outside.hp).toBe(1);
    seconds(simulation, 50);
    expect(inside.hp).toBe(inside.maxHp);
  });
});
