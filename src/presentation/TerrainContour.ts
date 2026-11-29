import type Phaser from 'phaser';
import type { Terrain } from '../map/MapGrid';

/**
 * Rounded outlines for lakes, plateaus and patch floors. Presentation only:
 * the logical grid, collision and resources stay square.
 */
type TerrainAt = (x: number, y: number) => Terrain | null;
export type Rgba = readonly [number, number, number, number];

export const SAMPLES_PER_CELL = 4;
const CLEAR: Rgba = [0, 0, 0, 0];
const SHAPED: ReadonlySet<Terrain> = new Set(['water', 'mountain', 'forest', 'stone']);

/** Quadratic B-spline weights of the previous, current and next cell at offset t in [0, 1). */
function weights(t: number): [number, number, number] {
  return [0.5 * (1 - t) ** 2, 0.75 - (t - 0.5) ** 2, 0.5 * t ** 2];
}

/**
 * How much of `kind` surrounds a point given in cell units (0.5 is the outline).
 * Straight edges stay on the cell border and corners come out round.
 * Unknown neighbours copy the sampled cell, so fog never creates a fake outline.
 */
export function coverage(terrainAt: TerrainAt, kind: Terrain, u: number, v: number): number {
  const cx = Math.floor(u), cy = Math.floor(v);
  const own = terrainAt(cx, cy);
  const wx = weights(u - cx), wy = weights(v - cy);
  let total = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if ((terrainAt(cx + dx, cy + dy) ?? own) === kind) total += wx[dx + 1] * wy[dy + 1];
    }
  }
  return total;
}

function grain(x: number, y: number): number {
  return (((Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 9) % 1000) / 999;
}

/** Gentle two-sample-wide wobble so outlines do not look drawn with a ruler. */
function wobble(sx: number, sy: number): number {
  return (grain(sx >> 1, sy >> 1) - 0.5) * 0.09;
}

/** Colour of one sample; `plateau` supplies the grass texture of the raised ground. */
export function sampleColor(terrainAt: TerrainAt, sx: number, sy: number, plateau: (x: number, y: number) => Rgba): Rgba {
  const u = (sx + 0.5) / SAMPLES_PER_CELL, v = (sy + 0.5) / SAMPLES_PER_CELL;
  const noise = wobble(sx, sy);

  const mountain = coverage(terrainAt, 'mountain', u, v) + noise;
  if (mountain >= 0.5) {
    if (mountain < 0.58) return [47, 90, 74, 255];
    if (mountain < 0.68) return [202, 214, 106, 255];
    return plateau(sx, sy);
  }
  const water = coverage(terrainAt, 'water', u, v) + noise;
  if (water >= 0.5) {
    if (water < 0.6) return [216, 199, 138, 255];
    if (water < 0.67) return [232, 255, 244, 255];
    if (water < 0.86) return [101, 188, 176, 255];
    return grain(sx >> 2, sy) > 0.96 ? [120, 196, 188, 255] : [74, 167, 164, 255];
  }
  // Rock band and soft shadow around the plateau give it volume on every side.
  if (mountain >= 0.34) return grain(sx, sy >> 1) > 0.5 ? [82, 128, 124, 255] : [104, 154, 148, 255];
  if (mountain >= 0.16) return [23, 59, 54, 105];
  if (water >= 0.4) return [52, 98, 62, 120];

  const forest = coverage(terrainAt, 'forest', u, v) + noise * 2;
  if (forest >= 0.5) return [31, 77, 51, 108];
  const stone = coverage(terrainAt, 'stone', u, v) + noise * 2;
  if (stone >= 0.5) return [125, 122, 106, grain(sx, sy) > 0.88 ? 190 : 155];
  if (forest >= 0.3) return [31, 77, 51, 50];
  if (stone >= 0.3) return [125, 122, 106, 70];
  return CLEAR;
}

/** True when no shaped terrain is close enough to colour any sample of the cell. */
export function isOpenGround(terrainAt: TerrainAt, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const terrain = terrainAt(x + dx, y + dy);
      if (terrain && SHAPED.has(terrain)) return false;
    }
  }
  return true;
}

const KEY = 'terrain-contour';
const PLATEAU_TILE = 64;

/** Canvas overlay repainted only around cells whose known terrain changed. */
export class ContourLayer {
  private readonly dirty = new Set<number>();
  private readonly cell: ImageData;
  private readonly plateauPixels: Uint8ClampedArray | null;

  private constructor(
    private readonly texture: Phaser.Textures.CanvasTexture,
    private readonly width: number, private readonly height: number,
    plateauSource: CanvasImageSource | null,
  ) {
    this.cell = texture.context.createImageData(SAMPLES_PER_CELL, SAMPLES_PER_CELL);
    this.plateauPixels = null;
    if (!plateauSource) return;
    const scratch = document.createElement('canvas');
    scratch.width = scratch.height = PLATEAU_TILE;
    const context = scratch.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    // Centre grass tile of the elevated tileset (column 6, row 1).
    context.drawImage(plateauSource, 384, 64, PLATEAU_TILE, PLATEAU_TILE, 0, 0, PLATEAU_TILE, PLATEAU_TILE);
    this.plateauPixels = context.getImageData(0, 0, PLATEAU_TILE, PLATEAU_TILE).data;
  }

  static create(
    scene: Phaser.Scene, width: number, height: number, cellSize: number, depth: number,
  ): ContourLayer | null {
    if (scene.textures.exists(KEY)) scene.textures.remove(KEY);
    const texture = scene.textures.createCanvas(KEY, width * SAMPLES_PER_CELL, height * SAMPLES_PER_CELL);
    if (!texture) return null;
    // 1 = Phaser.Textures.FilterMode.NEAREST: keeps the pixel-art edge crisp.
    texture.setFilter(1);
    scene.add.image(0, 0, KEY).setOrigin(0).setScale(cellSize / SAMPLES_PER_CELL).setDepth(depth);
    const source = scene.textures.exists('tiny-terrainHigh')
      ? scene.textures.get('tiny-terrainHigh').getSourceImage() as HTMLImageElement : null;
    return new ContourLayer(texture, width, height, source);
  }

  /** A change in one cell reshapes the outline of its eight neighbours too. */
  markDirty(x: number, y: number): void {
    for (let ny = Math.max(0, y - 1); ny <= Math.min(this.height - 1, y + 1); ny += 1) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(this.width - 1, x + 1); nx += 1) {
        this.dirty.add(ny * this.width + nx);
      }
    }
  }

  clear(): void {
    this.dirty.clear();
    this.texture.context.clearRect(0, 0, this.texture.width, this.texture.height);
    this.texture.refresh();
  }

  flush(terrainAt: TerrainAt): void {
    if (this.dirty.size === 0) return;
    const plateau = (sx: number, sy: number): Rgba => {
      const pixels = this.plateauPixels;
      if (!pixels) return [154, 184, 80, 255];
      const at = (((sy * 3) % PLATEAU_TILE) * PLATEAU_TILE + ((sx * 3) % PLATEAU_TILE)) * 4;
      return [pixels[at], pixels[at + 1], pixels[at + 2], 255];
    };
    for (const index of this.dirty) {
      const x = index % this.width, y = Math.floor(index / this.width);
      const px = x * SAMPLES_PER_CELL, py = y * SAMPLES_PER_CELL;
      // Cells still unknown stay empty: the fog must not hint at what is there.
      if (!terrainAt(x, y) || isOpenGround(terrainAt, x, y)) {
        this.texture.context.clearRect(px, py, SAMPLES_PER_CELL, SAMPLES_PER_CELL);
        continue;
      }
      for (let j = 0; j < SAMPLES_PER_CELL; j += 1) {
        for (let i = 0; i < SAMPLES_PER_CELL; i += 1) {
          this.cell.data.set(sampleColor(terrainAt, px + i, py + j, plateau), (j * SAMPLES_PER_CELL + i) * 4);
        }
      }
      this.texture.context.putImageData(this.cell, px, py);
    }
    this.dirty.clear();
    this.texture.refresh();
  }
}
