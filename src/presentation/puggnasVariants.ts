/**
 * Aparência da linha completa de unidades Puggnas (Cânone V1 / V3 aprovada), pintada em tempo de
 * carregamento sobre as folhas do Tiny Swords. Nenhum PNG derivado entra no repositório.
 *
 * Traços canônicos:
 * - Pele marrom-bronzeada escura, cabelos loiros dourados e olhos verdes esmeralda ampliados
 *   para leitura nítida no mapa;
 * - Acabamentos em verde Puggnas e dourado, mantendo a cor do time (ouro/carmesim) em túnicas,
 *   escudos e bandeiras;
 * - Cavaleiro montado em corcel de guerra castanho com chanfro de aço, manta na cor do time e
 *   ciclo de galope/carga por quadro;
 * - Escudeiro firme com escudo torre vertical do Olho Verde e Batedor com estandarte do Olho Verde.
 */
import {
  CLOTH, colourRegions, disc, INK, SKIN, SKIN_SHADE, shape,
  type PixelFrame, type Point, type RGB,
} from './unitVariants';

export type PuggnasLookKind =
  | 'soldier'
  | 'shieldbearer'
  | 'archer'
  | 'lancer'
  | 'knight'
  | 'scout'
  | 'worker';

export const PUGGNAS_KINDS: readonly PuggnasLookKind[] = [
  'soldier', 'shieldbearer', 'archer', 'lancer', 'knight', 'scout', 'worker',
];

export const isPuggnasKind = (kind: string): kind is PuggnasLookKind =>
  (PUGGNAS_KINDS as readonly string[]).includes(kind);

// Paleta canônica Puggnas (Cânone V1 + V3 aprovada)
const TAN_LIGHT: RGB = [182, 126, 86];
const TAN: RGB = [156, 102, 66];
const TAN_SHADE: RGB = [118, 72, 46];

const BLOND_LIGHT: RGB = [255, 232, 146];
const BLOND: RGB = [232, 190, 82];
const BLOND_SHADE: RGB = [176, 128, 52];

const EMERALD: RGB = [47, 98, 52];
const EMERALD_DARK: RGB = [32, 68, 38];
const GOLD_TRIM: RGB = [246, 206, 94];

const EYE_IRIS: RGB = [62, 190, 90];
const EYE_SCLERA: RGB = [246, 240, 224];

const HORSE_LIGHT: RGB = [138, 92, 68];
const HORSE: RGB = [110, 71, 54];
const HORSE_SHADE: RGB = [75, 47, 36];
const HORSE_MANE: RGB = [48, 32, 34];

const STEEL: readonly RGB[] = [[232, 240, 252], [166, 180, 198], [108, 120, 138]];
const WOOD_SHAFT: readonly RGB[] = [[164, 120, 82], [124, 86, 58], [86, 58, 42]];

const YELLOW_GEAR: readonly RGB[] = [[255, 250, 186], [213, 204, 69], [172, 146, 86]];
const RED_GEAR: readonly RGB[] = [[232, 206, 145], [207, 156, 113], [148, 116, 103]];
const CLOTH_LIGHT: readonly RGB[] = [[242, 198, 98], [246, 130, 124]];
const CLOTH_DARK: readonly RGB[] = [[136, 96, 73], [146, 65, 89]];
const HOOD_NEUTRALS: readonly RGB[] = [[151, 123, 107], [94, 84, 85], [173, 160, 129], [71, 65, 68]];
const BLADE_TONES: readonly RGB[] = [[218, 243, 238], [160, 179, 182], [105, 119, 127], [255, 255, 255]];

const rgbKey = ([r, g, b]: RGB): number => (r << 16) | (g << 8) | b;
const pxOffset = (frame: PixelFrame, x: number, y: number): number => (y * frame.stride + frame.left + x) * 4;

function pixelAt(frame: PixelFrame, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= frame.size || y >= frame.size) return [0, 0, 0, 0];
  const at = pxOffset(frame, x, y);
  return [frame.data[at], frame.data[at + 1], frame.data[at + 2], frame.data[at + 3]];
}

function setPixel(frame: PixelFrame, x: number, y: number, [r, g, b]: RGB, a = 255): void {
  if (x < 0 || y < 0 || x >= frame.size || y >= frame.size) return;
  const at = pxOffset(frame, x, y);
  frame.data[at] = r;
  frame.data[at + 1] = g;
  frame.data[at + 2] = b;
  frame.data[at + 3] = a;
}

function clearPixel(frame: PixelFrame, x: number, y: number): void {
  if (x < 0 || y < 0 || x >= frame.size || y >= frame.size) return;
  const at = pxOffset(frame, x, y);
  frame.data[at] = 0;
  frame.data[at + 1] = 0;
  frame.data[at + 2] = 0;
  frame.data[at + 3] = 0;
}

function insidePoly(points: readonly Point[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

function recolorBox(
  frame: PixelFrame,
  swaps: readonly [RGB, RGB][],
  x0 = 0,
  y0 = 0,
  x1 = frame.size,
  y1 = frame.size,
): void {
  const table = new Map(swaps.map(([from, to]) => [rgbKey(from), to]));
  const minX = Math.max(0, Math.floor(x0));
  const minY = Math.max(0, Math.floor(y0));
  const maxX = Math.min(frame.size, Math.ceil(x1));
  const maxY = Math.min(frame.size, Math.ceil(y1));
  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a !== 255) continue;
      const to = table.get(rgbKey([r, g, b]));
      if (to) setPixel(frame, x, y, to);
    }
  }
}

function cleanOrphanInk(frame: PixelFrame, x0: number, y0: number, x1: number, y1: number): void {
  const inkKey = rgbKey(INK);
  const minX = Math.max(0, Math.floor(x0));
  const minY = Math.max(0, Math.floor(y0));
  const maxX = Math.min(frame.size, Math.ceil(x1));
  const maxY = Math.min(frame.size, Math.ceil(y1));
  for (let pass = 0; pass < 4; pass += 1) {
    const orphans: Point[] = [];
    for (let y = minY; y < maxY; y += 1) {
      for (let x = minX; x < maxX; x += 1) {
        const [r, g, b, a] = pixelAt(frame, x, y);
        if (a !== 255 || rgbKey([r, g, b]) !== inkKey) continue;
        let touchesFill = false;
        for (let dy = -1; dy <= 1 && !touchesFill; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const [nr, ng, nb, na] = pixelAt(frame, x + dx, y + dy);
            if (na === 255 && rgbKey([nr, ng, nb]) !== inkKey) {
              touchesFill = true;
              break;
            }
          }
        }
        if (!touchesFill) orphans.push([x, y]);
      }
    }
    for (const [ox, oy] of orphans) clearPixel(frame, ox, oy);
  }
  const toInk: Point[] = [];
  for (let y = Math.max(1, minY); y < Math.min(frame.size - 1, maxY); y += 1) {
    for (let x = Math.max(1, minX); x < Math.min(frame.size - 1, maxX); x += 1) {
      if (pixelAt(frame, x, y)[3] !== 0) continue;
      let nearFill = false;
      for (let dy = -2; dy <= 2 && !nearFill; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          if (Math.abs(dx) + Math.abs(dy) > 2) continue;
          const [nr, ng, nb, na] = pixelAt(frame, x + dx, y + dy);
          if (na === 255 && rgbKey([nr, ng, nb]) !== inkKey) {
            nearFill = true;
            break;
          }
        }
      }
      if (nearFill) toInk.push([x, y]);
    }
  }
  for (const [ix, iy] of toInk) setPixel(frame, ix, iy, INK);
}

function teamPalette(frame: PixelFrame): { cloth: RGB; clothLight: RGB; clothDark: RGB } {
  const isRed = colourRegions(frame, CLOTH[1]).length > 0 || colourRegions(frame, CLOTH_DARK[1]).length > 0;
  const idx = isRed ? 1 : 0;
  return { cloth: CLOTH[idx], clothLight: CLOTH_LIGHT[idx], clothDark: CLOTH_DARK[idx] };
}

function paintBehindPoly(
  frame: PixelFrame,
  pts: readonly Point[],
  shadePts: readonly Point[] | null,
  fill: RGB,
  shadeFill: RGB,
): void {
  const xs = pts.map(([x]) => Math.floor(x));
  const ys = pts.map(([, y]) => Math.floor(y));
  const minX = Math.max(0, Math.min(...xs) - 3);
  const maxX = Math.min(frame.size, Math.max(...xs) + 4);
  const minY = Math.max(0, Math.min(...ys) - 3);
  const maxY = Math.min(frame.size, Math.max(...ys) + 4);
  const wasEmpty: Point[] = [];
  for (let y = minY; y < maxY; y += 1) {
    for (let x = minX; x < maxX; x += 1) {
      if (pixelAt(frame, x, y)[3] === 0) wasEmpty.push([x, y]);
    }
  }
  shape(frame, pts, fill, { outline: 2, behind: true });
  if (!shadePts) return;
  const fillKey = rgbKey(fill);
  for (const [sx, sy] of wasEmpty) {
    const [r, g, b, a] = pixelAt(frame, sx, sy);
    if (a === 255 && rgbKey([r, g, b]) === fillKey && insidePoly(shadePts, sx + 0.5, sy + 0.5)) {
      setPixel(frame, sx, sy, shadeFill);
    }
  }
}

/** Paints the Puggnas Watching Eye (cream sclera, emerald iris, dark hourglass pupil). */
function paintWatchingEye(frame: PixelFrame, cx: number, cy: number, rx: number, ry: number): void {
  shape(frame, [
    [cx - rx, cy], [cx - rx * 0.45, cy - ry * 0.85], [cx, cy - ry],
    [cx + rx * 0.45, cy - ry * 0.85], [cx + rx, cy], [cx + rx * 0.45, cy + ry * 0.85],
    [cx, cy + ry], [cx - rx * 0.45, cy + ry * 0.85],
  ], EYE_SCLERA, { outline: 1 });
  shape(frame, disc(cx, cy, Math.max(1.8, ry * 0.55)), EYE_IRIS, { outline: 0 });
  const px = Math.round(cx);
  const py = Math.round(cy);
  for (let dy = -2; dy <= 2; dy += 1) setPixel(frame, px, py + dy, INK);
  setPixel(frame, px - 1, py - 2, INK);
  setPixel(frame, px + 1, py - 2, INK);
  setPixel(frame, px - 1, py + 2, INK);
  setPixel(frame, px + 1, py + 2, INK);
}

type HairStyle = 'swept' | 'slick' | 'medium' | 'helm' | 'commander' | 'spiky' | 'worker';

interface PuggnasHeadOptions {
  scale?: number;
  hairStyle?: HairStyle;
  capeMode?: 'none' | 'shoulder' | 'emerald_cape' | 'scout_scarf';
  collar?: boolean;
}

function paintPuggnasHead(
  frame: PixelFrame,
  cx: number,
  rawCy: number,
  {
    scale = 1,
    hairStyle = 'swept',
    capeMode = 'shoulder',
    collar = true,
  }: PuggnasHeadOptions = {},
): void {
  const s = scale * 1.24;
  const cy = rawCy - 4;

  if (capeMode === 'emerald_cape') {
    paintBehindPoly(
      frame,
      [[cx - 7 * s, cy + 8 * s], [cx - 24 * s, cy + 14 * s], [cx - 30 * s, cy + 27 * s], [cx - 18 * s, cy + 30 * s], [cx - 7 * s, cy + 22 * s]],
      [[cx - 24 * s, cy + 23 * s], [cx - 30 * s, cy + 27 * s], [cx - 18 * s, cy + 30 * s], [cx - 11 * s, cy + 25 * s]],
      EMERALD,
      GOLD_TRIM,
    );
  } else if (capeMode === 'scout_scarf') {
    shape(frame, [
      [cx + 6 * s, cy + 10 * s], [cx + 24 * s, cy + 7 * s], [cx + 21 * s, cy + 13 * s],
      [cx + 26 * s, cy + 16 * s], [cx + 16 * s, cy + 18 * s], [cx + 6 * s, cy + 14 * s],
    ], EMERALD, { outline: 2 });
    shape(frame, [
      [cx + 8 * s, cy + 13 * s], [cx + 24 * s, cy + 15 * s], [cx + 16 * s, cy + 18 * s], [cx + 7 * s, cy + 14 * s],
    ], EMERALD_DARK, { outline: 0 });
  }

  // Long back hair locks for archer / commander
  if (hairStyle === 'medium' || hairStyle === 'commander') {
    shape(frame, [
      [cx - 14 * s, cy - 3 * s], [cx - 18 * s, cy + 10 * s], [cx - 10 * s, cy + 13 * s],
      [cx + 11 * s, cy + 11 * s], [cx + 14 * s, cy - 2 * s],
    ], BLOND_SHADE, { outline: 2, behind: true });
  }

  // Expressive enlarged human head in rich dark tanned bronze-brown skin
  shape(frame, [
    [cx - 12 * s, cy - 7 * s], [cx + 11 * s, cy - 7 * s],
    [cx + 14 * s, cy + 2 * s], [cx + 11 * s, cy + 10 * s],
    [cx - 8 * s, cy + 10 * s], [cx - 13 * s, cy + 3 * s],
  ], TAN, { outline: 2 });
  shape(frame, [
    [cx - 1 * s, cy - 3 * s], [cx + 11.5 * s, cy - 3 * s],
    [cx + 12.5 * s, cy + 6 * s], [cx + 1 * s, cy + 7.5 * s],
  ], TAN_LIGHT, { outline: 0 });
  shape(frame, [
    [cx - 11.5 * s, cy + 4 * s], [cx - 2 * s, cy + 7 * s],
    [cx + 10.5 * s, cy + 7.5 * s], [cx + 9 * s, cy + 9.8 * s], [cx - 8 * s, cy + 9.5 * s],
  ], TAN_SHADE, { outline: 0 });

  // Ear
  shape(frame, disc(cx - 12.5 * s, cy + 2.5 * s, 2.4 * s, 3 * s), TAN_SHADE, { outline: 1 });

  // Prominent emerald-green eyes with crisp sclera + dark pupil (high 1x map visibility)
  for (const [ex, ey] of [[Math.round(cx - 2.5 * s), Math.round(cy + 1.5 * s)], [Math.round(cx + 6.5 * s), Math.round(cy + 1.2 * s)]] as const) {
    for (let dy = 0; dy < 4; dy += 1) {
      for (let dx = -1; dx < 3; dx += 1) setPixel(frame, ex + dx, ey + dy, EYE_SCLERA);
      for (let dx = 0; dx < 3; dx += 1) setPixel(frame, ex + dx, ey + dy, EYE_IRIS);
    }
    setPixel(frame, ex + 1, ey + 1, INK);
    setPixel(frame, ex + 1, ey + 2, INK);
    setPixel(frame, ex, ey, EYE_SCLERA);
  }

  // Subtle eyebrows & mouth
  shape(frame, [[cx - 5 * s, cy - 0.8 * s], [cx + 0.5 * s, cy - 0.5 * s], [cx + 0.5 * s, cy + 0.5 * s], [cx - 5 * s, cy + 0.3 * s]], BLOND_SHADE, { outline: 0 });
  shape(frame, [[cx + 4.5 * s, cy - 0.8 * s], [cx + 10 * s, cy - 0.5 * s], [cx + 10 * s, cy + 0.5 * s], [cx + 4.5 * s, cy + 0.3 * s]], BLOND_SHADE, { outline: 0 });
  setPixel(frame, Math.round(cx + 5 * s), Math.round(cy + 7.5 * s), INK);
  setPixel(frame, Math.round(cx + 6 * s), Math.round(cy + 7.5 * s), INK);

  // Golden-blond hair sculpts per class
  if (hairStyle === 'helm') {
    // Open steel helm with gold trim leaving blond bangs & green eyes visible
    shape(frame, [
      [cx - 14 * s, cy - 2 * s], [cx - 11 * s, cy - 12.5 * s], [cx, cy - 14 * s],
      [cx + 11 * s, cy - 12 * s], [cx + 14 * s, cy - 2 * s], [cx + 12 * s, cy - 4 * s],
      [cx - 12 * s, cy - 4 * s],
    ], STEEL[1], { outline: 2 });
    shape(frame, [[cx - 8 * s, cy - 11.5 * s], [cx + 6 * s, cy - 11.5 * s], [cx + 9 * s, cy - 7 * s], [cx - 8 * s, cy - 7 * s]], STEEL[0], { outline: 0 });
    shape(frame, [[cx - 13 * s, cy - 5 * s], [cx + 13 * s, cy - 5 * s], [cx + 13.5 * s, cy - 2 * s], [cx - 13.5 * s, cy - 2 * s]], GOLD_TRIM, { outline: 1 });
    // Cheek guards + blond bangs peeking out
    shape(frame, [[cx - 14 * s, cy - 2 * s], [cx - 9 * s, cy - 2 * s], [cx - 9 * s, cy + 7 * s], [cx - 13 * s, cy + 7 * s]], STEEL[2], { outline: 1 });
    shape(frame, [[cx - 8 * s, cy - 2 * s], [cx + 10 * s, cy - 2 * s], [cx + 8 * s, cy + 0.5 * s], [cx - 6 * s, cy + 0.5 * s]], BLOND, { outline: 0 });
  } else {
    const spikeTop = hairStyle === 'spiky' || hairStyle === 'swept' ? -15.5 : hairStyle === 'slick' ? -13.5 : -13;
    shape(frame, [
      [cx - 14 * s, cy - 1 * s], [cx - 13 * s, cy - 9 * s], [cx - 7 * s, cy + (spikeTop + 2) * s],
      [cx - 1 * s, cy + spikeTop * s], [cx + 5 * s, cy + (spikeTop + 1.5) * s], [cx + 12 * s, cy - 9 * s],
      [cx + 14.5 * s, cy - 2 * s], [cx + 8 * s, cy - 1.5 * s], [cx + 3 * s, cy - 3.5 * s],
      [cx - 3 * s, cy - 1.5 * s], [cx - 9 * s, cy - 3.5 * s],
    ], BLOND, { outline: 2 });
    shape(frame, disc(cx - 1 * s, cy - 8.5 * s, 7.5 * s, 2.8 * s), BLOND_LIGHT, { outline: 0 });
    shape(frame, [[cx - 12 * s, cy - 4 * s], [cx - 7 * s, cy - 2.5 * s], [cx + 9 * s, cy - 2 * s], [cx + 12 * s, cy - 4 * s]], BLOND_SHADE, { outline: 0 });

    if (hairStyle === 'swept') {
      // Gold warrior headband
      shape(frame, [[cx - 12.5 * s, cy - 6.5 * s], [cx + 12.5 * s, cy - 6.5 * s], [cx + 12.5 * s, cy - 4 * s], [cx - 12.5 * s, cy - 4 * s]], GOLD_TRIM, { outline: 1 });
    } else if (hairStyle === 'commander') {
      // Gold commander diadem with bright emerald gem
      shape(frame, [[cx - 13 * s, cy - 6.5 * s], [cx + 13 * s, cy - 6.5 * s], [cx + 13 * s, cy - 3.8 * s], [cx - 13 * s, cy - 3.8 * s]], GOLD_TRIM, { outline: 1 });
      shape(frame, [[cx + 1 * s, cy - 8.5 * s], [cx + 4.5 * s, cy - 11.5 * s], [cx + 8 * s, cy - 8.5 * s], [cx + 4.5 * s, cy - 4.5 * s]], EYE_IRIS, { outline: 1 });
    }
  }

  // Emerald Puggnas shoulder wrap / collar
  if (collar) {
    shape(frame, [
      [cx - 12 * s, cy + 9.5 * s], [cx - 1 * s, cy + 12 * s], [cx + 11 * s, cy + 9.5 * s],
      [cx + 12.5 * s, cy + 13.5 * s], [cx - 1 * s, cy + 15.5 * s], [cx - 13 * s, cy + 13.5 * s],
    ], EMERALD, { outline: 1 });
    shape(frame, [
      [cx - 11 * s, cy + 12.5 * s], [cx - 1 * s, cy + 14.5 * s], [cx + 11 * s, cy + 12.5 * s],
      [cx + 11 * s, cy + 14 * s], [cx - 1 * s, cy + 16 * s], [cx - 11 * s, cy + 14 * s],
    ], GOLD_TRIM, { outline: 0 });
  }
}

function recolorSkinToTan(frame: PixelFrame): void {
  recolorBox(frame, [[SKIN, TAN], [SKIN_SHADE, TAN_SHADE]]);
}

function paintSoldier(frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const helm = regions.reduce((best, r) => (r.top < best.top ? r : best));
  const { cloth } = teamPalette(frame);

  for (const gear of [YELLOW_GEAR, RED_GEAR]) {
    recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, STEEL[i]]), helm.left + 10, 0);
  }

  // Protect shield strictly on the left/lower-left of helmet
  const inkKey = rgbKey(INK);
  const ptKey = (x: number, y: number) => y * frame.size + x;
  const shieldSet = new Set<number>();
  const queue: Point[] = [];
  for (let y = helm.top + 16; y < frame.size; y += 1) {
    for (let x = 0; x < Math.min(frame.size, helm.left + 4); x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      const isWhite = a === 255 && r === 255 && g === 255 && b === 255;
      const isLeftShield = a === 255 && x < helm.left - 2 && y >= helm.top + 19 && rgbKey([r, g, b]) !== inkKey;
      if ((isWhite || isLeftShield) && !shieldSet.has(ptKey(x, y))) {
        shieldSet.add(ptKey(x, y));
        queue.push([x, y]);
      }
    }
  }
  while (queue.length > 0) {
    const [x, y] = queue.pop()!;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= frame.size || ny >= frame.size) continue;
      if (nx > helm.left + 3 || ny < helm.top + 16 || shieldSet.has(ptKey(nx, ny))) continue;
      const [r, g, b, a] = pixelAt(frame, nx, ny);
      if (a === 255 && rgbKey([r, g, b]) !== inkKey) {
        shieldSet.add(ptKey(nx, ny));
        queue.push([nx, ny]);
      }
    }
  }
  const shieldProtected = new Set<number>(shieldSet);
  for (const idx of shieldSet) {
    const sx = idx % frame.size;
    const sy = Math.floor(idx / frame.size);
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) <= 2) shieldProtected.add(ptKey(sx + dx, sy + dy));
      }
    }
  }

  const keepKeys = new Set([...STEEL, ...YELLOW_GEAR, ...RED_GEAR].map(rgbKey));
  for (let y = 0; y <= helm.bottom; y += 1) {
    for (let x = Math.max(0, helm.left - 30); x < Math.min(frame.size, helm.right + 6); x += 1) {
      if (shieldProtected.has(ptKey(x, y))) continue;
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a === 255 && !keepKeys.has(rgbKey([r, g, b]))) clearPixel(frame, x, y);
    }
  }
  cleanOrphanInk(frame, helm.left - 30, 30, helm.right + 7, helm.bottom + 1);

  const skinKeys = new Set([rgbKey(SKIN), rgbKey(SKIN_SHADE), rgbKey([255, 255, 255])]);
  for (const idx of shieldSet) {
    const sx = idx % frame.size;
    const sy = Math.floor(idx / frame.size);
    const [r, g, b] = pixelAt(frame, sx, sy);
    if (!skinKeys.has(rgbKey([r, g, b]))) continue;
    const nearEdge = !shieldSet.has(ptKey(sx - 2, sy))
      || !shieldSet.has(ptKey(sx + 2, sy))
      || !shieldSet.has(ptKey(sx, sy - 2))
      || !shieldSet.has(ptKey(sx, sy + 2));
    setPixel(frame, sx, sy, nearEdge ? GOLD_TRIM : cloth);
  }

  recolorSkinToTan(frame);
  const cx = Math.round((helm.left + helm.right) / 2);
  const cy = helm.bottom - 13;
  paintPuggnasHead(frame, cx, cy, { hairStyle: 'swept', capeMode: 'shoulder' });
  return true;
}

/**
 * Mounted Puggnas Knight on an armored warhorse with team-colored caparison, emerald trim,
 * gold commander diadem, emerald cape, steel greatsword, and Watching Eye shield.
 */
function paintMountedKnight(frame: PixelFrame, frameIndex: number): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const helm = regions.reduce((best, r) => (r.top < best.top ? r : best));
  const { cloth, clothDark } = teamPalette(frame);

  // Detect wide sword slash (attack frame) vs idle/run
  const slashCols = colourRegions(frame, YELLOW_GEAR[0]).concat(colourRegions(frame, RED_GEAR[0]));
  const isAttack = slashCols.some((r) => r.right - r.left >= 28 || r.bottom >= helm.bottom + 18);

  // Recolor sword/slash on the right before clearing knight's foot body
  for (const gear of [YELLOW_GEAR, RED_GEAR]) {
    recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, STEEL[i]]), helm.left + 8, 0);
  }

  // Save gleaming sword & slash arc on right (x >= helm.right + 2 or STEEL tones)
  const steelKeys = new Set(STEEL.map(rgbKey));
  const inkKey = rgbKey(INK);
  const savedWeapon: Array<{ x: number; y: number; col: RGB }> = [];
  for (let y = 0; y < frame.size; y += 1) {
    for (let x = helm.left + 10; x < frame.size; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a !== 255) continue;
      if (steelKeys.has(rgbKey([r, g, b]))) {
        savedWeapon.push({ x, y, col: [r, g, b] });
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            if (Math.abs(dx) + Math.abs(dy) > 2) continue;
            const [nr, ng, nb, na] = pixelAt(frame, x + dx, y + dy);
            if (na === 255 && rgbKey([nr, ng, nb]) === inkKey) savedWeapon.push({ x: x + dx, y: y + dy, col: INK });
          }
        }
      }
    }
  }

  // Clear foot-warrior body above ground shadow so we seat the rider cleanly onto the warhorse
  const footY = helm.bottom + 24;
  for (let y = 0; y < Math.min(frame.size, footY + 6); y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      if (pixelAt(frame, x, y)[3] === 255) clearPixel(frame, x, y);
    }
  }

  const cx = Math.round((helm.left + helm.right) / 2) - 2;
  const stride = Math.sin((frameIndex * Math.PI) / 3);
  const bob = Math.round(Math.abs(stride) * 2);
  const rearShift = isAttack ? 0 : Math.round(stride * 5);
  const frontLift = isAttack ? -7 : Math.round(Math.max(0, -stride) * -5);
  const frontShift = isAttack ? 6 : Math.round(-stride * 5);
  const horseY = footY - 12 - bob;

  // 1. Flowing horse tail & hind legs
  shape(frame, [
    [cx - 21, horseY - 2], [cx - 32, horseY - 4 - bob], [cx - 36, horseY + 5],
    [cx - 29, horseY + 7], [cx - 22, horseY + 2],
  ], HORSE_MANE, { outline: 2 });
  shape(frame, [
    [cx - 18, horseY + 5], [cx - 12, horseY + 5],
    [cx - 13 + rearShift, horseY + 19], [cx - 19 + rearShift, horseY + 19],
  ], HORSE_SHADE, { outline: 2 });
  shape(frame, [
    [cx - 11, horseY + 5], [cx - 5, horseY + 5],
    [cx - 6 - rearShift * 0.5, horseY + 20], [cx - 12 - rearShift * 0.5, horseY + 20],
  ], HORSE, { outline: 2 });

  // 2. Front legs (animated gallop or rearing charge on attack!)
  shape(frame, [
    [cx + 12, horseY + 4], [cx + 18, horseY + 4],
    [cx + 21 + frontShift, horseY + 18 + frontLift], [cx + 15 + frontShift, horseY + 18 + frontLift],
  ], HORSE, { outline: 2 });
  shape(frame, [
    [cx + 6, horseY + 6], [cx + 12, horseY + 6],
    [cx + 12 - frontShift * 0.5, horseY + 20], [cx + 6 - frontShift * 0.5, horseY + 20],
  ], HORSE_SHADE, { outline: 2 });

  // 3. Warhorse barrel & chest
  shape(frame, [
    [cx - 22, horseY - 2], [cx - 14, horseY - 7], [cx + 16, horseY - 7],
    [cx + 23, horseY], [cx + 20, horseY + 8], [cx - 18, horseY + 8], [cx - 23, horseY + 3],
  ], HORSE, { outline: 2 });
  shape(frame, disc(cx + 2, horseY - 2, 16, 4.5), HORSE_LIGHT, { outline: 0 });

  // 4. Team-colored caparison / saddle cloth with emerald & gold Puggnas border
  shape(frame, [
    [cx - 17, horseY - 6], [cx + 15, horseY - 6], [cx + 17, horseY + 5],
    [cx + 6, horseY + 7], [cx - 4, horseY + 4], [cx - 18, horseY + 6],
  ], cloth, { outline: 2 });
  shape(frame, [
    [cx - 17, horseY + 2], [cx - 4, horseY + 1], [cx + 6, horseY + 4],
    [cx + 16, horseY + 2], [cx + 16, horseY + 5], [cx + 6, horseY + 7],
    [cx - 4, horseY + 4], [cx - 17, horseY + 5],
  ], EMERALD, { outline: 0 });

  // 5. Warhorse neck, flowing mane & armored steel chanfron head
  const headLift = isAttack ? -4 : 0;
  shape(frame, [
    [cx + 10, horseY - 4], [cx + 17, horseY - 17 + headLift], [cx + 24, horseY - 16 + headLift],
    [cx + 22, horseY + 1],
  ], HORSE, { outline: 2 });
  shape(frame, [
    [cx + 11, horseY - 6], [cx + 15, horseY - 18 + headLift], [cx + 19, horseY - 16 + headLift], [cx + 15, horseY - 5],
  ], HORSE_MANE, { outline: 1 });
  // Horse head & steel chanfron
  shape(frame, [
    [cx + 17, horseY - 17 + headLift], [cx + 24, horseY - 20 + headLift], [cx + 32, horseY - 11 + headLift],
    [cx + 29, horseY - 6 + headLift], [cx + 19, horseY - 9 + headLift],
  ], HORSE, { outline: 2 });
  shape(frame, [
    [cx + 21, horseY - 17 + headLift], [cx + 26, horseY - 19 + headLift], [cx + 31, horseY - 12 + headLift],
    [cx + 26, horseY - 10 + headLift],
  ], STEEL[0], { outline: 1 });
  setPixel(frame, cx + 25, horseY - 13 + headLift, INK);
  // Bridle strap
  shape(frame, [[cx + 10, horseY - 8], [cx + 25, horseY - 10 + headLift], [cx + 25, horseY - 8 + headLift], [cx + 10, horseY - 6]], GOLD_TRIM, { outline: 0 });

  // 6. Rider torso & stirrup leg in the saddle
  const ry = horseY - 21;
  shape(frame, [[cx - 9, ry + 5], [cx + 10, ry + 5], [cx + 11, ry + 16], [cx - 10, ry + 16]], cloth, { outline: 2 });
  shape(frame, [[cx - 6, ry + 6], [cx + 8, ry + 6], [cx + 9, ry + 11], [cx - 6, ry + 11]], GOLD_TRIM, { outline: 0 });
  // Rider booted leg in stirrup
  shape(frame, [[cx - 3, ry + 15], [cx + 3, ry + 15], [cx + 4, horseY + 5], [cx - 2, horseY + 5]], clothDark, { outline: 2 });
  shape(frame, [[cx - 2, horseY + 2], [cx + 5, horseY + 2], [cx + 5, horseY + 6], [cx - 2, horseY + 6]], GOLD_TRIM, { outline: 1 });

  // Restore gleaming sword & slash arc cleanly beside the mounted rider!
  for (const { x, y, col } of savedWeapon) {
    const sy = Math.max(0, y - 14 - bob);
    setPixel(frame, x + 3, sy, col);
  }
  if (!isAttack && savedWeapon.length === 0) {
    // Fallback crisp steel greatsword raised on right
    shape(frame, [[cx + 14, ry + 9], [cx + 27, ry - 9], [cx + 31, ry - 7], [cx + 18, ry + 11]], STEEL[0], { outline: 2 });
    shape(frame, [[cx + 12, ry + 8], [cx + 20, ry + 11], [cx + 19, ry + 13], [cx + 11, ry + 10]], GOLD_TRIM, { outline: 1 });
  }

  // 7. Rider Head (commander diadem + emerald cape) & Watching Eye Shield on left arm
  paintPuggnasHead(frame, cx + 1, ry - 1, { scale: 0.96, hairStyle: 'commander', capeMode: 'emerald_cape' });
  const sx = cx - 10;
  const sy = ry + 10;
  shape(frame, [
    [sx - 8, sy - 9], [sx, sy - 11], [sx + 8, sy - 9], [sx + 8, sy + 2],
    [sx + 4, sy + 9], [sx, sy + 12], [sx - 4, sy + 9], [sx - 8, sy + 2],
  ], GOLD_TRIM, { outline: 2 });
  shape(frame, [
    [sx - 5, sy - 6], [sx, sy - 8], [sx + 5, sy - 6], [sx + 5, sy + 1],
    [sx, sy + 8], [sx - 5, sy + 1],
  ], cloth, { outline: 1 });
  paintWatchingEye(frame, sx, sy, 3.8, 2.8);
  return true;
}

function paintShieldbearer(frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const helm = regions.reduce((best, r) => (r.top < best.top ? r : best));
  const { cloth, clothLight, clothDark } = teamPalette(frame);

  const footY = helm.bottom + 16;
  const oldShieldKeys = new Set([rgbKey(SKIN), rgbKey(SKIN_SHADE), rgbKey(cloth), rgbKey([255, 255, 255])]);
  for (let y = 0; y < frame.size; y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a !== 255) continue;
      if (y < footY || (x < helm.left + 6 && oldShieldKeys.has(rgbKey([r, g, b])))) clearPixel(frame, x, y);
    }
  }
  cleanOrphanInk(frame, 30, 30, Math.min(frame.size, 160), Math.min(frame.size, footY + 14));

  let legSum = 0;
  let legCount = 0;
  for (let y = Math.max(0, footY); y < Math.min(frame.size, footY + 15); y += 1) {
    for (let x = 40; x < Math.min(frame.size, 150); x += 1) {
      if (pixelAt(frame, x, y)[3] === 255) {
        legSum += x;
        legCount += 1;
      }
    }
  }
  const cx = legCount > 0 ? Math.round(legSum / legCount) : Math.round((helm.left + helm.right) / 2);
  const cy = helm.bottom - 14;

  // Emerald cape + upright disciplined Puggnas torso
  paintBehindPoly(
    frame,
    [[cx - 10, cy + 12], [cx - 26, cy + 20], [cx - 28, cy + 31], [cx - 14, cy + 28]],
    [[cx - 24, cy + 25], [cx - 28, cy + 31], [cx - 14, cy + 28], [cx - 12, cy + 25]],
    EMERALD,
    GOLD_TRIM,
  );
  shape(frame, [[cx - 14, cy + 12], [cx + 13, cy + 12], [cx + 15, cy + 29], [cx - 15, cy + 29]], clothDark, { outline: 2 });
  shape(frame, [[cx - 13, cy + 13], [cx + 12, cy + 13], [cx + 13, cy + 21], [cx - 13, cy + 21]], cloth, { outline: 0 });
  shape(frame, [[cx - 3, cy + 13], [cx + 3, cy + 13], [cx + 3, cy + 27], [cx - 3, cy + 27]], GOLD_TRIM, { outline: 0 });
  shape(frame, disc(cx - 15, cy + 21, 3.6, 4.2), TAN_SHADE, { outline: 2 });

  paintPuggnasHead(frame, cx - 1, cy, { scale: 1.03, hairStyle: 'slick', capeMode: 'none' });

  // Vertical tower shield with emerald-gold rim & Watching Eye
  const sx = cx + 14;
  const sy = cy + 17;
  shape(frame, [
    [sx - 11, sy - 15], [sx, sy - 17], [sx + 11, sy - 14], [sx + 11, sy + 5],
    [sx + 7, sy + 14], [sx, sy + 19], [sx - 7, sy + 14], [sx - 11, sy + 5],
  ], EMERALD, { outline: 2 });
  shape(frame, [
    [sx - 10, sy - 14], [sx, sy - 16], [sx + 9, sy - 13],
    [sx, sy - 13], [sx - 8, sy - 1], [sx - 10, sy + 3],
  ], GOLD_TRIM, { outline: 0 });
  shape(frame, [
    [sx - 7, sy - 11], [sx, sy - 13], [sx + 7, sy - 10], [sx + 7, sy + 4],
    [sx + 4, sy + 11], [sx, sy + 14], [sx - 4, sy + 11], [sx - 7, sy + 4],
  ], cloth, { outline: 1 });
  shape(frame, [[sx, sy - 12], [sx + 6, sy - 10], [sx + 6, sy + 4], [sx, sy + 13]], clothDark, { outline: 0 });
  shape(frame, [[sx - 6, sy - 10], [sx, sy - 12], [sx, sy + 12], [sx - 6, sy + 4]], clothLight, { outline: 0 });
  paintWatchingEye(frame, sx, sy, 5, 3.6);
  return true;
}

function paintArcher(frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const face = regions.reduce((best, r) => (r.area > best.area ? r : best));
  const { cloth } = teamPalette(frame);

  const bladeKeys = new Set(BLADE_TONES.map(rgbKey));
  const savedArrow: Array<{ x: number; y: number; col: RGB }> = [];
  for (let y = 55; y < Math.min(frame.size, 136); y += 1) {
    for (let x = face.left + 4; x < frame.size; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a === 255 && bladeKeys.has(rgbKey([r, g, b]))) savedArrow.push({ x, y, col: [r, g, b] });
    }
  }

  for (const gear of [YELLOW_GEAR, RED_GEAR]) {
    recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), face.right + 2, 65, 148, 140);
  }

  for (let y = 0; y <= face.bottom; y += 1) {
    const leftBound = y < face.top - 10 ? Math.max(0, face.left - 30) : Math.max(0, face.left - 16);
    for (let x = leftBound; x < Math.min(frame.size, face.right + 5); x += 1) {
      if (x <= face.left - 10 && y >= face.top - 9) continue;
      if (pixelAt(frame, x, y)[3] === 255) clearPixel(frame, x, y);
    }
  }
  cleanOrphanInk(frame, face.left - 30, 30, face.right + 6, face.bottom + 2);
  recolorSkinToTan(frame);

  // Ensure torso/tunic below face clearly shows team color on Red and Blue archers
  const cx = Math.round((face.left + face.right) / 2) - 2;
  const cy = face.top - 3;
  recolorBox(frame, [[CLOTH_DARK[0], cloth], [CLOTH_DARK[1], cloth]], cx - 16, face.bottom + 1, cx + 16, face.bottom + 15);
  paintPuggnasHead(frame, cx, cy, { scale: 0.95, hairStyle: 'medium', capeMode: 'shoulder' });

  for (const { x, y, col } of savedArrow) setPixel(frame, x, y, col);
  return true;
}

function paintLancerOrScout(frame: PixelFrame, role: 'lancer' | 'scout'): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const face = regions.reduce((best, r) => (r.area > best.area ? r : best));
  const { cloth, clothLight, clothDark } = teamPalette(frame);

  const gearKeys = new Set([...YELLOW_GEAR, ...RED_GEAR].map(rgbKey));
  const inkKey = rgbKey(INK);
  const ptKey = (x: number, y: number) => y * frame.size + x;
  const helmSet = new Set<number>();
  const queue: Point[] = [];
  for (let y = Math.max(0, face.top - 24); y < Math.min(frame.size, face.top + 4); y += 1) {
    for (let x = Math.max(0, face.left - 8); x < Math.min(frame.size, face.right + 8); x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a === 255 && gearKeys.has(rgbKey([r, g, b]))) {
        helmSet.add(ptKey(x, y));
        queue.push([x, y]);
      }
    }
  }
  while (queue.length > 0) {
    const [x, y] = queue.pop()!;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < face.left - 13 || ny < 0 || nx >= frame.size || ny > face.bottom + 2) continue;
      if (helmSet.has(ptKey(nx, ny))) continue;
      const [r, g, b, a] = pixelAt(frame, nx, ny);
      if (a === 255 && rgbKey([r, g, b]) !== inkKey) {
        helmSet.add(ptKey(nx, ny));
        queue.push([nx, ny]);
      }
    }
  }
  for (const idx of helmSet) {
    const hx = idx % frame.size;
    const hy = Math.floor(idx / frame.size);
    clearPixel(frame, hx, hy);
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const nx = hx + dx;
        const ny = hy + dy;
        if (nx >= face.left - 13 && rgbKey([pixelAt(frame, nx, ny)[0], pixelAt(frame, nx, ny)[1], pixelAt(frame, nx, ny)[2]]) === inkKey) {
          clearPixel(frame, nx, ny);
        }
      }
    }
  }
  cleanOrphanInk(frame, face.left - 14, face.top - 38, face.right + 16, face.bottom + 3);

  const polePts: Point[] = [];
  for (let y = 0; y < Math.max(0, face.top - 18); y += 1) {
    for (let x = 0; x < Math.min(frame.size, face.left + 4); x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a === 255 && rgbKey([r, g, b]) !== inkKey) polePts.push([x, y]);
    }
  }

  if (role === 'lancer') {
    if (polePts.length > 0) {
      const minY = Math.min(...polePts.map(([, y]) => y));
      const tipPts = polePts.filter(([, y]) => y <= minY + 12);
      const tipX = Math.round(tipPts.reduce((acc, [x]) => acc + x, 0) / tipPts.length);
      for (const gear of [YELLOW_GEAR, RED_GEAR]) {
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, STEEL[i]]), 0, 0, face.left + 6, minY + 18);
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, minY + 18, face.left + 6, frame.size);
      }
      // Halberd axe-crescent blade + gold collar
      shape(frame, [
        [tipX + 2, minY + 12], [tipX + 11, minY + 16], [tipX + 10, minY + 25], [tipX + 2, minY + 23],
      ], STEEL[0], { outline: 2 });
      shape(frame, [[tipX - 5, minY + 17], [tipX - 1, minY + 15], [tipX - 1, minY + 22], [tipX - 5, minY + 20]], STEEL[1], { outline: 1 });
      shape(frame, [[tipX - 3, minY + 24], [tipX + 3, minY + 24], [tipX + 3, minY + 27], [tipX - 3, minY + 27]], GOLD_TRIM, { outline: 1 });
    } else {
      for (const gear of [YELLOW_GEAR, RED_GEAR]) {
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, 0, face.left + 10, face.bottom + 34);
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, STEEL[i]]), 0, face.bottom + 34, face.left + 10, frame.size);
      }
    }
  } else {
    // Batedor (Scout): tall wooden staff with Watching Eye swallowtail battle banner!
    let topX: number;
    let fy: number;
    if (polePts.length > 0) {
      const minY = Math.min(...polePts.map(([, y]) => y));
      const joinBand = polePts.filter(([, y]) => y >= minY + 38 && y <= minY + 48);
      const upperBand = polePts.filter(([, y]) => y <= minY + 14);
      const joinX = Math.round((joinBand.length ? joinBand : polePts).reduce((acc, [x]) => acc + x, 0) / (joinBand.length || polePts.length));
      topX = Math.round((upperBand.length ? upperBand : polePts).reduce((acc, [x]) => acc + x, 0) / (upperBand.length || polePts.length));
      for (let y = Math.max(0, minY - 3); y < minY + 40; y += 1) {
        for (let x = Math.max(0, Math.min(topX, joinX) - 24); x < Math.min(frame.size, Math.max(topX, joinX) + 24); x += 1) {
          clearPixel(frame, x, y);
        }
      }
      cleanOrphanInk(frame, Math.min(topX, joinX) - 26, Math.max(0, minY - 4), Math.max(topX, joinX) + 26, minY + 42);
      for (const gear of [YELLOW_GEAR, RED_GEAR]) {
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, 0, face.left + 8, frame.size);
      }
      fy = minY + 10;
      shape(frame, [[topX - 2.5, fy], [topX + 2.5, fy], [joinX + 2.5, minY + 41], [joinX - 2.5, minY + 41]], WOOD_SHAFT[1], { outline: 2 });
      shape(frame, disc(topX, fy - 1, 4, 3.5), GOLD_TRIM, { outline: 2 });
    } else {
      for (const gear of [YELLOW_GEAR, RED_GEAR]) {
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, 0, face.left + 10, frame.size);
      }
      topX = face.left - 12;
      fy = face.top - 64;
      shape(frame, [[topX - 2.5, fy], [topX + 2.5, fy], [topX + 2.5, face.top + 8], [topX - 2.5, face.top + 8]], WOOD_SHAFT[1], { outline: 2, behind: true });
      shape(frame, disc(topX, fy - 1, 4, 3.5), GOLD_TRIM, { outline: 2 });
    }

    const bx = topX + 3;
    const by = fy + 2;
    shape(frame, [
      [bx, by], [bx + 20, by + 2], [bx + 44, by - 1],
      [bx + 34, by + 11], [bx + 46, by + 21], [bx + 22, by + 24], [bx, by + 21],
    ], cloth, { outline: 2 });
    shape(frame, [[bx + 16, by + 3], [bx + 26, by + 3], [bx + 24, by + 23], [bx + 14, by + 22]], clothDark, { outline: 0 });
    shape(frame, [[bx + 2, by + 2], [bx + 13, by + 3], [bx + 12, by + 18], [bx + 2, by + 18]], clothLight, { outline: 0 });
    paintWatchingEye(frame, bx + 16, by + 11, 7, 4.5);
  }

  recolorSkinToTan(frame);
  const cx = Math.round((face.left + face.right) / 2) - 2;
  const cy = face.top - 3;
  if (role === 'lancer') {
    paintPuggnasHead(frame, cx, cy, { scale: 0.98, hairStyle: 'helm', capeMode: 'shoulder' });
  } else {
    paintPuggnasHead(frame, cx, cy, { scale: 0.96, hairStyle: 'spiky', capeMode: 'scout_scarf' });
  }
  return true;
}

function paintWorker(frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const face = regions.reduce((best, r) => (r.area > best.area ? r : best));
  const { cloth, clothDark } = teamPalette(frame);

  const hoodKeys = new Set(HOOD_NEUTRALS.map(rgbKey));
  const baseBodyKeys = new Set([
    ...HOOD_NEUTRALS, INK, SKIN, SKIN_SHADE, CLOTH[0], CLOTH[1], CLOTH_DARK[0], CLOTH_DARK[1],
  ].map(rgbKey));
  const inkKey = rgbKey(INK);
  const overheadCarry: Array<{ x: number; y: number; col: RGB }> = [];
  let hasActiveTool = false;

  for (let y = 0; y < frame.size; y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a !== 255 || baseBodyKeys.has(rgbKey([r, g, b]))) continue;
      hasActiveTool = true;
      if (y <= face.top + 4) {
        overheadCarry.push({ x, y, col: [r, g, b] });
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            if (Math.abs(dx) + Math.abs(dy) > 2) continue;
            const [nr, ng, nb, na] = pixelAt(frame, x + dx, y + dy);
            if (na === 255 && rgbKey([nr, ng, nb]) === inkKey) overheadCarry.push({ x: x + dx, y: y + dy, col: INK });
          }
        }
      }
    }
  }

  for (let y = 0; y < Math.min(frame.size, face.bottom + 4); y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a === 255 && hoodKeys.has(rgbKey([r, g, b]))) clearPixel(frame, x, y);
    }
  }
  cleanOrphanInk(frame, 55, 40, 145, face.bottom + 4);
  recolorSkinToTan(frame);

  const cx = Math.round((face.left + face.right) / 2) - 2;
  const cy = face.top - 2;

  shape(frame, [[cx - 11, cy + 14], [cx + 10, cy + 14], [cx + 12, cy + 25], [cx - 12, cy + 25]], cloth, { outline: 2 });
  shape(frame, [[cx - 11, cy + 21], [cx + 10, cy + 21], [cx + 11, cy + 25], [cx - 11, cy + 25]], clothDark, { outline: 0 });

  if (!hasActiveTool) {
    shape(frame, [[cx + 12, cy + 25], [cx + 16, cy + 10], [cx + 19, cy + 11], [cx + 15, cy + 26]], WOOD_SHAFT[1], { outline: 2 });
    shape(frame, [
      [cx + 10, cy + 9], [cx + 18, cy + 8], [cx + 25, cy + 13],
      [cx + 23, cy + 16], [cx + 17, cy + 12], [cx + 11, cy + 12],
    ], STEEL[1], { outline: 2 });
    shape(frame, [[cx + 12, cy + 9], [cx + 18, cy + 9], [cx + 22, cy + 12], [cx + 17, cy + 11]], STEEL[0], { outline: 0 });
    shape(frame, disc(cx - 12, cy + 20, 2.8, 2.8), TAN_SHADE, { outline: 2 });
    shape(frame, disc(cx + 13, cy + 19, 2.8, 2.8), TAN, { outline: 2 });
  }

  paintPuggnasHead(frame, cx, cy, { scale: 0.94, hairStyle: 'worker', capeMode: 'none', collar: false });
  for (const { x, y, col } of overheadCarry) setPixel(frame, x, y, col);
  return true;
}

/** Paints one animation frame in place; returns false (untouched) if no head anchor is found. */
export function paintPuggnas(kind: PuggnasLookKind, frame: PixelFrame, frameIndex = 0): boolean {
  switch (kind) {
    case 'soldier':
      return paintSoldier(frame);
    case 'knight':
      return paintMountedKnight(frame, frameIndex);
    case 'shieldbearer':
      return paintShieldbearer(frame);
    case 'archer':
      return paintArcher(frame);
    case 'lancer':
      return paintLancerOrScout(frame, 'lancer');
    case 'scout':
      return paintLancerOrScout(frame, 'scout');
    case 'worker':
      return paintWorker(frame);
  }
}

/** Copy of a sprite sheet with every frame painted in the Puggnas look. */
export function paintedPuggnasSheet(
  kind: PuggnasLookKind,
  source: CanvasImageSource & { width: number; height: number },
  frameSize: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let left = 0, index = 0; left + frameSize <= canvas.width; left += frameSize, index += 1) {
    paintPuggnas(kind, { data: image.data, stride: canvas.width, left, size: frameSize }, index);
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
