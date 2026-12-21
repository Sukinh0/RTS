/**
 * Aparência da linha completa de unidades Tengui (Cânone V1 / V2 aprovada), pintada em tempo de
 * carregamento sobre as folhas do Tiny Swords. Nenhum PNG derivado entra no repositório.
 *
 * Traços canônicos:
 * - Cabeça lupina animalesca: crânio e orelhas pontudas em violeta-noturno, focinho projetado e
 *   suíças em cinza-lavanda claro, nariz lupino preto e olhos focados (sem o amarelo da hipnose,
 *   exclusivo do Hipnotizador);
 * - Cauda de lobo volumosa com ponta clara lunar;
 * - Mantos e vestimentas leves mantendo a cor do time (ouro no Azul, carmesim no Vermelho);
 * - Escudeiro alinhado atrás de escudo torre vertical com aro de aço lunar;
 * - Batedor com mastro e bandeira bipartida da lua crescente no lugar da lança.
 */
import {
  CLOTH, colourRegions, disc, INK, SKIN, SKIN_SHADE, shape,
  type PixelFrame, type Point, type RGB,
} from './unitVariants';

export type TenguiLookKind =
  | 'soldier'
  | 'shieldbearer'
  | 'archer'
  | 'lancer'
  | 'knight'
  | 'scout'
  | 'worker';

export const TENGUI_KINDS: readonly TenguiLookKind[] = [
  'soldier', 'shieldbearer', 'archer', 'lancer', 'knight', 'scout', 'worker',
];

export const isTenguiKind = (kind: string): kind is TenguiLookKind =>
  (TENGUI_KINDS as readonly string[]).includes(kind);

const FUR_LIGHT: RGB = [118, 102, 152];
const FUR: RGB = [82, 68, 112];
const FUR_SHADE: RGB = [52, 42, 76];
const MUZZLE_LIGHT: RGB = [226, 216, 244];
const MUZZLE: RGB = [192, 180, 218];
const MUZZLE_SHADE: RGB = [148, 134, 180];
const TAIL_TIP: RGB = [234, 224, 250];
const INNER_EAR: RGB = [208, 148, 188];

const MOON_STEEL: readonly RGB[] = [[232, 240, 255], [170, 184, 212], [108, 120, 152]];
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

/** Removes leftover outline islands after erasing helmets/hoods and restores a 2px ink border. */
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

function paintWolfTail(frame: PixelFrame, bx: number, by: number, s = 1): void {
  shape(frame, [
    [bx, by + 5 * s],
    [bx - 13 * s, by + 8 * s],
    [bx - 24 * s, by + 1 * s],
    [bx - 30 * s, by - 11 * s],
    [bx - 28 * s, by - 23 * s],
    [bx - 18 * s, by - 16 * s],
    [bx - 12 * s, by - 6 * s],
    [bx - 3 * s, by - 2 * s],
  ], FUR, { outline: 2, behind: true });

  const shadePoly: Point[] = [
    [bx - 1 * s, by + 5 * s], [bx - 13 * s, by + 8 * s], [bx - 24 * s, by + 1 * s],
    [bx - 27 * s, by - 7 * s], [bx - 18 * s, by - 3 * s], [bx - 6 * s, by + 1 * s],
  ];
  const tipPoly: Point[] = [
    [bx - 28 * s, by - 23 * s], [bx - 30 * s, by - 11 * s], [bx - 23 * s, by - 12 * s],
    [bx - 24 * s, by - 8 * s], [bx - 18 * s, by - 16 * s],
  ];
  const furKey = rgbKey(FUR);
  for (let y = Math.max(0, Math.floor(by - 28 * s)); y < Math.min(frame.size, Math.ceil(by + 12 * s)); y += 1) {
    for (let x = Math.max(0, Math.floor(bx - 35 * s)); x < Math.min(frame.size, Math.ceil(bx + 4 * s)); x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a !== 255 || rgbKey([r, g, b]) !== furKey) continue;
      if (insidePoly(tipPoly, x + 0.5, y + 0.5)) setPixel(frame, x, y, TAIL_TIP);
      else if (insidePoly(shadePoly, x + 0.5, y + 0.5)) setPixel(frame, x, y, FUR_SHADE);
    }
  }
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

interface LupineHeadOptions {
  scale?: number;
  scarfMode?: 'none' | 'short' | 'forward_scout' | 'cape';
  earTilt?: number;
  browGuard?: boolean;
  championCrest?: boolean;
  collar?: boolean;
}

function paintLupineHead(
  frame: PixelFrame,
  cx: number,
  rawCy: number,
  cloth: RGB,
  clothDark: RGB,
  {
    scale = 1,
    scarfMode = 'short',
    earTilt = 0,
    browGuard = false,
    championCrest = false,
    collar = true,
  }: LupineHeadOptions = {},
): void {
  const s = scale * 1.26;
  const cy = rawCy - 4;
  if (scarfMode === 'short') {
    paintBehindPoly(
      frame,
      [[cx - 10 * s, cy + 7 * s], [cx - 21 * s, cy + 9 * s], [cx - 23 * s, cy + 15 * s], [cx - 14 * s, cy + 16 * s], [cx - 8 * s, cy + 12 * s]],
      [[cx - 12 * s, cy + 12 * s], [cx - 22 * s, cy + 13 * s], [cx - 14 * s, cy + 16 * s], [cx - 9 * s, cy + 13 * s]],
      cloth,
      clothDark,
    );
  } else if (scarfMode === 'forward_scout') {
    shape(frame, [
      [cx + 6 * s, cy + 10 * s], [cx + 24 * s, cy + 7 * s], [cx + 21 * s, cy + 13 * s],
      [cx + 26 * s, cy + 16 * s], [cx + 16 * s, cy + 18 * s], [cx + 6 * s, cy + 14 * s],
    ], cloth, { outline: 2 });
    shape(frame, [
      [cx + 8 * s, cy + 13 * s], [cx + 24 * s, cy + 15 * s], [cx + 16 * s, cy + 18 * s], [cx + 7 * s, cy + 14 * s],
    ], clothDark, { outline: 0 });
  } else if (scarfMode === 'cape') {
    paintBehindPoly(
      frame,
      [[cx - 7 * s, cy + 8 * s], [cx - 23 * s, cy + 13 * s], [cx - 28 * s, cy + 25 * s], [cx - 18 * s, cy + 28 * s], [cx - 7 * s, cy + 21 * s]],
      [[cx - 23 * s, cy + 21 * s], [cx - 28 * s, cy + 25 * s], [cx - 18 * s, cy + 28 * s], [cx - 11 * s, cy + 23 * s]],
      FUR_SHADE,
      cloth,
    );
  }

  const t = earTilt * s;
  shape(frame, [[cx - 15 * s, cy], [cx - 18.5 * s + t, cy - 21 * s], [cx - 3.5 * s, cy - 9.5 * s]], FUR, { outline: 2 });
  shape(frame, [[cx - 13 * s, cy - 4.5 * s], [cx - 16 * s + t * 0.8, cy - 15.5 * s], [cx - 7 * s, cy - 8.5 * s]], INNER_EAR, { outline: 0 });

  shape(frame, [[cx + 2 * s, cy - 9.5 * s], [cx + 16 * s + t, cy - 22 * s], [cx + 14 * s, cy]], FUR, { outline: 2 });
  shape(frame, [[cx + 6 * s, cy - 8.5 * s], [cx + 13.5 * s + t * 0.8, cy - 16.5 * s], [cx + 11.5 * s, cy - 4.5 * s]], INNER_EAR, { outline: 0 });

  // Upper wolf skull & swept dark fur ruff
  shape(frame, [
    [cx - 15 * s, cy - 3 * s], [cx - 11 * s, cy - 11.5 * s], [cx + 7.5 * s, cy - 11.5 * s],
    [cx + 14 * s, cy - 4 * s], [cx + 15 * s, cy + 4 * s], [cx - 13 * s, cy + 9 * s],
    [cx - 20 * s, cy + 5 * s], [cx - 16 * s, cy + 1 * s], [cx - 20.5 * s, cy - 1 * s],
  ], FUR, { outline: 2 });
  shape(frame, disc(cx - 1 * s, cy - 8 * s, 7.8 * s, 2.5 * s), FUR_LIGHT, { outline: 0 });

  // Animalistic ash-lavender cheek ruff & projecting 3/4 wolf snout
  shape(frame, [
    [cx - 13 * s, cy + 2 * s],
    [cx - 18 * s, cy + 6.5 * s],
    [cx - 11 * s, cy + 11 * s],
    [cx + 8 * s, cy + 11.5 * s],
    [cx + 17.5 * s, cy + 8.5 * s],
    [cx + 19.5 * s, cy + 3.5 * s],
    [cx + 12.5 * s, cy + 0.5 * s],
    [cx - 5 * s, cy + 1.5 * s],
  ], MUZZLE, { outline: 2 });
  shape(frame, [
    [cx - 5 * s, cy + 3 * s], [cx + 12.5 * s, cy + 2 * s],
    [cx + 18 * s, cy + 4 * s], [cx + 15.5 * s, cy + 7.5 * s], [cx + 1 * s, cy + 8 * s],
  ], MUZZLE_LIGHT, { outline: 0 });
  shape(frame, [
    [cx - 16 * s, cy + 6.5 * s], [cx - 5 * s, cy + 8 * s],
    [cx + 14.5 * s, cy + 8.5 * s], [cx + 8.5 * s, cy + 11 * s], [cx - 10 * s, cy + 10.5 * s],
  ], MUZZLE_SHADE, { outline: 0 });

  // Fierce lupine V-bridge & angled wolf brow
  shape(frame, [
    [cx - 13 * s, cy - 3 * s], [cx + 13 * s, cy - 3 * s], [cx + 14 * s, cy + 1.5 * s],
    [cx + 9.5 * s, cy + 2.8 * s], [cx + 4.5 * s, cy + 0.5 * s], [cx + 2 * s, cy + 4 * s],
    [cx - 1 * s, cy + 3.2 * s], [cx - 6.5 * s, cy + 1 * s], [cx - 12 * s, cy + 3.8 * s],
  ], FUR, { outline: 0 });
  shape(frame, [
    [cx - 11 * s, cy + 0.5 * s], [cx + 12 * s, cy],
    [cx + 8.5 * s, cy + 2.2 * s], [cx + 1 * s, cy + 3.5 * s], [cx - 9.5 * s, cy + 2.8 * s],
  ], FUR_SHADE, { outline: 0 });

  // Black wolf nose at protruding snout tip + subtle lupine jaw cleft
  shape(frame, [
    [cx + 15.5 * s, cy + 2 * s], [cx + 20 * s, cy + 3 * s],
    [cx + 18.5 * s, cy + 6 * s], [cx + 15.5 * s, cy + 5 * s],
  ], INK, { outline: 0 });
  for (const [mx, my] of [[Math.round(cx + 10.5 * s), Math.round(cy + 8.5 * s)], [Math.round(cx + 12 * s), Math.round(cy + 8.5 * s)], [Math.round(cx + 13 * s), Math.round(cy + 8 * s)]] as const) {
    setPixel(frame, mx, my, INK);
  }

  // Enlarged wolf eyes with crisp white sclera + bold dark pupil for 1x map readability
  const sclera: RGB = [248, 244, 255];
  for (const [ex, ey] of [[Math.round(cx - 3.5 * s), Math.round(cy + 2.2 * s)], [Math.round(cx + 6.5 * s), Math.round(cy + 1.8 * s)]] as const) {
    for (let dy = 0; dy < 4; dy += 1) {
      for (let dx = -1; dx < 3; dx += 1) setPixel(frame, ex + dx, ey + dy, sclera);
      for (let dx = 1; dx < 4; dx += 1) setPixel(frame, ex + dx, ey + dy, INK);
    }
    setPixel(frame, ex + 1, ey + 1, sclera);
  }

  if (browGuard) {
    shape(frame, [
      [cx - 12.5 * s, cy - 3.2 * s], [cx + 12.5 * s, cy - 3.2 * s],
      [cx + 13 * s, cy - 0.5 * s], [cx - 13 * s, cy - 0.5 * s],
    ], MOON_STEEL[1], { outline: 1 });
    shape(frame, [
      [cx - 3 * s, cy - 2.8 * s], [cx + 7.5 * s, cy - 2.8 * s],
      [cx + 7.5 * s, cy - 1 * s], [cx - 3 * s, cy - 1 * s],
    ], MOON_STEEL[0], { outline: 0 });
  }

  if (championCrest) {
    shape(frame, [
      [cx - 12 * s, cy - 3.4 * s], [cx + 12.5 * s, cy - 3.4 * s],
      [cx + 12.5 * s, cy - 0.6 * s], [cx - 12 * s, cy - 0.6 * s],
    ], MOON_STEEL[1], { outline: 1 });
    shape(frame, [
      [cx, cy - 8 * s], [cx + 4 * s, cy - 11 * s],
      [cx + 3 * s, cy - 6 * s], [cx + 6 * s, cy - 4 * s], [cx + 1.5 * s, cy - 3 * s],
    ], TAIL_TIP, { outline: 1 });
  }

  if (collar) {
    shape(frame, [
      [cx - 11 * s, cy + 10.5 * s], [cx - 1 * s, cy + 12.5 * s], [cx + 10 * s, cy + 10.5 * s],
      [cx + 11 * s, cy + 14 * s], [cx - 1 * s, cy + 16 * s], [cx - 12 * s, cy + 14 * s],
    ], cloth, { outline: 1 });
  }
}

function paintSoldierOrKnight(frame: PixelFrame, champion: boolean): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const helm = regions.reduce((best, r) => (r.top < best.top ? r : best));
  const { cloth, clothDark } = teamPalette(frame);

  for (const gear of [YELLOW_GEAR, RED_GEAR]) {
    recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, MOON_STEEL[i]]), helm.left + 10, 0);
  }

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

  const keepKeys = new Set([...MOON_STEEL, ...YELLOW_GEAR, ...RED_GEAR].map(rgbKey));
  for (let y = 0; y <= helm.bottom; y += 1) {
    for (let x = Math.max(0, helm.left - 30); x < Math.min(frame.size, helm.right + 6); x += 1) {
      if (shieldProtected.has(ptKey(x, y))) continue;
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a === 255 && !keepKeys.has(rgbKey([r, g, b]))) clearPixel(frame, x, y);
    }
  }
  cleanOrphanInk(frame, helm.left - 30, 30, helm.right + 7, helm.bottom + 1);

  const skinKeys = new Set([rgbKey(SKIN), rgbKey(SKIN_SHADE), rgbKey([255, 255, 255])]);
  let sumX = 0;
  let sumY = 0;
  for (const idx of shieldSet) {
    const sx = idx % frame.size;
    const sy = Math.floor(idx / frame.size);
    sumX += sx;
    sumY += sy;
    const [r, g, b] = pixelAt(frame, sx, sy);
    if (!skinKeys.has(rgbKey([r, g, b]))) continue;
    const nearEdge = !shieldSet.has(ptKey(sx - 2, sy))
      || !shieldSet.has(ptKey(sx + 2, sy))
      || !shieldSet.has(ptKey(sx, sy - 2))
      || !shieldSet.has(ptKey(sx, sy + 2));
    const white = r === 255 && g === 255 && b === 255;
    setPixel(frame, sx, sy, nearEdge ? (white ? MOON_STEEL[0] : MOON_STEEL[1]) : cloth);
  }

  const cx = Math.round((helm.left + helm.right) / 2);
  const cy = helm.bottom - 13;

  if (champion) {
    paintWolfTail(frame, cx - 24, cy + 20, 1.08);
    if (shieldSet.size > 0) {
      const scx = Math.round(sumX / shieldSet.size);
      const scy = Math.round(sumY / shieldSet.size);
      shape(frame, [
        [scx - 2, scy - 5], [scx + 3, scy - 3], [scx, scy],
        [scx + 3, scy + 4], [scx - 2, scy + 5], [scx - 5, scy],
      ], TAIL_TIP, { outline: 0 });
    }
    shape(frame, [[cx - 8, cy + 16], [cx + 10, cy + 16], [cx + 11, cy + 27], [cx - 9, cy + 27]], FUR_SHADE, { outline: 1 });
    shape(frame, [[cx - 3, cy + 16], [cx + 5, cy + 16], [cx + 6, cy + 26], [cx - 3, cy + 26]], cloth, { outline: 0 });
    paintLupineHead(frame, cx, cy - 1, cloth, clothDark, { scale: 1.05, scarfMode: 'cape', championCrest: true });
  } else {
    paintWolfTail(frame, cx - 23, cy + 21);
    paintLupineHead(frame, cx, cy, cloth, clothDark, { scarfMode: 'short' });
  }
  return true;
}

function paintShieldbearer(frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const helm = regions.reduce((best, r) => (r.top < best.top ? r : best));
  const { cloth, clothLight, clothDark } = teamPalette(frame);

  // Clear upper body, crooked back-sword, helmet & old tilted shield down to leg level, keeping feet & ground shadow.
  const footY = helm.bottom + 16;
  const oldShieldKeys = new Set([rgbKey(SKIN), rgbKey(SKIN_SHADE), rgbKey(cloth), rgbKey([255, 255, 255])]);
  for (let y = 0; y < frame.size; y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      const [r, g, b, a] = pixelAt(frame, x, y);
      if (a !== 255) continue;
      if (y < footY || (x < helm.left + 6 && oldShieldKeys.has(rgbKey([r, g, b])))) {
        clearPixel(frame, x, y);
      }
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

  paintWolfTail(frame, cx - 14, cy + 22, 1.04);

  // Upright, balanced layered mantle torso
  shape(frame, [[cx - 14, cy + 12], [cx + 13, cy + 12], [cx + 15, cy + 29], [cx - 15, cy + 29]], clothDark, { outline: 2 });
  shape(frame, [[cx - 13, cy + 13], [cx + 12, cy + 13], [cx + 13, cy + 19], [cx - 13, cy + 19]], cloth, { outline: 0 });
  shape(frame, [[cx - 13, cy + 21], [cx + 12, cy + 21], [cx + 13, cy + 25], [cx - 13, cy + 25]], cloth, { outline: 0 });
  shape(frame, disc(cx - 15, cy + 21, 3.6, 4.2), FUR_SHADE, { outline: 2 });

  paintLupineHead(frame, cx - 1, cy, cloth, clothDark, { scale: 1.04, scarfMode: 'none' });

  // Symmetrical vertical lunar-rimmed tower shield held squarely on front-right
  const sx = cx + 14;
  const sy = cy + 17;
  shape(frame, [
    [sx - 11, sy - 15], [sx, sy - 17], [sx + 11, sy - 14], [sx + 11, sy + 5],
    [sx + 7, sy + 14], [sx, sy + 19], [sx - 7, sy + 14], [sx - 11, sy + 5],
  ], MOON_STEEL[1], { outline: 2 });
  shape(frame, [
    [sx - 10, sy - 14], [sx, sy - 16], [sx + 9, sy - 13],
    [sx, sy - 13], [sx - 8, sy - 1], [sx - 10, sy + 3],
  ], MOON_STEEL[0], { outline: 0 });
  shape(frame, [
    [sx - 7, sy - 11], [sx, sy - 13], [sx + 7, sy - 10], [sx + 7, sy + 4],
    [sx + 4, sy + 11], [sx, sy + 14], [sx - 4, sy + 11], [sx - 7, sy + 4],
  ], cloth, { outline: 1 });
  shape(frame, [[sx, sy - 12], [sx + 6, sy - 10], [sx + 6, sy + 4], [sx, sy + 13]], clothDark, { outline: 0 });
  shape(frame, [[sx - 6, sy - 10], [sx, sy - 12], [sx, sy + 12], [sx - 6, sy + 4]], clothLight, { outline: 0 });
  shape(frame, disc(sx, sy, 3.8, 4.2), MOON_STEEL[0], { outline: 1 });
  shape(frame, disc(sx, sy, 1.9, 2.1), clothLight, { outline: 0 });
  return true;
}

function paintArcher(frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const face = regions.reduce((best, r) => (r.area > best.area ? r : best));
  const { cloth, clothDark } = teamPalette(frame);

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
      if (x <= face.left - 10 && y >= face.top - 9) continue; // quiver feathers
      if (pixelAt(frame, x, y)[3] === 255) clearPixel(frame, x, y);
    }
  }
  cleanOrphanInk(frame, face.left - 30, 30, face.right + 6, face.bottom + 2);
  recolorBox(frame, [[SKIN, FUR_LIGHT], [SKIN_SHADE, FUR]]);

  const cx = Math.round((face.left + face.right) / 2) - 2;
  const cy = face.top - 3;
  paintWolfTail(frame, cx - 18, cy + 24, 0.95);
  paintLupineHead(frame, cx, cy, cloth, clothDark, { scale: 0.95, scarfMode: 'short', earTilt: -2 });

  for (const { x, y, col } of savedArrow) setPixel(frame, x, y, col);
  return true;
}

function paintLancerOrScout(frame: PixelFrame, role: 'lancer' | 'scout'): boolean {
  const regions = colourRegions(frame, SKIN).filter((r) => r.area >= 35);
  if (regions.length === 0) return false;
  const face = regions.reduce((best, r) => (r.area > best.area ? r : best));
  const { cloth, clothLight, clothDark } = teamPalette(frame);

  // Flood-erase only the round helmet right above face so the spear/flag pole stays untouched.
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
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, MOON_STEEL[i]]), 0, 0, face.left + 6, minY + 16);
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, minY + 16, face.left + 6, frame.size);
      }
      shape(frame, [
        [tipX, minY + 12], [tipX - 10, minY + 17], [tipX - 4, minY + 20],
        [tipX, minY + 17], [tipX + 4, minY + 20], [tipX + 10, minY + 17],
      ], MOON_STEEL[0], { outline: 2 });
    } else {
      for (const gear of [YELLOW_GEAR, RED_GEAR]) {
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, 0, face.left + 10, face.bottom + 34);
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, MOON_STEEL[i]]), 0, face.bottom + 34, face.left + 10, frame.size);
      }
    }
  } else {
    // Batedor (Scout): replaces spear blade with wooden banner pole + fluttering crescent-moon battle flag!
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
      shape(frame, [
        [topX - 2.5, fy], [topX + 2.5, fy],
        [joinX + 2.5, minY + 41], [joinX - 2.5, minY + 41],
      ], WOOD_SHAFT[1], { outline: 2 });
      shape(frame, disc(topX, fy - 1, 4, 3.5), WOOD_SHAFT[0], { outline: 2 });
    } else {
      for (const gear of [YELLOW_GEAR, RED_GEAR]) {
        recolorBox(frame, gear.map((from, i): [RGB, RGB] => [from, WOOD_SHAFT[i]]), 0, 0, face.left + 10, frame.size);
      }
      topX = face.left - 12;
      fy = face.top - 64;
      shape(frame, [[topX - 2.5, fy], [topX + 2.5, fy], [topX + 2.5, face.top + 8], [topX - 2.5, face.top + 8]], WOOD_SHAFT[1], { outline: 2, behind: true });
      shape(frame, disc(topX, fy - 1, 4, 3.5), WOOD_SHAFT[0], { outline: 2 });
    }

    const bx = topX + 3;
    const by = fy + 2;
    shape(frame, [
      [bx, by], [bx + 20, by + 2], [bx + 44, by - 1],
      [bx + 34, by + 11], [bx + 46, by + 21], [bx + 22, by + 24], [bx, by + 21],
    ], cloth, { outline: 2 });
    shape(frame, [[bx + 16, by + 3], [bx + 26, by + 3], [bx + 24, by + 23], [bx + 14, by + 22]], clothDark, { outline: 0 });
    shape(frame, [[bx + 2, by + 2], [bx + 13, by + 3], [bx + 12, by + 18], [bx + 2, by + 18]], clothLight, { outline: 0 });
    const mcx = bx + 15;
    const mcy = by + 11;
    shape(frame, disc(mcx, mcy, 6.2, 6.2), TAIL_TIP, { outline: 0 });
    shape(frame, disc(mcx + 2.8, mcy - 0.5, 4.8, 4.8), cloth, { outline: 0 });
  }

  recolorBox(frame, [[SKIN, FUR_LIGHT], [SKIN_SHADE, FUR]]);
  const cx = Math.round((face.left + face.right) / 2) - 2;
  const cy = face.top - 3;
  if (role === 'lancer') {
    paintWolfTail(frame, cx - 14, cy + 24, 0.98);
    paintLupineHead(frame, cx, cy, cloth, clothDark, { scale: 0.98, scarfMode: 'short', browGuard: true });
  } else {
    paintWolfTail(frame, cx - 15, cy + 22, 1.02);
    paintLupineHead(frame, cx, cy, cloth, clothDark, { scale: 0.96, scarfMode: 'forward_scout', earTilt: -2 });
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
            if (na === 255 && rgbKey([nr, ng, nb]) === inkKey) {
              overheadCarry.push({ x: x + dx, y: y + dy, col: INK });
            }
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
  recolorBox(frame, [[SKIN, FUR_LIGHT], [SKIN_SHADE, FUR]]);

  const cx = Math.round((face.left + face.right) / 2) - 2;
  const cy = face.top - 2;
  paintWolfTail(frame, cx - 11, cy + 23, 0.92);

  shape(frame, [[cx - 11, cy + 14], [cx + 10, cy + 14], [cx + 12, cy + 25], [cx - 12, cy + 25]], cloth, { outline: 2 });
  shape(frame, [[cx - 11, cy + 21], [cx + 10, cy + 21], [cx + 11, cy + 25], [cx - 11, cy + 25]], clothDark, { outline: 0 });

  if (!hasActiveTool) {
    shape(frame, [[cx + 12, cy + 25], [cx + 16, cy + 10], [cx + 19, cy + 11], [cx + 15, cy + 26]], WOOD_SHAFT[1], { outline: 2 });
    shape(frame, [
      [cx + 10, cy + 9], [cx + 18, cy + 8], [cx + 25, cy + 13],
      [cx + 23, cy + 16], [cx + 17, cy + 12], [cx + 11, cy + 12],
    ], MOON_STEEL[1], { outline: 2 });
    shape(frame, [[cx + 12, cy + 9], [cx + 18, cy + 9], [cx + 22, cy + 12], [cx + 17, cy + 11]], MOON_STEEL[0], { outline: 0 });
    shape(frame, disc(cx - 12, cy + 20, 2.8, 2.8), FUR_SHADE, { outline: 2 });
    shape(frame, disc(cx + 13, cy + 19, 2.8, 2.8), FUR, { outline: 2 });
  }

  paintLupineHead(frame, cx, cy, cloth, clothDark, { scale: 0.94, scarfMode: 'none' });
  for (const { x, y, col } of overheadCarry) setPixel(frame, x, y, col);
  return true;
}

/** Paints one animation frame in place; returns false (untouched) if no head anchor is found. */
export function paintTengui(kind: TenguiLookKind, frame: PixelFrame): boolean {
  switch (kind) {
    case 'soldier':
      return paintSoldierOrKnight(frame, false);
    case 'knight':
      return paintSoldierOrKnight(frame, true);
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

/** Copy of a sprite sheet with every frame painted in the Tengui look. */
export function paintedTenguiSheet(
  kind: TenguiLookKind,
  source: CanvasImageSource & { width: number; height: number },
  frameSize: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let left = 0; left + frameSize <= canvas.width; left += frameSize) {
    paintTengui(kind, { data: image.data, stride: canvas.width, left, size: frameSize });
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
