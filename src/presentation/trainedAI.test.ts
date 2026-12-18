import { describe, expect, it } from 'vitest';
import { DEFAULT_CHAMPION_TUNING, IA02_FLOORS } from '../core/ai/champion';
import { sanitizeFabio } from '../training/fabio/genome';
import { readChampion, readFabioChampion, readIa02Champion, readLeagueOpponent, wantedProfile, wantsFabio, wantsTrainedAI, wantsTrainedFabio } from './trainedAI';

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

describe('IA 0.2 champion file', () => {
  it('reads version, generation, tuning, floors and platoons', () => {
    const champion = readIa02Champion(JSON.stringify({
      version: 3, generation: 21, tuning: { waveSize: 6 }, floors: { archer: 6, knight: 0, bogus: 4 }, platoons: false,
    }));
    expect(champion).toMatchObject({ version: 3, generation: 21, platoons: false, fromFile: true });
    expect(champion.tuning.waveSize).toBe(6);
    expect(champion.floors).toEqual({ archer: 6 });
  });

  it('defaults floors and platoons to what the trainings use when the file lacks them', () => {
    const champion = readIa02Champion(JSON.stringify({ version: 2, generation: 19, tuning: DEFAULT_CHAMPION_TUNING }));
    expect(champion.floors).toEqual(IA02_FLOORS);
    expect(champion.platoons).toBe(true);
  });

  it('falls back to the built-in champion when the file is missing or is a page', () => {
    for (const text of [undefined, '', '<!doctype html><html></html>', '{"tuning": 5}', 'null']) {
      const champion = readIa02Champion(text);
      expect(champion.fromFile).toBe(false);
      expect(champion.tuning).toEqual(sanitizeFabio(DEFAULT_CHAMPION_TUNING));
      expect(champion.floors).toEqual(IA02_FLOORS);
      expect(champion.platoons).toBe(true);
    }
  });
});
