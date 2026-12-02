import Phaser from 'phaser';
import { BARRICADE_VISUALS, barricadeTextureKey } from './VisualRegistry';
import { banded, grainAlong, paint, strip, type Point, type Sample } from './villageDraw';

/** Canvas of one cell, at the pack's pixel scale; neighbouring cells overlap so runs stay closed. */
export const BARRICADE_CANVAS = { width: 96, height: 112 } as const;
/** Ground line of the cell inside the canvas, and one cell measured in canvas pixels. */
const GROUND = 94;
const CELL = 72;
const CENTRE = BARRICADE_CANVAS.width / 2;
const STEP = CELL / 3;

/**
 * Where the stakes of a cell stand, back to front. Links are bits: north 1, east 2, south 4,
 * west 8. A cell with no vertical link is a full horizontal run, so ends and lone pieces close it.
 */
export function stakeSpots(mask: number): Point[] {
  const north = !!(mask & 1); const east = !!(mask & 2);
  const south = !!(mask & 4); const west = !!(mask & 8);
  const base = GROUND - 8;
  const spots: Point[] = [[CENTRE, base - STEP]];
  if (!north && !south) spots.pop();
  spots.push([CENTRE, base]);
  if (east || west || (!north && !south)) {
    if (west || (!north && !south)) spots.push([CENTRE - STEP, base]);
    if (east || (!north && !south)) spots.push([CENTRE + STEP, base]);
  }
  if (north) spots.push([CENTRE, base - STEP * 2]);
  if (south) spots.push([CENTRE, base + STEP]);
  return spots.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

function stake(context: CanvasRenderingContext2D, wood: Sample, [x, y]: Point, index: number): void {
  const height = index % 2 ? 40 : 45;
  const foot: Point = [x, y + 7];
  const neck: Point = [x, y - height + 10];
  paint(context, strip(foot, neck, 19), grainAlong(wood, foot, neck, 19));
  // The sharpened tip shows the pale inner wood.
  paint(context, [[x - 10, neck[1]], [x, neck[1] - 15], [x + 10, neck[1]]],
    banded(x - 10, 20, [[222, 199, 128], [190, 168, 112], [151, 117, 62]]));
}

/** Compose one reusable palisade image per connection mask, with the pack's own wood grain. */
export function registerBarricadeTextures(scene: Phaser.Scene): void {
  const house = BARRICADE_VISUALS.sourceKey;
  if (!scene.textures.exists(house)) return;
  const source = scene.textures.get(house).getSourceImage() as HTMLImageElement;
  if (!source?.width || !source?.height) return;
  const crop = document.createElement('canvas');
  crop.width = 7;
  crop.height = 28;
  const cropContext = crop.getContext('2d', { willReadFrequently: true })!;
  cropContext.drawImage(source, 101, 131, 7, 28, 0, 0, 7, 28);
  const wood: Sample = { data: cropContext.getImageData(0, 0, 7, 28).data, width: 7, height: 28 };

  for (let mask = 0; mask < 16; mask += 1) {
    const key = barricadeTextureKey(mask);
    if (scene.textures.exists(key)) continue;
    const texture = scene.textures.createCanvas(key, BARRICADE_CANVAS.width, BARRICADE_CANVAS.height);
    if (!texture) return;
    const context = texture.getContext();
    context.imageSmoothingEnabled = false;
    const spots = stakeSpots(mask);
    context.fillStyle = 'rgba(24, 52, 44, 0.32)';
    for (const [x, y] of spots) context.fillRect(x - 14, y + 3, 30, 9);
    spots.forEach((spot, index) => {
      stake(context, wood, spot, index);
    });
    // A rope lashes the front row together.
    const front = spots.filter(([, y]) => y === GROUND - 8).map(([x]) => x);
    if (front.length > 1) {
      const from: Point = [Math.min(...front) - (mask & 8 ? STEP / 2 : 6), GROUND - 22];
      const to: Point = [Math.max(...front) + (mask & 2 ? STEP / 2 : 6), GROUND - 24];
      paint(context, strip(from, to, 4), () => [222, 199, 128], 2);
    }
    texture.refresh();
  }
}
