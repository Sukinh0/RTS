import { describe, expect, it } from 'vitest';
import { meadowNoise, plateauFrame } from './TerrainDecor';

describe('terrain decoration', () => {
  it('produces deterministic meadow noise inside [0, 1]', () => {
    for (let y = 0; y < 60; y += 7) {
      for (let x = 0; x < 60; x += 5) {
        const value = meadowNoise(x, y);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
        expect(meadowNoise(x, y)).toBe(value);
      }
    }
  });

  it('picks plateau tiles only from the elevated columns of the tileset', () => {
    expect(plateauFrame(true, false, true, false)).toBe(5);
    expect(plateauFrame(false, false, false, false)).toBe(15);
    expect(plateauFrame(false, true, false, true)).toBe(25);
  });
});
