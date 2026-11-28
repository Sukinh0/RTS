import { describe, expect, it } from 'vitest';
import { readChampion, readFabioChampion, wantsFabio, wantsTrainedAI, wantsTrainedFabio } from './trainedAI';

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
