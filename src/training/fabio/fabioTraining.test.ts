import { describe, expect, it } from 'vitest';
import { FABIO_ORIGINAL } from '../../core/ai/FabioController';
import { createFabioState, runFabioGeneration, tallyFabio, type FabioConfig } from './evolution';
import { decodeFabio, encodeFabio, FABIO_GENES, sanitizeFabio } from './genome';
import type { FabioJob, FabioOutcome } from './match';
import { points, quality, QUALITY_WEIGHTS, winSpeed, type SideFacts } from './score';
import { BOOM_VILLAGE_TUNING, RAIDER_TUNING, RUSHER_TUNING, SPARRING } from './sparring';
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

describe('evolution without a plateau', () => {
  it('pays more for a win that comes early, and nothing for speed on a draw or a loss', () => {
    expect(winSpeed({ seconds: 300, maxSeconds: 1500, won: true })).toBe(1);
    expect(winSpeed({ seconds: 930, maxSeconds: 1500, won: true })).toBeCloseTo(0.5);
    expect(winSpeed({ seconds: 1500, maxSeconds: 1500, won: true })).toBe(0);
    expect(winSpeed({ seconds: 300, maxSeconds: 1500, won: false })).toBe(0);
    const sample = { workersLost: 0, troopsLost: 2, troopsKilled: 8, buildingsLost: 0, buildingDamage: 0, buildings: 8, collected: 900, stock: 100, explored: 0.5 };
    const fast = quality(sample, sample, { seconds: 400, maxSeconds: 1500, won: true });
    const slow = quality(sample, sample, { seconds: 1400, maxSeconds: 1500, won: true });
    expect(fast).toBeGreaterThan(slow);
    expect(Object.values(QUALITY_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(QUALITY_WEIGHTS.untouched + QUALITY_WEIGHTS.losses).toBeCloseTo(0.3);
  });

  it('has three sparring styles that are legal and different from each other and from the original', () => {
    expect(SPARRING).toHaveLength(3);
    for (const tuning of SPARRING) expect(sanitizeFabio(tuning)).toEqual(tuning);
    expect(new Set(SPARRING.map((t) => JSON.stringify(t))).size).toBe(3);
    expect(RUSHER_TUNING.patienceShift).toBe(-360);
    expect(RAIDER_TUNING.knightRatio).toBeGreaterThanOrEqual(0.8);
    expect(BOOM_VILLAGE_TUNING.workersLate).toBeGreaterThanOrEqual(11);
    expect(SPARRING.every((t) => JSON.stringify(t) !== JSON.stringify(FABIO_ORIGINAL))).toBe(true);
  });

  it('races a generation in two looks: the mean is a candidate, the finalists get more games', async () => {
    const jobsSeen: number[] = [];
    const run = async (jobs: FabioJob[]) => {
      jobsSeen.push(jobs.length);
      return jobs.map((job) => ({ result: (job.seed % 3 === 0 ? 'win' : 'loss') as 'win' | 'loss', side: job.side, seconds: 600, quality: 0.4, points: job.seed % 3 === 0 ? 0.76 : 0 }));
    };
    const config = { population: 10, seedsPerOpponent: 3, promotionSeeds: 4, benchmarkSeeds: 2, maxSeconds: 900 };
    const start = createFabioState(5);
    const state = await runFabioGeneration(start, config, run);
    expect(state.generation).toBe(1);
    // Benchmarks (2), first look (10 candidates × 3 rivals × 2 seeds × 2 sides), finalists' look
    // (max(6, 3) × 3 × 3 × 2), then the promotion groups.
    expect(jobsSeen).toContain(10 * 3 * 2 * 2);
    expect(jobsSeen).toContain(6 * 3 * 3 * 2);
  });
});
