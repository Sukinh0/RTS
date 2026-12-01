import { describe, expect, it } from 'vitest';
import { grainAlong, mirror, rasterize, type Sample } from './villageDraw';

describe('village brush', () => {
  it('rings a shape with ink without covering it', () => {
    const { fill, ring } = rasterize([[10, 10], [14, 10], [14, 14], [10, 14]], 3);
    expect(fill).toHaveLength(16);
    const covered = new Set(fill.map(String));
    expect(ring.every((pixel) => !covered.has(String(pixel)))).toBe(true);
    expect(ring.map(String)).toContain('7,11');
    expect(ring.map(String)).not.toContain('6,11');
  });

  it('tiles a sample back and forth', () => {
    expect([-1, 0, 2, 3, 5, 6].map((value) => mirror(value, 3))).toEqual([0, 0, 2, 2, 0, 0]);
  });

  it('runs the wood grain along the beam', () => {
    // Two columns: red on one side of the beam, green on the other.
    const sample: Sample = { width: 2, height: 1, data: new Uint8ClampedArray([200, 0, 0, 255, 0, 200, 0, 255]) };
    const wood = grainAlong(sample, [0, 0], [100, 0], 8);
    expect(wood(10, -3)).toEqual([200, 0, 0]);
    expect(wood(90, -3)).toEqual([200, 0, 0]);
    expect(wood(10, 3)).toEqual([0, 200, 0]);
  });
});
