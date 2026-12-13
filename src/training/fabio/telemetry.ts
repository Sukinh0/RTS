import { MAP_KINDS } from './curriculum';
import type { MapKind } from './mapSummary';
import type { FabioJob, FabioOutcome } from './match';

export interface KindTally { games: number; wins: number; losses: number; draws: number }
export type MapTable = Record<MapKind, KindTally>;
/** How each profile did, as the challenger, on each kind of map. */
export type MapStats = Record<string, MapTable>;

/** One line of the telemetry file: the map, who played and who won. */
export interface TelemetryRow {
  time: string; generation: number; seed: number; side: string; challenger: string; opponent: string;
  winner: string | null; seconds: number; quality: number;
  mapKind: MapKind; waterRatio: number; narrowest: number; villages: number; baseDistance: number;
  collected: number; workersLost: number; troopsLost: number; buildingsLost: number;
  /** Troops of the challenger that appeared in the match, by kind. */
  made: Record<string, number>;
}
export type TelemetrySink = (rows: TelemetryRow[]) => void;

export const emptyMapTable = (): MapTable => Object.fromEntries(
  MAP_KINDS.map((kind) => [kind, { games: 0, wins: 0, losses: 0, draws: 0 }])) as MapTable;

/**
 * Turns the labelled matches of a batch into telemetry rows and adds them to the
 * per-map table of the challenger. Matches without a label or telemetry are skipped.
 */
export function recordMatches(
  jobs: readonly FabioJob[], outcomes: readonly FabioOutcome[], generation: number, stats: MapStats,
): TelemetryRow[] {
  const rows: TelemetryRow[] = [];
  jobs.forEach((job, i) => {
    const outcome = outcomes[i];
    const t = outcome?.telemetry;
    if (!job.labels || !t) return;
    const tally = (stats[job.labels.challenger] ??= emptyMapTable())[t.map.kind];
    tally.games += 1;
    if (outcome.result === 'win') tally.wins += 1; else if (outcome.result === 'loss') tally.losses += 1; else tally.draws += 1;
    rows.push({
      time: new Date().toISOString(), generation, seed: t.seed, side: job.side,
      challenger: job.labels.challenger, opponent: job.labels.opponent,
      winner: outcome.result === 'win' ? job.labels.challenger : outcome.result === 'loss' ? job.labels.opponent : null,
      seconds: outcome.seconds, quality: outcome.quality, mapKind: t.map.kind, waterRatio: t.map.waterRatio,
      narrowest: t.map.narrowest, villages: t.map.villages, baseDistance: t.map.baseDistance,
      collected: t.collected, workersLost: t.workersLost, troopsLost: t.troopsLost, buildingsLost: t.buildingsLost, made: t.made,
    });
  });
  return rows;
}
