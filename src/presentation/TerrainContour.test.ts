import { describe, expect, it } from 'vitest';
import type { Terrain } from '../map/MapGrid';
import { coverage, isOpenGround } from './TerrainContour';

/** A square lake covering cells 2..5 on both axes. */
const lake = (x: number, y: number): Terrain => (x >= 2 && x <= 5 && y >= 2 && y <= 5 ? 'water' : 'plain');

describe('terrain contour', () => {
  it('keeps straight edges on the cell border', () => {
    expect(coverage(lake, 'water', 2, 4)).toBeCloseTo(0.5, 5);
    expect(coverage(lake, 'water', 4, 4)).toBeCloseTo(1, 5);
  });

  it('rounds corners without erasing the corner cell', () => {
    expect(coverage(lake, 'water', 2.05, 2.05)).toBeLessThan(0.5);
    expect(coverage(lake, 'water', 2.5, 2.5)).toBeGreaterThan(0.5);
  });

  it('does not invent an outline next to unknown cells', () => {
    const half = (x: number, y: number): Terrain | null => (x < 4 ? lake(x, y) : null);
    expect(coverage(half, 'water', 3.99, 4)).toBeCloseTo(1, 5);
  });

  it('skips cells far from any shaped terrain', () => {
    expect(isOpenGround(lake, 9, 9)).toBe(true);
    expect(isOpenGround(lake, 6, 4)).toBe(false);
  });
});
