import { describe, expect, it } from 'vitest';
import { ShelfPacker } from './ShelfPacker';

describe('ShelfPacker', () => {
  it('packs frames left to right, then on new shelves, without overlap', () => {
    const packer = new ShelfPacker(36, 32, 2);
    const a = packer.add(10, 8)!;
    const b = packer.add(10, 12)!;
    const c = packer.add(10, 6)!;
    const d = packer.add(10, 6)!;
    expect(a).toEqual({ x: 0, y: 0 });
    expect(b).toEqual({ x: 12, y: 0 });
    expect(c).toEqual({ x: 24, y: 0 });
    expect(d).toEqual({ x: 0, y: 14 });
  });

  it('refuses frames that cannot fit the page', () => {
    const packer = new ShelfPacker(16, 16, 2);
    expect(packer.add(20, 4)).toBeNull();
    expect(packer.add(16, 16)).toEqual({ x: 0, y: 0 });
    expect(packer.add(4, 4)).toBeNull();
  });
});
