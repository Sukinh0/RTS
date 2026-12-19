import { describe, expect, it } from 'vitest';
import type { FabioJob, FabioOutcome } from './match';
import { tallyFabio } from './evolution';
import { createLeagueState, runLeagueGeneration, winsTitle, type LeagueConfig } from './league';
import { renderLeagueReport } from './leagueReport';
import { PROFILES, withinProfile } from './profiles';
import { blendWeights, points, QUALITY_WEIGHTS } from './score';
import { sanitizeFabio } from './genome';
import { mapLayout } from '../../config/map';
import { SeededRng } from '../../core/game/SeededRng';
import { BENCHMARK_SEED } from './evolution';
import { curriculumSeeds, kindOfSeed } from './curriculum';
import { scoredFor, type TelemetryRow } from './league';

const config: LeagueConfig = {
  population: 8, seedsPerOpponent: 2, titleSeeds: 4, benchmarkSeeds: 2, attempts: 2, redWeight: 0.6, maxSeconds: 1500,
};
const game = (decide: (job: FabioJob) => FabioOutcome['result']) => async (jobs: FabioJob[]): Promise<FabioOutcome[]> =>
  jobs.map((job) => {
    const result = decide(job);
    return { result, side: job.side, seconds: 1, quality: 0.5, points: points(result, 0.5) };
  });
const allDraws = game(() => 'draw');
/** Stand-in game where more workers late in the match win. */
const workersWin = game(({ challenger, opponent }) => (challenger.workersLate > opponent.workersLate ? 'win'
  : challenger.workersLate < opponent.workersLate ? 'loss' : 'draw'));

describe('profile league', () => {
  it('starts from four different legal profiles', () => {
    expect(new Set(PROFILES.map((p) => JSON.stringify(p.start))).size).toBe(4);
    for (const profile of PROFILES) {
      expect(sanitizeFabio(profile.start)).toEqual(profile.start);
      expect(withinProfile(profile, profile.start)).toEqual(profile.start);
    }
  });

  it('moves to the next challenger when the leader holds, then starts the round again', async () => {
    let state = createLeagueState(1);
    const seen: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      state = await runLeagueGeneration(state, config, allDraws);
      seen.push(state.history.at(-1)!.challenger);
    }
    expect(seen).toEqual(['economista', 'economista', 'muralha', 'muralha', 'cacador', 'cacador', 'economista', 'economista']);
    expect(state.leader).toBe('fabio');
    expect(state.defendedRounds).toBe(1);
  });

  it('hands the crown to a challenger that wins, who then faces all the others', async () => {
    const state = await runLeagueGeneration(createLeagueState(2), config, workersWin);
    expect(state.leader).toBe('economista');
    expect(state.queue).toEqual(['fabio', 'muralha', 'cacador']);
    expect(renderLeagueReport(state, 60, false)).toContain('Líder: Economista');
  });

  it('keeps signatures and resumes identically from a saved state', async () => {
    let state = createLeagueState(3);
    for (let i = 0; i < 5; i += 1) state = await runLeagueGeneration(state, config, workersWin);
    for (const profile of PROFILES) {
      const { tuning } = state.contenders[profile.id];
      expect(withinProfile(profile, tuning)).toEqual(tuning);
    }
    const restored = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(await runLeagueGeneration(restored, config, workersWin))
      .toEqual(await runLeagueGeneration(state, config, workersWin));
  });

  it('lets red matches count for more, in the score and in the title match', () => {
    const play = (side: 'blue' | 'red', result: 'win' | 'loss', count: number): FabioOutcome[] => Array.from(
      { length: count }, () => ({ side, result, seconds: 1, quality: 1, points: points(result, 1) }));
    const asRed = [...play('red', 'win', 18), ...play('red', 'loss', 12), ...play('blue', 'win', 14), ...play('blue', 'loss', 16)];
    const asBlue = [...play('blue', 'win', 18), ...play('blue', 'loss', 12), ...play('red', 'win', 14), ...play('red', 'loss', 16)];
    // The same 32 wins in 60: only the version that won them as red takes the title.
    expect(winsTitle(asRed, 0.6)).toBe(true);
    expect(winsTitle(asBlue, 0.6)).toBe(false);
    expect(tallyFabio(asRed, 0.6).score).toBeGreaterThan(tallyFabio(asBlue, 0.6).score);
    expect(tallyFabio(asRed, 0.5).score).toBeCloseTo(tallyFabio(asRed).score);
  });

  it('freezes a fallen leader in the Hall of Fame and trains against it afterwards', async () => {
    const jobsSeen: FabioJob[] = [];
    const watch = async (jobs: FabioJob[]) => { jobsSeen.push(...jobs); return workersWin(jobs); };
    let state = await runLeagueGeneration(createLeagueState(5), config, watch);
    expect(state.leader).toBe('economista');
    expect(state.hall).toHaveLength(1);
    expect(state.hall![0]).toMatchObject({ id: 'fabio', generation: 1 });
    jobsSeen.length = 0;
    state = await runLeagueGeneration(state, config, watch);
    const hall = jobsSeen.filter((job) => job.labels?.opponent.startsWith('hall:'));
    expect(hall.length).toBe(2 * (config.hallSeeds ?? 1) * (config.population + 1));
    expect(hall[0].opponent).toEqual(state.hall![0].tuning);
  });

  it('records the map of every labelled match, per kind and in the telemetry sink', async () => {
    const withMap = async (jobs: FabioJob[]) => (await workersWin(jobs)).map((o, i) => ({
      ...o, telemetry: {
        seed: jobs[i].seed, collected: 10, workersLost: 1, troopsLost: 2, buildingsLost: 0, made: { soldier: 5 },
        map: { waterRatio: 0.3, mountainRatio: 0.05, narrowest: 0.5, villages: 4, baseDistance: 150, kind: 'agua' as const },
      },
    }));
    const rows: TelemetryRow[] = [];
    const state = await runLeagueGeneration(createLeagueState(6), config, withMap, (batch) => rows.push(...batch));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.mapKind === 'agua' && row.generation === 1)).toBe(true);
    expect(rows.some((row) => row.winner === 'economista')).toBe(true);
    expect(state.mapStats!.economista.agua.games).toBe(rows.length);
    expect(state.mapStats!.economista.aberto.games).toBe(0);
    expect(renderLeagueReport(state, 60, false)).toContain('Vitórias por tipo de mapa');
  });

  it('builds training lots with the same number of open, bottleneck and water maps', () => {
    mapLayout.mode = 'random';
    try {
      const seeds = curriculumSeeds(new SeededRng(11), 9);
      expect(seeds).toHaveLength(9);
      expect(seeds.every((seed) => seed >= 0 && seed < BENCHMARK_SEED)).toBe(true);
      const count = (kind: string) => seeds.filter((seed) => kindOfSeed(seed) === kind).length;
      expect([count('aberto'), count('gargalo'), count('agua')]).toEqual([3, 3, 3]);
      expect(curriculumSeeds(new SeededRng(11), 9)).toEqual(seeds);
    } finally {
      mapLayout.mode = 'fixed';
    }
  });

  it('scores each profile by its own priorities, mixed with the base rule, and never above a win', () => {
    for (const profile of PROFILES) {
      const sum = Object.values(profile.goal).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1);
      expect(Object.values(blendWeights(profile.goal, 0.5)).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    }
    expect(blendWeights(PROFILES[1].goal, 0)).toEqual(QUALITY_WEIGHTS);
    const parts = { untouched: 0.2, losses: 0.2, economy: 1, buildings: 0.2, kills: 0.2, vision: 0.2, speed: 0.2 };
    const match: FabioOutcome[] = [{ result: 'win', side: 'blue', seconds: 1, quality: 0.5, points: points('win', 0.5), parts }];
    const [economist] = scoredFor(PROFILES[1], match);
    const [wall] = scoredFor(PROFILES[2], match);
    // A match won on economy suits the Economista more than the Muralha.
    expect(economist.points).toBeGreaterThan(wall.points);
    // A draw never beats a win, however well it fits the profile.
    const draw = scoredFor(PROFILES[1], [{ ...match[0], result: 'draw' }])[0];
    expect(draw.points).toBeLessThan(wall.points);
    // Zero keeps the plain points; matches without parts are left alone.
    expect(scoredFor(PROFILES[1], match, 0)[0].points).toBe(match[0].points);
    expect(scoredFor(PROFILES[1], [{ ...match[0], parts: undefined }])[0].points).toBe(match[0].points);
  });
});
