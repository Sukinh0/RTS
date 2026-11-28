import type Phaser from 'phaser';
import type { Terrain } from '../map/MapGrid';

/** Ground painting only: nothing here is read by the simulation. */
type TerrainAt = (x: number, y: number) => Terrain | null;

/** Smooth, deterministic value noise in [0, 1], used for broad meadow patches. */
export function meadowNoise(x: number, y: number, scale = 9): number {
  const corner = (cx: number, cy: number) => ((Math.imul(cx, 374761393) ^ Math.imul(cy, 668265263)) >>> 7) % 1000 / 999;
  const gx = Math.floor(x / scale), gy = Math.floor(y / scale);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const tx = smooth(x / scale - gx), ty = smooth(y / scale - gy);
  const top = corner(gx, gy) * (1 - tx) + corner(gx + 1, gy) * tx;
  const bottom = corner(gx, gy + 1) * (1 - tx) + corner(gx + 1, gy + 1) * tx;
  return top * (1 - ty) + bottom * ty;
}

/** Plateau top frame (columns 5-7, rows 0-2 of the 9-column elevated tileset). */
export function plateauFrame(north: boolean, south: boolean, west: boolean, east: boolean): number {
  const row = north ? 0 : south ? 2 : 1;
  const column = west ? 5 : east ? 7 : 6;
  return row * 9 + column;
}

const FLOOR: Partial<Record<Terrain, { color: number; alpha: number }>> = {
  forest: { color: 0x1f4d33, alpha: 0.42 },
  stone: { color: 0x7d7a6a, alpha: 0.62 },
};

const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;

/** Painted once into the static terrain texture, so it costs nothing per frame. */
export function paintMeadowCell(graphics: Phaser.GameObjects.Graphics, x: number, y: number, size: number): void {
  const noise = meadowNoise(x, y);
  if (noise > 0.6) graphics.fillStyle(0xc4d65a, Math.min(0.2, (noise - 0.6) * 0.65)).fillRect(x * size, y * size, size, size);
  else if (noise < 0.4) graphics.fillStyle(0x23684a, Math.min(0.2, (0.4 - noise) * 0.65)).fillRect(x * size, y * size, size, size);
}

export function paintGroundCell(
  graphics: Phaser.GameObjects.Graphics, terrainAt: TerrainAt,
  x: number, y: number, size: number,
): void {
  const terrain = terrainAt(x, y);
  if (!terrain) return;
  const px = x * size, py = y * size;

  const floor = FLOOR[terrain];
  if (floor) {
    graphics.fillStyle(floor.color, floor.alpha).fillRect(px, py, size, size);
    // A soft one-third-cell fringe hides the hard grid edge of each patch.
    const fringe = size / 3;
    graphics.fillStyle(floor.color, floor.alpha * 0.45);
    for (const [dx, dy] of SIDES) {
      const neighbor = terrainAt(x + dx, y + dy);
      if (neighbor !== 'plain') continue;
      graphics.fillRect(
        dx < 0 ? px - fringe : dx > 0 ? px + size : px,
        dy < 0 ? py - fringe : dy > 0 ? py + size : py,
        dx ? fringe : size, dy ? fringe : size,
      );
    }
  }

  if (terrain === 'mine') {
    // A mine is a single logical cell: a wide halo keeps it findable when zoomed out.
    const cx = px + size / 2, cy = py;
    graphics.fillStyle(0x8a6a2e, 0.35).fillEllipse(cx, cy + 2, size * 5, size * 3.4);
    graphics.fillStyle(0x9a7a3c, 0.75).fillEllipse(cx, cy + 2, size * 3.6, size * 2.4);
    graphics.lineStyle(1.5, 0xffe27a, 0.9).strokeEllipse(cx, cy + 2, size * 4.2, size * 2.9);
  }

  if (terrain === 'mountain') {
    // Dark rim on the surrounding grass lifts the plateau off the ground.
    for (const [dx, dy] of SIDES) {
      const neighbor = terrainAt(x + dx, y + dy);
      if (neighbor === null || neighbor === 'mountain') continue;
      const depth = dy > 0 ? size * 1.6 : size / 2;
      graphics.fillStyle(0x173b36, 0.42).fillRect(
        dx < 0 ? px - depth : dx > 0 ? px + size : px,
        dy < 0 ? py - depth : dy > 0 ? py + size : py,
        dx ? depth : size, dy ? depth : size,
      );
    }
  }

  if (terrain === 'water') {
    // Shallow band, sandy bank and foam line on every side that touches land.
    const bands = [
      { offset: 0, width: 5, color: 0x7fd0c0, alpha: 0.55 },
      { offset: 0, width: 2.5, color: 0xd8c78a, alpha: 1 },
      { offset: 2.5, width: 1, color: 0xe8fff4, alpha: 0.9 },
    ];
    for (const band of bands) {
      graphics.fillStyle(band.color, band.alpha);
      for (const [dx, dy] of SIDES) {
        const neighbor = terrainAt(x + dx, y + dy);
        if (neighbor === null || neighbor === 'water') continue;
        graphics.fillRect(
          dx > 0 ? px + size - band.offset - band.width : dx < 0 ? px + band.offset : px,
          dy > 0 ? py + size - band.offset - band.width : dy < 0 ? py + band.offset : py,
          dx ? band.width : size, dy ? band.width : size,
        );
      }
    }
  }
}
