import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', () => ({ default: {} }));
import { stakeSpots } from './BarricadeVisuals';

describe('barricade stakes', () => {
  it('closes a horizontal run from end to end', () => {
    for (const mask of [0, 2, 8, 10]) expect(stakeSpots(mask).map(([x]) => x)).toEqual([24, 48, 72]);
  });

  it('stacks a vertical run so neighbouring cells meet without a gap', () => {
    const rows = stakeSpots(1 | 4).map(([, y]) => y);
    // Spacing stays one third of a cell, including across the border to the next cell.
    expect(rows).toEqual([38, 62, 86, 110]);
  });

  it('turns a corner with one arm each way', () => {
    expect(stakeSpots(1 | 2)).toEqual([[48, 38], [48, 62], [48, 86], [72, 86]]);
  });
});
