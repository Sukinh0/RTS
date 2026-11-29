import type Phaser from 'phaser';
import type { Terrain } from '../map/MapGrid';
import { meadowNoise } from './TerrainDecor';

/**
 * Rounded outlines for lakes, plateaus and patch floors. Presentation only:
 * the logical grid, collision and resources stay square.
 */
type TerrainAt = (x: number, y: number) => Terrain | null;
export type Rgba = readonly [number, number, number, number];

/** One sample per world pixel (cells are 12 px). */
export const SAMPLES_PER_CELL = 12;
/** Cells per canvas side: only the canvases that changed are re-uploaded. */
const CHUNK_CELLS = 16;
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

type Rgb = [number, number, number];

function mix(from: Rgb, to: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return [0, 1, 2].map((i) => Math.round(from[i] + (to[i] - from[i]) * k)) as Rgb;
}

const opaque = (color: Rgb): Rgba => [color[0], color[1], color[2], 255];

const SHALLOW: Rgb = [112, 194, 180];
const WATER: Rgb = [74, 167, 164];
const DEEP: Rgb = [62, 150, 156];

/** Shore-to-depth gradient with soft light patches and thin ripple strokes. */
function waterColor(depth: number, sx: number, sy: number): Rgba {
  if (depth < 0.565) return [214, 197, 139, 255];
  if (depth < 0.605) return [229, 250, 239, 255];
  let color = depth < 0.86 ? mix(SHALLOW, WATER, (depth - 0.605) / 0.255) : WATER;
  if (depth >= 0.86) {
    const swell = meadowNoise(sx, sy, 56);
    color = swell < 0.5 ? mix(WATER, DEEP, (0.5 - swell) * 1.8) : mix(WATER, SHALLOW, (swell - 0.5) * 0.35);
    // Sparse one-pixel-high strokes, offset on alternating rows.
    const row = Math.floor(sy / 9), column = Math.floor((sx + (row % 2) * 13) / 26);
    const along = (sx + (row % 2) * 13) % 26;
    if (sy % 9 === 4 && grain(column, row) > 0.82 && along >= 6 && along < 17) {
      color = mix(color, [170, 224, 214], along === 6 || along === 16 ? 0.3 : 0.6);
    }
  }
  return opaque(color);
}

/** Sparse hand-drawn grass tufts and flowers, one candidate per 20 px block. */
function plateauDetail(sx: number, sy: number): Rgba | null {
  const column = Math.floor(sx / 20), row = Math.floor(sy / 20);
  const pick = grain(column, row);
  if (pick < 0.62) return null;
  const dx = sx - column * 20 - 4 - Math.floor(grain(row, column) * 10);
  const dy = sy - row * 20 - 4 - Math.floor(grain(column + 7, row + 3) * 10);
  if (pick > 0.95) {
    // Four-petal flower with a warm centre.
    if (dx === 1 && dy === 1) return [232, 176, 62, 255];
    return Math.abs(dx - 1) + Math.abs(dy - 1) === 1 ? [246, 244, 214, 255] : null;
  }
  const blade = (dx === 0 && dy >= 2 && dy <= 3) || (dx === 2 && dy >= 0 && dy <= 3) || (dx === 4 && dy >= 1 && dy <= 3);
  if (blade) return [104, 138, 62, 255];
  return dy === 4 && dx >= 0 && dx <= 4 ? [128, 158, 68, 255] : null;
}

/** Colour of one sample; `plateau` supplies the grass texture of the raised ground. */
export function sampleColor(terrainAt: TerrainAt, sx: number, sy: number, plateau: (x: number, y: number) => Rgba): Rgba {
  const u = (sx + 0.5) / SAMPLES_PER_CELL, v = (sy + 0.5) / SAMPLES_PER_CELL;
  // Broad, smooth wobble so outlines look natural without turning jagged.
  const noise = (meadowNoise(sx, sy, 10) - 0.5) * 0.09;

  const mountain = coverage(terrainAt, 'mountain', u, v) + noise;
  if (mountain >= 0.5) {
    const base = plateau(sx, sy);
    if (mountain < 0.535) return [47, 90, 74, 255];
    const detail = mountain >= 0.72 ? plateauDetail(sx, sy) : null;
    if (detail) return detail;
    // Sunlit lip fading into the plateau grass.
    if (mountain < 0.68) return opaque(mix([206, 219, 108], [base[0], base[1], base[2]], (mountain - 0.56) / 0.12));
    return base;
  }
  const water = coverage(terrainAt, 'water', u, v) + noise;
  if (water >= 0.5) return waterColor(water, sx, sy);
  // Rock band with rounded stones, then a soft shadow on the grass.
  if (mountain >= 0.36) {
    const stone = meadowNoise(sx, sy, 4);
    if (mountain < 0.385) return [44, 78, 74, 255];
    return opaque(mix([75, 119, 117], [128, 178, 170], (stone - 0.25) * 1.7));
  }
  if (mountain >= 0.16) return [23, 59, 54, Math.round(130 * (mountain - 0.16) / 0.2)];
  if (water >= 0.4) return [52, 98, 62, Math.round(150 * (water - 0.4) / 0.1)];

  const fade = (value: number) => Math.max(0, Math.min(1, (value - 0.3) / 0.25));
  const forest = coverage(terrainAt, 'forest', u, v) + noise * 2;
  if (forest > 0.3) return [31, 77, 51, Math.round(108 * fade(forest))];
  const stone = coverage(terrainAt, 'stone', u, v) + noise * 2;
  if (stone > 0.3) return [125, 122, 106, Math.round((grain(sx >> 1, sy >> 1) > 0.9 ? 185 : 155) * fade(stone))];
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
/** The ground draws one 64 px tile per cell, so the plateau matches that density. */
const PLATEAU_SAMPLES = SAMPLES_PER_CELL;

/** Canvas overlay repainted only around cells whose known terrain changed. */
export class ContourLayer {
  private readonly dirty = new Set<number>();
  private readonly chunks = new Map<number, Phaser.Textures.CanvasTexture>();
  private readonly plateauPixels: Uint8ClampedArray | null;
  private cell: ImageData | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly width: number, private readonly height: number,
    private readonly cellSize: number, private readonly depth: number,
  ) {
    this.plateauPixels = this.readPlateauTile();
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
    for (const texture of this.chunks.values()) {
      texture.context.clearRect(0, 0, texture.width, texture.height);
      texture.refresh();
    }
  }

  flush(terrainAt: TerrainAt): void {
    if (this.dirty.size === 0) return;
    const touched = new Set<Phaser.Textures.CanvasTexture>();
    const plateau = (sx: number, sy: number): Rgba => {
      const pixels = this.plateauPixels;
      if (!pixels) return [154, 184, 80, 255];
      const at = ((sy % PLATEAU_SAMPLES) * PLATEAU_SAMPLES + (sx % PLATEAU_SAMPLES)) * 4;
      return [pixels[at], pixels[at + 1], pixels[at + 2], 255];
    };
    for (const index of this.dirty) {
      const x = index % this.width, y = Math.floor(index / this.width);
      const chunkX = Math.floor(x / CHUNK_CELLS), chunkY = Math.floor(y / CHUNK_CELLS);
      const chunkIndex = chunkY * Math.ceil(this.width / CHUNK_CELLS) + chunkX;
      // Cells still unknown stay empty: the fog must not hint at what is there.
      const empty = !terrainAt(x, y) || isOpenGround(terrainAt, x, y);
      let texture = this.chunks.get(chunkIndex);
      if (!texture) {
        if (empty) continue;
        const created = this.createChunk(chunkIndex, chunkX, chunkY);
        if (!created) continue;
        texture = created;
      }
      const left = (x % CHUNK_CELLS) * SAMPLES_PER_CELL, top = (y % CHUNK_CELLS) * SAMPLES_PER_CELL;
      touched.add(texture);
      if (empty) {
        texture.context.clearRect(left, top, SAMPLES_PER_CELL, SAMPLES_PER_CELL);
        continue;
      }
      this.cell ??= texture.context.createImageData(SAMPLES_PER_CELL, SAMPLES_PER_CELL);
      for (let j = 0; j < SAMPLES_PER_CELL; j += 1) {
        for (let i = 0; i < SAMPLES_PER_CELL; i += 1) {
          const color = sampleColor(terrainAt, x * SAMPLES_PER_CELL + i, y * SAMPLES_PER_CELL + j, plateau);
          this.cell.data.set(color, (j * SAMPLES_PER_CELL + i) * 4);
        }
      }
      texture.context.putImageData(this.cell, left, top);
    }
    this.dirty.clear();
    for (const texture of touched) texture.refresh();
  }

  private createChunk(index: number, chunkX: number, chunkY: number): Phaser.Textures.CanvasTexture | null {
    const key = `${KEY}-${index}`;
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    const side = CHUNK_CELLS * SAMPLES_PER_CELL;
    const texture = this.scene.textures.createCanvas(key, side, side);
    if (!texture) return null;
    // 1 = Phaser.Textures.FilterMode.NEAREST: keeps the pixel-art edge crisp.
    texture.setFilter(1);
    const span = CHUNK_CELLS * this.cellSize;
    this.scene.add.image(chunkX * span, chunkY * span, key)
      .setOrigin(0).setScale(this.cellSize / SAMPLES_PER_CELL).setDepth(this.depth);
    this.chunks.set(index, texture);
    return texture;
  }

  private readPlateauTile(): Uint8ClampedArray | null {
    if (!this.scene.textures.exists('tiny-terrainHigh')) return null;
    const source = this.scene.textures.get('tiny-terrainHigh').getSourceImage() as HTMLImageElement;
    const scratch = document.createElement('canvas');
    scratch.width = scratch.height = PLATEAU_SAMPLES;
    const context = scratch.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    // Nearest-neighbour keeps the same crisp grain as the ground tile sprite.
    context.imageSmoothingEnabled = false;
    // Centre grass tile of the elevated tileset (column 6, row 1).
    context.drawImage(source, 384, 64, PLATEAU_TILE, PLATEAU_TILE, 0, 0, PLATEAU_SAMPLES, PLATEAU_SAMPLES);
    return context.getImageData(0, 0, PLATEAU_SAMPLES, PLATEAU_SAMPLES).data;
  }
}
