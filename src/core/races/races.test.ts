import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import { TICKS_PER_SECOND } from '../../config/runtime';
import { Simulation } from '../game/Simulation';
import { buildingCost, unitCost } from './races';

const match = (race: 'raffitz' | 'tengui' | 'puggnas' | null) => {
  const sim = new Simulation(1);
  sim.setRace('blue', race);
  return sim;
};

describe('race bonuses', () => {
  it('keeps the numbers of the game for a side without a race', () => {
    expect(unitCost(null, 'soldier')).toEqual({ coins: BALANCE.units.soldier.coins, wood: 0 });
    expect(buildingCost(null, 'tower')).toEqual({ coins: 200, wood: 150, stone: 100 });
    expect(match(null).instantSpawn('blue', 'soldier')!.maxHp).toBe(BALANCE.units.soldier.hp);
  });

  it('makes Tengui fighters tougher and dearer, not their civilians', () => {
    const sim = match('tengui');
    expect(sim.instantSpawn('blue', 'soldier')).toMatchObject({ hp: 17, maxHp: 17 });
    expect(sim.instantSpawn('blue', 'worker')).toMatchObject({ maxHp: 10 });
    expect(sim.instantSpawn('red', 'soldier')).toMatchObject({ maxHp: BALANCE.units.soldier.hp });
    expect(unitCost('tengui', 'archer')).toEqual({ coins: 216, wood: 0 });
    expect(unitCost('tengui', 'worker')).toEqual({ coins: 150, wood: 0 });
  });

  it('gives Puggnas cheaper buildings, rounded up', () => {
    expect(buildingCost('puggnas', 'house')).toEqual({ coins: 113, wood: 75, stone: 0 });
    expect(buildingCost('puggnas', 'barracks')).toEqual({ coins: 150, wood: 90, stone: 0 });
    expect(buildingCost('puggnas', 'barricade')).toEqual({ coins: 0, wood: 8, stone: 4 });
  });

  it('lets Puggnas buildings reveal further', () => {
    const revealed = (sim: Simulation) => {
      let cells = 0;
      for (let y = 0; y < sim.map.height; y++) {
        for (let x = 0; x < sim.map.width; x++) if (sim.fog.stateAt('blue', x, y) !== 'unknown') cells++;
      }
      return cells;
    };
    expect(revealed(match('puggnas'))).toBeGreaterThan(revealed(match(null)));
  });

  it.each([[null, 30], ['raffitz', 24]] as const)('pays a mine cycle for %s after %d seconds', (race, seconds) => {
    const sim = match(race);
    const [worker] = sim.entities.all().filter((e) => e.category === 'unit' && e.team === 'blue');
    const mine = findCell(sim, 'mine');
    // Put the worker beside the mine and reveal it, so only the cycle is measured.
    const spot = freeNeighbour(sim, mine);
    expect(sim.entities.moveUnit(worker.id, ...spot)).toBe(true);
    sim.fog.update();
    expect(sim.issueCommand({ type: 'mine', team: 'blue', unitId: worker.id, target: mine }).accepted).toBe(true);
    // The other worker stays idle and earns 1 a second; a mine cycle is a jump of 50.
    const payouts: number[] = [];
    let previous = sim.teams.blue.coins;
    while (payouts.length < 2 && sim.clock.ticks < 90 * TICKS_PER_SECOND) {
      sim.advance(1000 / TICKS_PER_SECOND);
      if (sim.teams.blue.coins - previous >= BALANCE.economy.mine.coinsPerCycle) payouts.push(sim.clock.ticks);
      previous = sim.teams.blue.coins;
    }
    // Measured between two payouts, so the time to get started does not count.
    expect((payouts[1] - payouts[0]) / TICKS_PER_SECOND).toBe(seconds);
  });

  it('only allows choosing a race before the match starts', () => {
    const sim = match(null);
    sim.advance(100);
    expect(() => sim.setRace('blue', 'tengui')).toThrow();
  });
});

function findCell(sim: Simulation, terrain: string): [number, number] {
  const base = sim.entities.get('blue-base')!;
  let best: [number, number] | null = null;
  for (let y = 0; y < sim.map.height; y++) {
    for (let x = 0; x < sim.map.width; x++) {
      if (sim.map.cellAt(x, y)?.terrain !== terrain) continue;
      if (!best || Math.hypot(x - base.x, y - base.y) < Math.hypot(best[0] - base.x, best[1] - base.y)) best = [x, y];
    }
  }
  return best!;
}

function freeNeighbour(sim: Simulation, [x, y]: [number, number]): [number, number] {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
    if (sim.entities.isFreeForUnit(x + dx, y + dy, '')) return [x + dx, y + dy];
  }
  throw new Error('no free cell beside the mine');
}
