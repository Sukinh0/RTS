import { describe, expect, it } from 'vitest';
import { IA02_FLOORS, readChampion, readFabioChampion, readLeagueOpponent, wantedProfile, wantsFabio, wantsIa02, wantsTrainedAI, wantsTrainedFabio } from './trainedAI';

describe('trained AI option', () => {
  it('is only used when asked for', () => {
    expect(wantsTrainedAI('?ia=treinada')).toBe(true);
    expect(wantsTrainedAI('?ia=treinada&noai')).toBe(false);
    expect(wantsTrainedAI('')).toBe(false);
  });

  it('recognises the Fabio opponent', () => {
    expect(wantsFabio('?ia=fabio')).toBe(true);
    expect(wantsFabio('?ia=fabio&noai')).toBe(false);
    expect(wantsFabio('?ia=treinada')).toBe(false);
  });

  it('loads the trained Fabio only from a readable file', () => {
    expect(wantsTrainedFabio('?ia=fabio-treinado')).toBe(true);
    expect(wantsFabio('?ia=fabio-treinado')).toBe(false);
    expect(readFabioChampion('<!doctype html>')).toBeNull();
    expect(readFabioChampion(JSON.stringify({ version: 3, tuning: { waveSize: 6, towers: 40 } })))
      .toMatchObject({ version: 3, tuning: { waveSize: 6, towers: 2 } });
  });

  it('rejects a missing or broken champion file and sanitizes a loaded one', () => {
    expect(readChampion(undefined)).toBeNull();
    expect(readChampion('<!doctype html>')).toBeNull();
    expect(readChampion('{"version":1}')).toBeNull();
    expect(readChampion(JSON.stringify({ version: 2, generation: 9, strategy: { waveSize: 6, maxTowers: 50 } })))
      .toMatchObject({ version: 2, generation: 9, strategy: { waveSize: 6, maxTowers: 2 } });
  });
});

describe('league opponents', () => {
  it('reads the leader or a named profile, falling back to the starting points', () => {
    expect(wantedProfile('?ia=lider')).toBe('lider');
    expect(wantedProfile('?ia=muralha')).toBe('muralha');
    expect(wantedProfile('?ia=fabio')).toBeNull();
    expect(wantedProfile('?ia=liga-fabio')).toBe('fabio');
    expect(wantedProfile('?ia=lider&noai')).toBeNull();
    const file = JSON.stringify({ generation: 7, leader: 'cacador', profiles: { cacador: { raidArmy: 6, attackRoute: 0 } } });
    const leader = readLeagueOpponent('lider', file);
    expect(leader.profile.id).toBe('cacador');
    expect(leader.generation).toBe(7);
    // The signature limits also apply to a hand-edited file.
    expect(leader.tuning).toMatchObject({ raidArmy: 6, attackRoute: 1 });
    const fresh = readLeagueOpponent('muralha', '<!doctype html>');
    expect(fresh.generation).toBeNull();
    expect(fresh.tuning).toEqual(fresh.profile.start);
  });
});

describe('?ia=ia02', () => {
  it('is wanted only by that address, and never with noai', () => {
    expect(wantsIa02('?ia=ia02')).toBe(true);
    expect(wantsIa02('?ia=treinada')).toBe(false);
    expect(wantsIa02('?ia=ia02&noai')).toBe(false);
    expect(wantsIa02('')).toBe(false);
  });

  it('keeps the troop floors the trainings use', () => {
    expect(IA02_FLOORS).toEqual({ shieldbearer: 3, archer: 4, knight: 2 });
  });
});
