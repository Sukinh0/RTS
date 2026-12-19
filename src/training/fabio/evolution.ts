/**
 * Self-play for Fabio: cross-entropy evolution against the current champion,
 * the original Fabio and past champions. The original also is the fixed yardstick.
 */
import { FABIO_ORIGINAL, type CompositionFloors, type FabioTuning } from '../../core/ai/FabioController';
import { SeededRng } from '../../core/game/SeededRng';
import { BENCHMARK_SEED, curriculumSeeds } from './curriculum';
import { decodeFabio, encodeFabio, FABIO_GENES } from './genome';
import { SPARRING } from './sparring';
import type { FabioJob, FabioOutcome } from './match';
import { recordMatches, type MapStats, type TelemetrySink } from './telemetry';

const SIDES = ['blue', 'red'] as const;
const WEAK_SIDE_WEIGHT = 0.3;
/** The smallest spread a gene keeps in the wide half of the population, which can now fine-tune. */
const MIN_SPREAD = 0.06;
/** The sparse half moves 2 to 4 genes at a time, and moves them at least this much. */
const SPARSE_SPREAD = 0.18;
const SPARSE_GENES = [2, 4] as const;
/** The first look at a candidate: this many seeds against each opponent. */
const FIRST_SEEDS = 2;
/** The share of the population that gets the second look, and the fewest finalists. */
const FINALIST_SHARE = 0.3;
const MIN_FINALISTS = 6;
export { BENCHMARK_SEED };

export interface FabioConfig {
  population: number;
  seedsPerOpponent: number;
  promotionSeeds: number;
  benchmarkSeeds: number;
  maxSeconds: number;
  /** How much the red matches count, from 0 to 1 (default 0.5: both colours alike). */
  redWeight?: number;
  /** The matches use platoons (a group of six to leave the base), which the game has for the player. */
  platoons?: boolean;
  /** Each side plays a race drawn from the match's seed. */
  races?: boolean;
  /** Minimum troops the Fabios keep in every match, whatever the genes say (e.g. 3 shieldbearers). */
  floors?: CompositionFloors;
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
  /** The champion against the old AI, on the same seeds. */
  oldAI?: FabioTally;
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
  /** Where the training started from; the report compares the champion with it. */
  start?: FabioTuning;
  oldAI?: FabioTally | null;
  initialOldAI?: FabioTally | null;
  mapStats?: MapStats;
}

export type RunFabioMatches = (jobs: FabioJob[]) => Promise<FabioOutcome[]>;

export function createFabioState(seed: number, start: Readonly<FabioTuning> = FABIO_ORIGINAL): FabioState {
  return {
    mean: encodeFabio(start), spread: FABIO_GENES.map(() => 0.25), rngSeed: seed >>> 0,
    generation: 0, totalMatches: 0, champion: { ...start }, championVersion: 0, start: { ...start },
    hallOfFame: [], benchmark: null, initialBenchmark: null, oldAI: null, initialOldAI: null, mapStats: {}, history: [],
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

/** The fixed yardstick: the same seeds against the original Fabio and against the old AI. */
async function benchmark(strategy: FabioTuning, config: FabioConfig, run: RunFabioMatches) {
  const seeds = Array.from({ length: config.benchmarkSeeds }, (_, i) => BENCHMARK_SEED + i);
  const [original, old] = await runGroups(run, [
    jobsFor(strategy, FABIO_ORIGINAL, seeds, config.maxSeconds),
    jobsFor(strategy, FABIO_ORIGINAL, seeds, config.maxSeconds).map((job) => ({ ...job, externalAI: true })),
  ]);
  return { result: tallyFabio(original), oldAI: tallyFabio(old), matches: original.length + old.length };
}

export async function runFabioGeneration(
  previous: FabioState, config: FabioConfig, rawRun: RunFabioMatches, sink?: TelemetrySink,
): Promise<FabioState> {
  const state: FabioState = structuredClone(previous);
  state.mapStats ??= {};
  const rng = new SeededRng(state.rngSeed);
  let matches = 0;
  // Labelled matches feed the per-map table and, when asked, the telemetry file.
  const run: RunFabioMatches = async (jobs) => {
    const outcomes = await rawRun(jobs);
    const rows = recordMatches(jobs, outcomes, state.generation + 1, state.mapStats!);
    if (sink && rows.length) sink(rows);
    return outcomes;
  };
  const tally = (list: readonly FabioOutcome[]) => tallyFabio(list, config.redWeight);
  if (!state.benchmark || !state.oldAI) {
    const first = await benchmark(state.champion, config, run);
    state.benchmark = state.initialBenchmark ??= first.result;
    state.oldAI = state.initialOldAI ??= first.oldAI;
    matches += first.matches;
  }
  const normal = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
  // Training seeds come in balanced lots of open, bottleneck and water maps.
  const freshSeeds = (count: number) => curriculumSeeds(rng, count);
  const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
  // One candidate is the mean itself; half of the rest change only two to four genes (fine tuning
  // that leaves the good genes where they are), and the other half explores widely.
  const sparse = (): number[] => {
    const count = SPARSE_GENES[0] + Math.floor(rng.next() * (SPARSE_GENES[1] - SPARSE_GENES[0] + 1));
    const chosen = new Set<number>();
    while (chosen.size < count) chosen.add(Math.floor(rng.next() * state.mean.length));
    return state.mean.map((mean, i) => (chosen.has(i)
      ? clamp01(mean + normal() * Math.max(SPARSE_SPREAD, state.spread[i])) : mean));
  };
  const wide = (): number[] => state.mean.map((mean, i) => clamp01(mean + normal() * state.spread[i]));
  const candidates: number[][] = [state.mean.slice()];
  for (let i = 1; i < config.population; i += 1) candidates.push(i % 2 === 1 ? sparse() : wide());

  const pastIndex = state.hallOfFame.length ? Math.floor(rng.next() * state.hallOfFame.length) : -1;
  const past = pastIndex >= 0 ? state.hallOfFame[pastIndex] : FABIO_ORIGINAL;
  const opponents = [state.champion, FABIO_ORIGINAL, past];
  const names = ['campea', 'original', pastIndex >= 0 ? `passada${pastIndex + 1}` : 'original'];
  const against = (vector: number[], opponentSeeds: number[][]) => opponents.flatMap(
    (opponent, i) => jobsFor(decodeFabio(vector), opponent, opponentSeeds[i], config.maxSeconds,
      { challenger: 'ia02', opponent: names[i] }));
  // Racing: everyone gets a short first look, and only the best third gets the long second one.
  const firstSeeds = opponents.map(() => freshSeeds(Math.min(FIRST_SEEDS, config.seedsPerOpponent)));
  const first = await runGroups(run, candidates.map((vector) => against(vector, firstSeeds)));
  matches += first.reduce((sum, group) => sum + group.length, 0);
  const byFirst = candidates.map((vector, i) => ({ vector, i, score: tally(first[i]).score })).sort((a, b) => b.score - a.score);
  const finalistCount = Math.min(candidates.length, Math.max(MIN_FINALISTS, Math.ceil(candidates.length * FINALIST_SHARE)));
  const finalists = byFirst.slice(0, finalistCount);
  const moreSeeds = opponents.map(() => freshSeeds(Math.max(FIRST_SEEDS, config.seedsPerOpponent)));
  const second = await runGroups(run, finalists.map(({ vector }) => against(vector, moreSeeds)));
  matches += second.reduce((sum, group) => sum + group.length, 0);
  const finalScores = finalists.map((f, k) => ({ vector: f.vector, score: tally([...first[f.i], ...second[k]]).score }))
    .sort((a, b) => b.score - a.score);
  // Finalists rank above the rest, by their full record; the rest keep their first look.
  const ranked = [...finalScores, ...byFirst.slice(finalistCount).map(({ vector, score }) => ({ vector, score }))];
  const elites = ranked.slice(0, Math.max(2, Math.round(config.population / 4)));
  const weights = elites.map((_, i) => Math.log(elites.length + 1) - Math.log(i + 1));
  const total = weights.reduce((sum, w) => sum + w, 0);
  state.mean = state.mean.map((old, gene) => old * 0.3
    + 0.7 * elites.reduce((sum, elite, i) => sum + elite.vector[gene] * weights[i], 0) / total);
  state.spread = state.spread.map((old, gene) => {
    const variance = elites.reduce((sum, elite, i) => sum + weights[i] * (elite.vector[gene] - state.mean[gene]) ** 2, 0) / total;
    return Math.max(MIN_SPREAD, old * 0.4 + Math.sqrt(variance) * 0.6);
  });

  // New seeds decide the promotion. Beating the champion is not enough: it must
  // also hold up against the original and the past champions.
  const challenger = decodeFabio(ranked[0].vector);
  const proof = freshSeeds(config.promotionSeeds);
  // The original, the three sparring styles and the latest champions: a rush or a raid must not beat him.
  const rivals = [FABIO_ORIGINAL, ...SPARRING, ...state.hallOfFame.slice(-2)];
  const fieldSeeds = proof.slice(0, Math.max(2, Math.ceil(proof.length / rivals.length)));
  const field = (who: FabioTuning) => rivals.flatMap((o) => jobsFor(who, o, fieldSeeds, config.maxSeconds));
  const [headToHead, challengerField, championField] = await runGroups(run, [
    jobsFor(challenger, state.champion, proof, config.maxSeconds, { challenger: 'ia02', opponent: 'campea' }),
    field(challenger), field(state.champion)]);
  matches += headToHead.length + challengerField.length + championField.length;
  const duel = tally(headToHead);
  // Games against the sparring styles sit right after the original in the field, two sides per seed.
  const perRival = fieldSeeds.length * SIDES.length;
  const sparLosses = (field: readonly FabioOutcome[]) => tally(field.slice(perRival, perRival * (1 + SPARRING.length))).losses;
  const promoted = duel.wins > duel.losses * 1.15
    && tally(challengerField).score >= tally(championField).score
    && sparLosses(challengerField) <= sparLosses(championField) + 1;
  if (promoted) {
    if (state.championVersion > 0) state.hallOfFame = [...state.hallOfFame, state.champion].slice(-12);
    state.champion = challenger;
    state.championVersion += 1;
    const next = await benchmark(challenger, config, run);
    state.benchmark = next.result;
    state.oldAI = next.oldAI;
    matches += next.matches;
  }

  state.generation += 1;
  state.totalMatches += matches;
  state.rngSeed = Math.floor(rng.next() * 4_294_967_296);
  state.history.push({
    generation: state.generation, matches, promoted, championVersion: state.championVersion,
    benchmark: state.benchmark!, oldAI: state.oldAI ?? undefined,
  });
  return state;
}
