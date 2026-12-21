/**
 * Aparência das tropas de cada raça, pintada sobre as folhas do Tiny Swords ao carregar.
 * Como em unitVariants.ts, nada derivado é gravado: só este código, e a cor do time é mantida
 * (escudo, tecido, manto, manta do cavalo e bandeira seguem azul/ouro ou vermelho/carmesim).
 */
import type { Race } from '../core/races/races';
import {
  CLOTH, colourRegions, paintAmbusher, recolor, rect, shape, SKIN,
  type Box, type PixelFrame, type RGB,
} from './unitVariants';
import {
  isTenguiKind, paintedTenguiSheet, paintTengui, TENGUI_KINDS,
  type TenguiLookKind,
} from './tenguiVariants';
import {
  isPuggnasKind, paintedPuggnasSheet, paintPuggnas, PUGGNAS_KINDS,
  type PuggnasLookKind,
} from './puggnasVariants';

export {
  isPuggnasKind, isTenguiKind, paintedPuggnasSheet, paintedTenguiSheet, paintPuggnas, paintTengui,
  PUGGNAS_KINDS, TENGUI_KINDS, type PuggnasLookKind, type TenguiLookKind,
};

export type RaceLookKind = 'soldier' | 'shieldbearer' | 'archer' | 'scout';
export const RAFFITZ_KINDS: readonly RaceLookKind[] = ['soldier', 'shieldbearer', 'archer', 'scout'];
export const isRaffitzKind = (kind: string): kind is RaceLookKind => (RAFFITZ_KINDS as readonly string[]).includes(kind);

export function raceLookKinds(race: Race | null): readonly (RaceLookKind | TenguiLookKind | PuggnasLookKind)[] {
  if (race === 'raffitz') return RAFFITZ_KINDS;
  if (race === 'tengui') return TENGUI_KINDS;
  if (race === 'puggnas') return PUGGNAS_KINDS;
  return [];
}

export function hasRaceVariant(race: Race | null, kind: string): boolean {
  if (race === 'raffitz') return isRaffitzKind(kind);
  if (race === 'tengui') return isTenguiKind(kind);
  if (race === 'puggnas') return isPuggnasKind(kind);
  return false;
}

const IRON: RGB = [150, 128, 112];
const IRON_SHADE: RGB = [104, 86, 78];
const RUST: RGB[] = [[196, 150, 110], [142, 98, 72], [96, 66, 56]];
const LEATHER: RGB[] = [[168, 120, 76], [128, 86, 54], [90, 58, 40]];
// Weapon and hat colours of the yellow and red sheets, light to dark.
const YELLOW_GEAR: RGB[] = [[255, 250, 186], [213, 204, 69], [172, 146, 86]];
const RED_GEAR: RGB[] = [[232, 206, 145], [207, 156, 113], [148, 116, 103]];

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
  // Warriors: the helmet's cream face becomes the Raffitz head, as for the Emboscador, and the iron
  // goes on top as a dented cap that keeps the unit readable as a fighter.
  const wide = face.right - face.left;
  const head: Box = { left: face.left + Math.round(wide * 0.15), top: face.top + Math.round((face.bottom - face.top) * 0.45), right: face.right, bottom: face.bottom, area: face.area };
  for (const set of [YELLOW_GEAR, RED_GEAR]) recolor(frame, set.map((from, i): [RGB, RGB] => [from, RUST[i]]));
  paintAmbusher(frame, head, cloth);
  const { left: x, top: y } = head;
  shape(frame, [[x - 14, y - 7], [x - 10, y - 21], [x + 4, y - 27], [x + 22, y - 24], [x + 29, y - 12], [x + 26, y - 7], [x + 12, y - 12], [x - 4, y - 10]], IRON);
  shape(frame, [[x - 8, y - 17], [x + 2, y - 22], [x + 18, y - 20], [x + 8, y - 17]], IRON_SHADE, { outline: 0 });
  shape(frame, rect(x + 6, y - 31, 3, 7), cloth, { outline: 1 });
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

export function paintRaceFrame(race: Race, kind: string, frame: PixelFrame, state = 'idle'): boolean {
  if (race === 'raffitz' && isRaffitzKind(kind)) return paintRaffitz(kind, frame);
  if (race === 'tengui' && isTenguiKind(kind)) return paintTengui(kind, frame);
  if (race === 'puggnas' && isPuggnasKind(kind)) return paintPuggnas(kind, frame, state);
  return false;
}

export function paintedRaceSheet(
  race: Race,
  kind: RaceLookKind | TenguiLookKind | PuggnasLookKind,
  source: CanvasImageSource & { width: number; height: number },
  frameSize: number,
  state = 'idle',
): HTMLCanvasElement | null {
  if (race === 'raffitz' && isRaffitzKind(kind)) return paintedRaffitzSheet(kind, source, frameSize);
  if (race === 'tengui' && isTenguiKind(kind)) return paintedTenguiSheet(kind, source, frameSize);
  if (race === 'puggnas' && isPuggnasKind(kind)) return paintedPuggnasSheet(kind, source, frameSize, state);
  return null;
}
