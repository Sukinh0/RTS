import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { choose, hold, seconds } from './testKit';

describe('match statistics of village income', () => {
  it.each([null, 'raffitz'] as const)('counts what a colonized village pays exactly once (race: %s)', (race) => {
    const simulation = new Simulation(1);
    simulation.setRace('blue', race);
    // Without units, the village is the only income.
    for (const unit of simulation.entities.all()) if (unit.category === 'unit') simulation.entities.remove(unit.id);
    hold(simulation, 'blue', 'village-blue');
    choose(simulation, 'blue', 'village-blue', 'colonize');
    const stock = { ...simulation.teams.blue };
    seconds(simulation, 31);
    const stats = simulation.stats.snapshot().blue;
    const gained = simulation.teams.blue.coins - stock.coins;
    expect(gained).toBeGreaterThan(0);
    expect(stats.coinsCollected).toBe(gained);
    expect(stats.woodCollected).toBe(simulation.teams.blue.wood - stock.wood);
    expect(stats.stoneCollected).toBe(simulation.teams.blue.stone - stock.stone);
  });
});
