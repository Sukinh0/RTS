import { describe, expect, it } from 'vitest';
import type { FabioJob, FabioOutcome } from './match';
import { createLeagueState, runLeagueGeneration, type LeagueConfig } from './league';
import { renderLeagueReport } from './leagueReport';
import { PROFILES, withinProfile } from './profiles';
import { points } from './score';
import { sanitizeFabio } from './genome';

const config: LeagueConfig = {
  population: 8, seedsPerOpponent: 2, titleSeeds: 4, benchmarkSeeds: 2, attempts: 2, maxSeconds: 1500,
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
});
