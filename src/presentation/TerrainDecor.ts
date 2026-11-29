import type Phaser from 'phaser';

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

/** Painted once into the static terrain texture, so it costs nothing per frame. */
export function paintMeadowCell(graphics: Phaser.GameObjects.Graphics, x: number, y: number, size: number): void {
  const noise = meadowNoise(x, y);
  if (noise > 0.6) graphics.fillStyle(0xc4d65a, Math.min(0.2, (noise - 0.6) * 0.65)).fillRect(x * size, y * size, size, size);
  else if (noise < 0.4) graphics.fillStyle(0x23684a, Math.min(0.2, (0.4 - noise) * 0.65)).fillRect(x * size, y * size, size, size);
}

/** A faint patch of bare earth grounds a gold deposit without outlining it. */
export function paintMineGround(graphics: Phaser.GameObjects.Graphics, x: number, y: number, size: number): void {
  const cx = x * size + size / 2, cy = y * size + size / 2;
  graphics.fillStyle(0x6f6238, 0.22).fillEllipse(cx, cy, size * 2.8, size * 1.5);
  graphics.fillStyle(0x6f6238, 0.28).fillEllipse(cx, cy, size * 1.8, size);
}
