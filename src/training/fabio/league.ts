/**
 * League between four profiles. One leader holds the crown and does not change
 * while reigning. The others challenge in turns: a challenger evolves against
 * the leader for a few generations. If it takes the crown, the new leader faces
 * everyone again; if it fails, the leader has beaten it and the next one comes.
 */
import type { FabioTuning } from '../../core/ai/FabioController';
import { SeededRng } from '../../core/game/SeededRng';
import { BENCHMARK_SEED, jobsFor, runGroups, tallyFabio, type FabioTally, type RunFabioMatches } from './evolution';
import { curriculumSeeds, MAP_KINDS } from './curriculum';
import type { MapKind } from './mapSummary';
import type { FabioOutcome } from './match';
import { decodeFabio, encodeFabio, FABIO_GENES } from './genome';
import { blendWeights, points, qualityOf } from './score';
import { profileById, PROFILES, withinProfile, type Profile, type ProfileId } from './profiles';

export interface LeagueConfig {
  population: number;
  seedsPerOpponent: number;
  /** Matches per colour that decide the crown. */
  titleSeeds: number;
  benchmarkSeeds: number;
  /** Generations a challenger gets before the leader is declared the winner. */
  attempts: number;
  /** How much the red matches count, from 0 to 1; 0.5 treats both colours alike. */
  redWeight: number;
  maxSeconds: number;
  /** Matches per colour against a past leader from the Hall of Fame, each generation (default 1). */
  hallSeeds?: number;
  /**
   * How much each profile's own priorities count when scoring its training matches, from 0
   * (his rule alone, as before) to 1 (only the profile's). Default 0.5. The crown, the
   * yardstick and the Hall never use it: they go by wins.
   */
  objectiveBlend?: number;
}

/** The training matches as the profile would score them; matches without parts keep their points. */
export function scoredFor(profile: Profile, outcomes: readonly FabioOutcome[], blend = 0.5): FabioOutcome[] {
  if (blend <= 0) return [...outcomes];
  const weights = blendWeights(profile.goal, blend);
  return outcomes.map((o) => {
    if (!o.parts) return o;
    const matchQuality = qualityOf(o.parts, weights);
    return { ...o, quality: matchQuality, points: points(o.result, matchQuality) };
  });
}

/** A frozen leader of the past, kept to make sure the league does not forget how to beat it. */
export interface HallEntry { id: ProfileId; generation: number; tuning: FabioTuning }
export const HALL_SIZE = 6;
export interface KindTally { games: number; wins: number; losses: number; draws: number }
/** How each profile did, as the challenger, on each kind of map. */
export type MapStats = Record<string, Record<MapKind, KindTally>>;

/** One line of the telemetry file: the map, who played and who won. */
export interface TelemetryRow {
  time: string; generation: number; seed: number; side: string; challenger: string; opponent: string;
  winner: string | null; seconds: number; quality: number;
  mapKind: MapKind; waterRatio: number; narrowest: number; villages: number; baseDistance: number;
  collected: number; workersLost: number; troopsLost: number; buildingsLost: number;
}
export type TelemetrySink = (rows: TelemetryRow[]) => void;

export interface Contender {
  tuning: FabioTuning;
  mean: number[];
  spread: number[];
  reigns: number;
  /** Challenges that ended without taking the crown. */
  failedChallenges: number;
}

export interface Yardstick { againstOldAI: FabioTally; againstOriginal: FabioTally }

export interface LeagueRecord {
  generation: number; matches: number; leader: ProfileId; challenger: ProfileId; attempt: number;
  outcome: 'nova lideranca' | 'segue tentando' | 'lider venceu';
  /** The title match, seen from the challenger. */
  duel: FabioTally;
  yardstick: Yardstick;
}

export interface LeagueState {
  rngSeed: number;
  generation: number;
  totalMatches: number;
  leader: ProfileId;
  /** Challengers still to come in this round; the first one is playing now. */
  queue: ProfileId[];
  attempt: number;
  /** Full rounds in which nobody took the crown. */
  defendedRounds: number;
  crownChanges: number;
  contenders: Record<ProfileId, Contender>;
  yardstick: Yardstick | null;
  initialYardstick: Yardstick | null;
  history: LeagueRecord[];
  hall?: HallEntry[];
  mapStats?: MapStats;
}

/** Whether the challenger won the title match, with each colour counting by its weight. */
export function winsTitle(outcomes: readonly FabioOutcome[], redWeight: number): boolean {
  const total = (result: FabioOutcome['result']) => outcomes.filter((o) => o.result === result)
    .reduce((sum, o) => sum + (o.side === 'red' ? redWeight : 1 - redWeight), 0);
  // The tolerance keeps float noise from deciding an exact boundary.
  return total('win') > total('loss') * 1.15 + 1e-9;
}

const challengersOf = (leader: ProfileId) => PROFILES.map((p) => p.id).filter((id) => id !== leader);

export function createLeagueState(seed: number): LeagueState {
  const contenders = Object.fromEntries(PROFILES.map((profile) => [profile.id, {
    tuning: { ...profile.start }, mean: encodeFabio(profile.start), spread: FABIO_GENES.map(() => 0.2),
    reigns: 0, failedChallenges: 0,
  }])) as unknown as Record<ProfileId, Contender>;
  contenders.fabio.reigns = 1;
  return {
    rngSeed: seed >>> 0, generation: 0, totalMatches: 0, leader: 'fabio', queue: challengersOf('fabio'),
    attempt: 0, defendedRounds: 0, crownChanges: 0, contenders, yardstick: null, initialYardstick: null, history: [],
  };
}

/** Fixed matches never trained on, including an opponent that is not a profile. */
async function measure(tuning: FabioTuning, config: LeagueConfig, run: RunFabioMatches) {
  const seeds = Array.from({ length: config.benchmarkSeeds }, (_, i) => BENCHMARK_SEED + i);
  const original = PROFILES[0].start;
  const [old, fabio] = await runGroups(run, [
    jobsFor(tuning, original, seeds, config.maxSeconds).map((job) => ({ ...job, externalAI: true })),
    jobsFor(tuning, original, seeds, config.maxSeconds),
  ]);
  return {
    yardstick: { againstOldAI: tallyFabio(old), againstOriginal: tallyFabio(fabio) },
    matches: old.length + fabio.length,
  };
}

export async function runLeagueGeneration(
  previous: LeagueState, config: LeagueConfig, rawRun: RunFabioMatches, sink?: TelemetrySink,
): Promise<LeagueState> {
  const state: LeagueState = structuredClone(previous);
  state.hall ??= [];
  state.mapStats ??= {};
  const rng = new SeededRng(state.rngSeed);
  let matches = 0;
  // Every labelled match feeds the per-map table and, when asked, the telemetry file.
  const run: RunFabioMatches = async (jobs) => {
    const outcomes = await rawRun(jobs);
    const rows: TelemetryRow[] = [];
    jobs.forEach((job, i) => {
      const outcome = outcomes[i];
      const t = outcome?.telemetry;
      if (!job.labels || !t) return;
      const table = (state.mapStats![job.labels.challenger] ??= Object.fromEntries(
        MAP_KINDS.map((kind) => [kind, { games: 0, wins: 0, losses: 0, draws: 0 }])) as Record<MapKind, KindTally>);
      const tally = table[t.map.kind];
      tally.games += 1;
      if (outcome.result === 'win') tally.wins += 1; else if (outcome.result === 'loss') tally.losses += 1; else tally.draws += 1;
      rows.push({
        time: new Date().toISOString(), generation: state.generation + 1, seed: t.seed, side: job.side,
        challenger: job.labels.challenger, opponent: job.labels.opponent,
        winner: outcome.result === 'win' ? job.labels.challenger : outcome.result === 'loss' ? job.labels.opponent : null,
        seconds: outcome.seconds, quality: outcome.quality, mapKind: t.map.kind, waterRatio: t.map.waterRatio,
        narrowest: t.map.narrowest, villages: t.map.villages, baseDistance: t.map.baseDistance,
        collected: t.collected, workersLost: t.workersLost, troopsLost: t.troopsLost, buildingsLost: t.buildingsLost,
      });
    });
    if (sink && rows.length) sink(rows);
    return outcomes;
  };
  if (!state.yardstick) {
    const first = await measure(state.contenders[state.leader].tuning, config, run);
    state.yardstick = state.initialYardstick = first.yardstick;
    matches += first.matches;
  }
  const normal = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
  // Training seeds come in balanced lots of open, bottleneck and water maps.
  const freshSeeds = (count: number) => curriculumSeeds(rng, count);

  const leaderId = state.leader;
  const challengerId = state.queue[0];
  const profile = profileById(challengerId)!;
  const challenger = state.contenders[challengerId];
  const leader = state.contenders[leaderId].tuning;
  const otherIds = challengersOf(leaderId).filter((id) => id !== challengerId);
  const others = otherIds.map((id) => state.contenders[id].tuning);

  // The leader counts twice; one of the other two keeps the challenger honest.
  const sparring = others[state.generation % others.length];
  const training = [leader, leader, sparring];
  const labels = [leaderId, leaderId, otherIds[state.generation % others.length]];
  const seeds = training.map(() => freshSeeds(config.seedsPerOpponent));
  // A frozen past leader joins the training, a small share of the matches.
  const hallSeeds = config.hallSeeds ?? 1;
  const past = state.hall!.length && hallSeeds > 0 ? state.hall![state.generation % state.hall!.length] : null;
  const hallSet = past ? freshSeeds(hallSeeds) : [];
  const decode = (vector: readonly number[]) => withinProfile(profile, decodeFabio(vector));
  const candidates = Array.from({ length: config.population }, () => state.contenders[challengerId].mean.map(
    (mean, i) => Math.min(1, Math.max(0, mean + normal() * challenger.spread[i]))));
  // The version it already has competes too, so a bad batch cannot replace it.
  const entrants = [challenger.tuning, ...candidates.map(decode)];
  const groups = await runGroups(run, entrants.map((tuning) => [
      ...training.flatMap((opponent, i) => jobsFor(tuning, opponent, seeds[i], config.maxSeconds,
        { challenger: challengerId, opponent: labels[i] })),
      ...(past ? jobsFor(tuning, past.tuning, hallSet, config.maxSeconds,
        { challenger: challengerId, opponent: `hall:${past.id}@${past.generation}` }) : []),
    ]));
  matches += groups.reduce((sum, group) => sum + group.length, 0);
  const scores = groups.map((group) => tallyFabio(scoredFor(profile, group, config.objectiveBlend), config.redWeight).score);

  const ranked = candidates.map((vector, i) => ({ vector, score: scores[i + 1] })).sort((a, b) => b.score - a.score);
  const elites = ranked.slice(0, Math.max(2, Math.round(config.population / 4)));
  const weights = elites.map((_, i) => Math.log(elites.length + 1) - Math.log(i + 1));
  const total = weights.reduce((sum, w) => sum + w, 0);
  challenger.mean = challenger.mean.map((old, gene) => old * 0.3
    + 0.7 * elites.reduce((sum, elite, i) => sum + elite.vector[gene] * weights[i], 0) / total);
  challenger.spread = challenger.spread.map((old, gene) => {
    const variance = elites.reduce((sum, elite, i) => sum + weights[i] * (elite.vector[gene] - challenger.mean[gene]) ** 2, 0) / total;
    return Math.max(0.08, old * 0.4 + Math.sqrt(variance) * 0.6);
  });
  if (ranked[0].score > scores[0]) challenger.tuning = decode(ranked[0].vector);

  // Title match on new seeds: whoever wins it takes the crown. The rotation is
  // what then tests a new leader against everyone else.
  const proof = freshSeeds(config.titleSeeds);
  const title = await run(jobsFor(challenger.tuning, leader, proof, config.maxSeconds,
    { challenger: challengerId, opponent: leaderId }));
  matches += title.length;
  const duel = tallyFabio(title);
  const crowned = winsTitle(title, config.redWeight);

  state.attempt += 1;
  const attempt = state.attempt;
  let outcome: LeagueRecord['outcome'] = 'segue tentando';
  if (crowned) {
    outcome = 'nova lideranca';
    // The leader that falls is frozen in the Hall of Fame, as it was when it lost.
    state.hall!.push({ id: leaderId, generation: state.generation + 1, tuning: structuredClone(leader) });
    if (state.hall!.length > HALL_SIZE) state.hall!.shift();
    state.leader = challengerId;
    challenger.reigns += 1;
    state.crownChanges += 1;
    state.queue = challengersOf(challengerId);
    state.attempt = 0;
    const next = await measure(challenger.tuning, config, run);
    state.yardstick = next.yardstick;
    matches += next.matches;
  } else if (attempt >= config.attempts) {
    outcome = 'lider venceu';
    challenger.failedChallenges += 1;
    state.queue.shift();
    state.attempt = 0;
    if (state.queue.length === 0) {
      state.queue = challengersOf(state.leader);
      state.defendedRounds += 1;
    }
  }
  // A challenger starting a new turn explores widely again.
  if (outcome !== 'segue tentando') {
    const upNext = state.contenders[state.queue[0]];
    upNext.mean = encodeFabio(upNext.tuning);
    upNext.spread = upNext.spread.map(() => 0.2);
  }

  state.generation += 1;
  state.totalMatches += matches;
  state.rngSeed = Math.floor(rng.next() * 4_294_967_296);
  state.history.push({
    generation: state.generation, matches, leader: leaderId, challenger: challengerId, attempt, outcome, duel,
    yardstick: state.yardstick!,
  });
  return state;
}
