import { describe, expect, it } from 'vitest';
import { FABIO_ORIGINAL } from '../../core/ai/FabioController';
import { createFabioState, runFabioGeneration, tallyFabio, type FabioConfig } from './evolution';
import { decodeFabio, encodeFabio, FABIO_GENES, sanitizeFabio } from './genome';
import type { FabioJob, FabioOutcome } from './match';
import { points, quality, type SideFacts } from './score';
import { renderFabioReport } from './report';

const facts: SideFacts = {
  workersLost: 0, troopsLost: 4, troopsKilled: 10, buildingsLost: 0, buildingDamage: 0,
  buildings: 6, collected: 4500, stock: 500, explored: 0.4,
};
const config: FabioConfig = { population: 16, seedsPerOpponent: 3, promotionSeeds: 10, benchmarkSeeds: 4, maxSeconds: 1500 };
/** Stand-in game with a known best answer: larger waves win. */
const fakeRun = async (jobs: FabioJob[]): Promise<FabioOutcome[]> => jobs.map(({ challenger, opponent, side }) => {
  const result = challenger.waveSize > opponent.waveSize ? 'win' : challenger.waveSize < opponent.waveSize ? 'loss' : 'draw';
  return { result, side, seconds: 1, quality: 0.5, points: points(result, 0.5) };
});

describe("the player's scoring rule", () => {
  it('puts any win above any draw and gives a loss nothing', () => {
    expect(points('win', 0)).toBeGreaterThan(points('draw', 1));
    expect(points('loss', 1)).toBe(0);
    expect(points('draw', 0)).toBeGreaterThan(0);
  });

  it('rewards a cleaner win and a richer draw', () => {
    const rough = { ...facts, workersLost: 4, troopsLost: 15, buildingsLost: 2 };
    expect(quality(facts, rough)).toBeGreaterThan(quality(rough, facts));
    const poorer = { ...facts, collected: 1500 };
    expect(points('draw', quality(facts, poorer))).toBeGreaterThan(points('draw', quality(poorer, facts)));
  });

  it('stops paying for buildings past the cap', () => {
    expect(quality({ ...facts, buildings: 30 }, facts)).toBe(quality({ ...facts, buildings: 9 }, facts));
  });
});

describe('Fabio self-play', () => {
  it('keeps the original intact through the genome and sanitizes loaded files', () => {
    expect(decodeFabio(encodeFabio(FABIO_ORIGINAL))).toEqual(FABIO_ORIGINAL);
    for (const x of [-3, 0, 1, 7]) {
      const tuning = decodeFabio(FABIO_GENES.map(() => x));
      expect(sanitizeFabio(tuning)).toEqual(tuning);
    }
    expect(sanitizeFabio({ waveSize: 99, extra: true })).toEqual(FABIO_ORIGINAL);
  });

  it('learns what wins and resumes identically from a saved state', async () => {
    let state = createFabioState(42);
    for (let i = 0; i < 5; i += 1) state = await runFabioGeneration(state, config, fakeRun);
    expect(state.championVersion).toBeGreaterThan(0);
    expect(state.champion.waveSize).toBeGreaterThan(FABIO_ORIGINAL.waveSize);
    expect(state.benchmark!.wins).toBe(state.benchmark!.games);
    const restored = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(await runFabioGeneration(restored, config, fakeRun)).toEqual(await runFabioGeneration(state, config, fakeRun));
    expect(renderFabioReport(state, 60, false)).toContain('<svg');
  });

  it('weighs the weaker colour', () => {
    const game = (side: 'blue' | 'red', result: 'win' | 'loss') => ({ side, result, seconds: 1, quality: 1, points: points(result, 1) });
    expect(tallyFabio([game('blue', 'win'), game('red', 'win'), game('blue', 'loss'), game('red', 'loss')]).score)
      .toBeGreaterThan(tallyFabio([game('blue', 'win'), game('blue', 'win'), game('red', 'loss'), game('red', 'loss')]).score);
  });
});
