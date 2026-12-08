/**
 * Aparência das tropas comuns de cada raça, pintada sobre as folhas do Tiny Swords ao carregar.
 * Como em unitVariants.ts, nada derivado é gravado: só este código, e a cor do time é mantida
 * (escudo, tecido e lenço seguem azul ou vermelho).
 */
import {
  CLOTH, colourRegions, disc, paintAmbusher, recolor, rect, shape, SKIN, SKIN_SHADE,
  type Box, type PixelFrame, type RGB,
} from './unitVariants';

export type RaceLookKind = 'soldier' | 'shieldbearer' | 'archer' | 'scout';
export const RAFFITZ_KINDS: readonly RaceLookKind[] = ['soldier', 'shieldbearer', 'archer', 'scout'];
export const isRaffitzKind = (kind: string): kind is RaceLookKind => (RAFFITZ_KINDS as readonly string[]).includes(kind);

const FUR: RGB = [136, 150, 108];
const PINK: RGB = [206, 128, 122];
const IVORY: RGB = [255, 246, 220];
const IRON: RGB = [150, 128, 112];
const IRON_SHADE: RGB = [104, 86, 78];
const RUST: RGB[] = [[196, 150, 110], [142, 98, 72], [96, 66, 56]];
const LEATHER: RGB[] = [[168, 120, 76], [128, 86, 54], [90, 58, 40]];
// Weapon and hat colours of the yellow and red sheets, light to dark.
const YELLOW_GEAR: RGB[] = [[255, 250, 186], [213, 204, 69], [172, 146, 86]];
const RED_GEAR: RGB[] = [[232, 206, 145], [207, 156, 113], [148, 116, 103]];

/** Tattered ear, torn snout, goggles pushed over the brow: the same cast as the Emboscador. */
function ratFeatures(frame: PixelFrame, at: Box, helmet: boolean): void {
  const { left: x, top: y } = at;
  const w = at.right - at.left;
  const lens: RGB = [240, 184, 74];
  // Tail curling out behind the body.
  shape(frame, [[x - 2, y + w + 12], [x - 14, y + w + 14], [x - 24, y + w + 6], [x - 26, y + w - 4], [x - 22, y + w - 4], [x - 19, y + w + 2], [x - 12, y + w + 7], [x - 2, y + w + 5]], PINK, { behind: true });
  // Two ears, one with a bite taken out of it.
  shape(frame, [[x + 2, y + 5], [x - 3, y - 7], [x + 3, y - 12], [x + 9, y - 4]], FUR);
  shape(frame, [[x + 3, y + 1], [x + 1, y - 6], [x + 4, y - 8], [x + 6, y - 2]], PINK, { outline: 0 });
  shape(frame, [[x + w - 7, y + 3], [x + w - 6, y - 9], [x + w - 2, y - 6], [x + w, y - 10], [x + w + 3, y + 3]], FUR);
  // Snout jutting from the visor, with an Orc's tusks pointing up.
  const snoutY = y + Math.round(at.bottom - at.top) * (helmet ? 0.55 : 0.5);
  const front = x + w;
  shape(frame, [[front - 8, snoutY - 3], [front + 7, snoutY + 1], [front + 7, snoutY + 7], [front - 8, snoutY + 9]], FUR);
  shape(frame, disc(front + 8, snoutY + 3, 2.5), PINK);
  shape(frame, [[front - 4, snoutY + 9], [front, snoutY + 9], [front - 2, snoutY + 2]], IVORY, { outline: 1 });
  shape(frame, [[front + 2, snoutY + 8], [front + 6, snoutY + 7], [front + 5, snoutY + 2]], IVORY, { outline: 1 });
  // Goggles strapped across the brow.
  const gy = y + (helmet ? 7 : 2);
  shape(frame, rect(x + 1, gy - 2, w - 1, 4), [58, 36, 28], { outline: 0 });
  for (const gx of [x + Math.round(w * 0.3), x + Math.round(w * 0.7)]) {
    shape(frame, disc(gx, gy, 3.5), lens);
    shape(frame, rect(gx - 2, gy - 2, 2, 1), [255, 243, 196], { outline: 0 });
  }
}

function rustyGear(frame: PixelFrame): void {
  const swaps: [RGB, RGB][] = [];
  for (const set of [YELLOW_GEAR, RED_GEAR]) set.forEach((from, i) => swaps.push([from, RUST[i]]));
  recolor(frame, swaps);
}

/** Paints one frame in place; false (frame untouched) when the head cannot be found. */
export function paintRaffitz(kind: RaceLookKind, frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((region) => region.area >= 40);
  if (regions.length === 0) return false;
  const face = regions.reduce((best, region) => (region.area > best.area ? region : best));
  const cloth = (CLOTH.find((colour) => colourRegions(frame, colour).length > 0) ?? CLOTH[0]) as RGB;
  if (kind === 'archer' || kind === 'scout') {
    // Hooded units: the hat becomes a worn cowl and the Emboscador's head takes its place, a little smaller.
    for (const set of [YELLOW_GEAR, RED_GEAR]) recolor(frame, set.map((from, i): [RGB, RGB] => [from, kind === 'archer' ? LEATHER[i] : RUST[i]]));
    paintAmbusher(frame, face, cloth);
    return true;
  }
  recolor(frame, [[SKIN, IRON], [SKIN_SHADE, IRON_SHADE]]);
  rustyGear(frame);
  ratFeatures(frame, face, true);
  return true;
}

/** Copy of a sheet with every frame painted in the Raffitz look. */
export function paintedRaffitzSheet(kind: RaceLookKind, source: CanvasImageSource & { width: number; height: number }, frameSize: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let left = 0; left + frameSize <= canvas.width; left += frameSize) {
    paintRaffitz(kind, { data: image.data, stride: canvas.width, left, size: frameSize });
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
