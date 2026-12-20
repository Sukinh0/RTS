/** The lookout post: vision only, no attack, cheap and capped. */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { BALANCE } from '../../config/balance';

describe('lookout post', () => {
  const config = BALANCE.buildings.lookout as { vision: number; maxPerTeam: number } & Record<string, unknown>;

  it('has no garrison, so it never attacks', () => {
    expect((config as { garrison?: unknown }).garrison).toBeUndefined();
    expect(config.vision).toBeGreaterThan(BALANCE.buildings.tower.vision);
  });

  it('reveals far ground once finished, and nothing while under construction', () => {
    const simulation = new Simulation(1);
    const post = simulation.entities.createBuilding('blue', 'lookout', 100, 100, true);
    simulation.fog.update();
    expect(simulation.fog.stateAt('blue', 100 + config.vision - 2, 100)).toBe('unknown');
    post.underConstruction = false;
    simulation.fog.update();
    expect(simulation.fog.stateAt('blue', 100 + config.vision - 2, 100)).toBe('visible');
  });
});
