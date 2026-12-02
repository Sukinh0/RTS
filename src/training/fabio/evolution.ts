/**
 * Self-play for Fabio: cross-entropy evolution against the current champion,
 * the original Fabio and past champions. The original also is the fixed yardstick.
 */
import { FABIO_ORIGINAL, type FabioTuning } from '../../core/ai/FabioController';
import { SeededRng } from '../../core/game/SeededRng';
import { decodeFabio, encodeFabio, FABIO_GENES } from './genome';
import type { FabioJob, FabioOutcome } from './match';

const SIDES = ['blue', 'red'] as const;
const WEAK_SIDE_WEIGHT = 0.3;
/** Benchmark seeds start here and are never trained on. */
export const BENCHMARK_SEED = 900_000;

export interface FabioConfig {
  population: number;
  seedsPerOpponent: number;
  promotionSeeds: number;
  benchmarkSeeds: number;
  maxSeconds: number;
}

export interface FabioTally {
  games: number; wins: number; losses: number; draws: number; winsBlue: number; winsRed: number;
  /** Average convincingness of the wins, from 0 to 1. */
  winQuality: number;
  /** Average points by the player's rule, with extra weight on the weaker colour. */
  score: number;
}

export interface FabioRecord {
  generation: number; matches: number; promoted: boolean; championVersion: number; benchmark: FabioTally;
}

export interface FabioState {
  mean: number[];
  spread: number[];
  rngSeed: number;
  generation: number;
  totalMatches: number;
  champion: FabioTuning;
  championVersion: number;
  hallOfFame: FabioTuning[];
  benchmark: FabioTally | null;
  initialBenchmark: FabioTally | null;
  history: FabioRecord[];
}

export type RunFabioMatches = (jobs: FabioJob[]) => Promise<FabioOutcome[]>;

export function createFabioState(seed: number): FabioState {
  return {
    mean: encodeFabio(FABIO_ORIGINAL), spread: FABIO_GENES.map(() => 0.25), rngSeed: seed >>> 0,
    generation: 0, totalMatches: 0, champion: { ...FABIO_ORIGINAL }, championVersion: 0,
    hallOfFame: [], benchmark: null, initialBenchmark: null, history: [],
  };
}

/** `redWeight` (0 to 1) also sets how much the red matches count in the average. */
export function tallyFabio(outcomes: readonly FabioOutcome[], redWeight?: number): FabioTally {
  const average = (list: readonly number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const wins = outcomes.filter((o) => o.result === 'win');
  const draws = outcomes.filter((o) => o.result === 'draw').length;
  const sides = SIDES.map((side) => outcomes.filter((o) => o.side === side).map((o) => o.points))
    .filter((list) => list.length > 0);
  const overall = redWeight === undefined || sides.length < 2
    ? average(outcomes.map((o) => o.points))
    : average(sides[0]) * (1 - redWeight) + average(sides[1]) * redWeight;
  return {
    games: outcomes.length, wins: wins.length, draws, losses: outcomes.length - wins.length - draws,
    winsBlue: wins.filter((o) => o.side === 'blue').length,
    winsRed: wins.filter((o) => o.side === 'red').length,
    winQuality: average(wins.map((o) => o.quality)),
    score: overall * (1 - WEAK_SIDE_WEIGHT)
      + (sides.length ? Math.min(...sides.map(average)) : 0) * WEAK_SIDE_WEIGHT,
  };
}

export function jobsFor(
  challenger: Readonly<FabioTuning>, opponent: Readonly<FabioTuning>, seeds: readonly number[], maxSeconds: number,
  labels?: FabioJob['labels'],
): FabioJob[] {
  return seeds.flatMap((seed) => SIDES.map((side) => ({
    challenger, opponent, seed, side, maxSeconds, ...(labels ? { labels } : {}) })));
}

export async function runGroups(run: RunFabioMatches, groups: FabioJob[][]): Promise<FabioOutcome[][]> {
  const outcomes = await run(groups.flat());
  let offset = 0;
  return groups.map((group) => outcomes.slice(offset, offset += group.length));
}

async function benchmark(strategy: FabioTuning, config: FabioConfig, run: RunFabioMatches) {
  const seeds = Array.from({ length: config.benchmarkSeeds }, (_, i) => BENCHMARK_SEED + i);
  const outcomes = await run(jobsFor(strategy, FABIO_ORIGINAL, seeds, config.maxSeconds));
  return { result: tallyFabio(outcomes), matches: outcomes.length };
}

export async function runFabioGeneration(
  previous: FabioState, config: FabioConfig, run: RunFabioMatches,
): Promise<FabioState> {
  const state: FabioState = structuredClone(previous);
  const rng = new SeededRng(state.rngSeed);
  let matches = 0;
  if (!state.benchmark) {
    const first = await benchmark(state.champion, config, run);
    state.benchmark = state.initialBenchmark = first.result;
    matches += first.matches;
  }
  const normal = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
  const freshSeeds = (count: number) => Array.from({ length: count }, () => Math.floor(rng.next() * BENCHMARK_SEED));
  const candidates = Array.from({ length: config.population }, () => state.mean.map(
    (mean, i) => Math.min(1, Math.max(0, mean + normal() * state.spread[i]))));

  const past = state.hallOfFame.length
    ? state.hallOfFame[Math.floor(rng.next() * state.hallOfFame.length)] : FABIO_ORIGINAL;
  const opponents = [state.champion, FABIO_ORIGINAL, past];
  const seeds = opponents.map(() => freshSeeds(config.seedsPerOpponent));
  const groups = await runGroups(run, candidates.map((vector) => opponents.flatMap(
    (opponent, i) => jobsFor(decodeFabio(vector), opponent, seeds[i], config.maxSeconds))));
  matches += groups.reduce((sum, group) => sum + group.length, 0);

  const ranked = candidates.map((vector, i) => ({ vector, score: tallyFabio(groups[i]).score }))
    .sort((a, b) => b.score - a.score);
  const elites = ranked.slice(0, Math.max(2, Math.round(config.population / 4)));
  const weights = elites.map((_, i) => Math.log(elites.length + 1) - Math.log(i + 1));
  const total = weights.reduce((sum, w) => sum + w, 0);
  state.mean = state.mean.map((old, gene) => old * 0.3
    + 0.7 * elites.reduce((sum, elite, i) => sum + elite.vector[gene] * weights[i], 0) / total);
  state.spread = state.spread.map((old, gene) => {
    const variance = elites.reduce((sum, elite, i) => sum + weights[i] * (elite.vector[gene] - state.mean[gene]) ** 2, 0) / total;
    return Math.max(0.08, old * 0.4 + Math.sqrt(variance) * 0.6);
  });

  // New seeds decide the promotion. Beating the champion is not enough: it must
  // also hold up against the original and the past champions.
  const challenger = decodeFabio(ranked[0].vector);
  const proof = freshSeeds(config.promotionSeeds);
  const rivals = [FABIO_ORIGINAL, ...state.hallOfFame.slice(-2)];
  const fieldSeeds = proof.slice(0, Math.max(2, Math.ceil(proof.length / rivals.length)));
  const field = (who: FabioTuning) => rivals.flatMap((o) => jobsFor(who, o, fieldSeeds, config.maxSeconds));
  const [headToHead, challengerField, championField] = await runGroups(run,
    [jobsFor(challenger, state.champion, proof, config.maxSeconds), field(challenger), field(state.champion)]);
  matches += headToHead.length + challengerField.length + championField.length;
  const duel = tallyFabio(headToHead);
  const promoted = duel.wins > duel.losses * 1.15
    && tallyFabio(challengerField).score >= tallyFabio(championField).score;
  if (promoted) {
    if (state.championVersion > 0) state.hallOfFame = [...state.hallOfFame, state.champion].slice(-12);
    state.champion = challenger;
    state.championVersion += 1;
    const next = await benchmark(challenger, config, run);
    state.benchmark = next.result;
    matches += next.matches;
  }

  state.generation += 1;
  state.totalMatches += matches;
  state.rngSeed = Math.floor(rng.next() * 4_294_967_296);
  state.history.push({
    generation: state.generation, matches, promoted, championVersion: state.championVersion,
    benchmark: state.benchmark!,
  });
  return state;
}
