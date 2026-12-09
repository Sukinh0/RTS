/**
 * Aparência das unidades únicas, pintada sobre folhas do Tiny Swords quando o jogo carrega.
 * Nenhum PNG derivado é gravado ou versionado: só este código. A roupa mantém as cores do time.
 * As posições são relativas ao rosto (ou ao topo da cabeça) de cada quadro, por isso a mesma
 * pintura acompanha todas as animações.
 */
export type UniqueKind = 'ambusher' | 'hypnotist' | 'strategist';
export const UNIQUE_KINDS: readonly UniqueKind[] = ['ambusher', 'hypnotist', 'strategist'];
export const isUniqueKind = (kind: string): kind is UniqueKind => (UNIQUE_KINDS as readonly string[]).includes(kind);

export type RGB = readonly [number, number, number];
export type Point = readonly [number, number];

/** One square animation frame inside a larger RGBA buffer. */
export interface PixelFrame { data: Uint8ClampedArray; stride: number; left: number; size: number }

export const INK: RGB = [22, 28, 46];
export const SKIN: RGB = [239, 225, 171];
export const SKIN_SHADE: RGB = [200, 168, 118];
// Pawn hood and monk hair share these neutrals in both team colours.
export const HAIR: RGB = [151, 123, 107];
export const HAIR_SHADE: RGB = [94, 84, 85];
export const HAIR_LIGHT: RGB = [173, 160, 129];
export const HAIR_DARK: RGB = [71, 65, 68];
export const BLADE: RGB[] = [[218, 243, 238], [160, 179, 182], [105, 119, 127]];
/** Main tunic colour of the yellow and red sheets. */
export const CLOTH: RGB[] = [[220, 170, 70], [231, 97, 97]];

const key = ([r, g, b]: RGB) => (r << 16) | (g << 8) | b;
const offset = (frame: PixelFrame, x: number, y: number) => (y * frame.stride + frame.left + x) * 4;

export function recolor(frame: PixelFrame, swaps: [RGB, RGB][]): void {
  const table = new Map(swaps.map(([from, to]) => [key(from), to]));
  for (let y = 0; y < frame.size; y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      const at = offset(frame, x, y);
      if (frame.data[at + 3] !== 255) continue;
      const to = table.get(key([frame.data[at], frame.data[at + 1], frame.data[at + 2]]));
      if (to) frame.data.set(to, at);
    }
  }
}

export interface Box { left: number; top: number; right: number; bottom: number; area: number }

/** Connected regions of one exact colour, found before any recolouring. */
export function colourRegions(frame: PixelFrame, colour: RGB): Box[] {
  const wanted = key(colour);
  const seen = new Uint8Array(frame.size * frame.size);
  const matches = (x: number, y: number) => {
    const at = offset(frame, x, y);
    return frame.data[at + 3] === 255 && key([frame.data[at], frame.data[at + 1], frame.data[at + 2]]) === wanted;
  };
  const regions: Box[] = [];
  for (let start = 0; start < seen.length; start += 1) {
    if (seen[start] || !matches(start % frame.size, Math.floor(start / frame.size))) continue;
    seen[start] = 1;
    const queue = [start];
    const box: Box = { left: frame.size, top: frame.size, right: 0, bottom: 0, area: 0 };
    while (queue.length) {
      const index = queue.pop()!;
      const x = index % frame.size;
      const y = Math.floor(index / frame.size);
      box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
      box.area += 1;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= frame.size || ny >= frame.size) continue;
        const next = ny * frame.size + nx;
        if (seen[next] || !matches(nx, ny)) continue;
        seen[next] = 1;
        queue.push(next);
      }
    }
    regions.push(box);
  }
  return regions;
}

function inside(points: readonly Point[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

interface ShapeStyle { outline?: number; behind?: boolean }

/** Hard-edged polygon with an ink border. `behind` only fills empty or shadow pixels. */
export function shape(frame: PixelFrame, points: readonly Point[], fill: RGB, { outline = 2, behind = false }: ShapeStyle = {}): void {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const covered = new Set<number>();
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y += 1) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x += 1) {
      if (inside(points, x + 0.5, y + 0.5)) covered.add(y * frame.size + x);
    }
  }
  const border = new Set<number>();
  for (const index of covered) {
    for (let dy = -outline; dy <= outline; dy += 1) {
      for (let dx = -outline; dx <= outline; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) > outline) continue;
        const next = index + dy * frame.size + dx;
        if (!covered.has(next)) border.add(next);
      }
    }
  }
  const paint = (index: number, colour: RGB) => {
    const x = index % frame.size;
    const y = Math.floor(index / frame.size);
    if (index < 0 || y >= frame.size) return;
    const at = offset(frame, x, y);
    if (behind && frame.data[at + 3] === 255) return;
    frame.data.set([colour[0], colour[1], colour[2], 255], at);
  };
  for (const index of border) paint(index, INK);
  for (const index of covered) paint(index, fill);
}

export const disc = (cx: number, cy: number, rx: number, ry = rx): Point[] =>
  Array.from({ length: 16 }, (_, i) => [cx + Math.cos((i / 8) * Math.PI) * rx, cy + Math.sin((i / 8) * Math.PI) * ry] as const);

export const rect = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/**
 * Raffitz: híbrido de Orc e rato. A cabeça é redesenhada por cima, projetada para a frente e para
 * baixo (postura curvada): pelo cinza-esverdeado, presas que sobem do queixo, orelha rasgada,
 * óculos de proteção e uma trouxa de sucata nas costas. O lenço leva o tecido do time.
 */
export function paintAmbusher(frame: PixelFrame, face: Box, cloth: RGB): void {
  const rust: RGB[] = [[196, 150, 110], [142, 98, 72], [96, 66, 56]];
  // The hood becomes a worn leather cowl.
  recolor(frame, [
    [HAIR, [128, 86, 54]], [HAIR_SHADE, [90, 58, 40]], [HAIR_LIGHT, [168, 120, 76]], [HAIR_DARK, [66, 42, 32]],
    [SKIN, [136, 150, 108]], [SKIN_SHADE, [96, 108, 78]],
    ...BLADE.map((from, i): [RGB, RGB] => [from, rust[i]]),
  ]);
  const { left: x, top: y } = face;
  const fur: RGB = [136, 150, 108];
  const shade: RGB = [96, 108, 78];
  const jaw: RGB = [170, 180, 136];
  const pink: RGB = [206, 128, 122];
  const ivory: RGB = [255, 246, 220];
  const metal: RGB = [140, 150, 162];
  shape(frame, [[x - 20, y + 24], [x - 33, y + 27], [x - 46, y + 20], [x - 49, y + 8], [x - 44, y + 8], [x - 41, y + 17], [x - 32, y + 21], [x - 20, y + 18]], pink, { behind: true });
  // Scrap pack on the back: it is what makes the silhouette hunch.
  shape(frame, [[x - 30, y - 22], [x - 27, y - 36], [x - 22, y - 36], [x - 24, y - 20]], metal, { behind: true });
  shape(frame, disc(x - 24, y - 6, 13, 16), [162, 86, 43], { behind: true });
  shape(frame, rect(x - 36, y - 10, 12, 4), metal, { behind: true, outline: 1 });
  // Far ear, then the head over it.
  shape(frame, [[x - 2, y - 12], [x + 2, y - 28], [x + 10, y - 31], [x + 13, y - 12]], shade);
  shape(frame, [[x - 15, y + 2], [x - 10, y - 11], [x + 3, y - 15], [x + 17, y - 8], [x + 24, y + 1], [x + 36, y + 9], [x + 35, y + 16], [x + 22, y + 17], [x - 2, y + 17], [x - 13, y + 12]], fur);
  // Near ear: wide, with a bite taken out of it.
  shape(frame, [[x - 8, y - 6], [x - 30, y - 16], [x - 27, y - 22], [x - 21, y - 19], [x - 22, y - 28], [x - 8, y - 25], [x - 1, y - 11]], fur);
  shape(frame, [[x - 9, y - 10], [x - 22, y - 17], [x - 12, y - 21], [x - 5, y - 13]], pink, { outline: 0 });
  // Heavy Orc jaw jutting under the rat snout.
  shape(frame, [[x - 3, y + 15], [x + 27, y + 17], [x + 24, y + 24], [x + 6, y + 26], [x - 3, y + 21]], jaw);
  shape(frame, disc(x + 35, y + 11, 4), pink);
  shape(frame, [[x + 8, y + 19], [x + 16, y + 19], [x + 12, y + 5]], ivory, { outline: 1 });
  shape(frame, [[x + 21, y + 19], [x + 28, y + 18], [x + 27, y + 7]], ivory, { outline: 1 });
  shape(frame, [[x + 3, y + 25], [x + 22, y + 24], [x + 14, y + 33], [x + 8, y + 29]], cloth);
  // Goggles under a heavy brow.
  shape(frame, [[x - 14, y - 3], [x + 22, y - 2], [x + 22, y + 2], [x - 14, y + 1]], [58, 36, 28], { outline: 0 });
  for (const [gx, r] of [[x + 3, 6], [x + 17, 5]] as const) {
    shape(frame, disc(gx, y, r), [240, 184, 74]);
    shape(frame, rect(gx - 3, y - 3, 3, 2), [255, 243, 196], { outline: 0 });
    shape(frame, rect(gx + 1, y - 1, 2, 3), INK, { outline: 0 });
  }
  shape(frame, [[x - 3, y - 9], [x + 24, y - 6], [x + 23, y - 3], [x - 3, y - 5]], shade, { outline: 1 });
  for (const mx of [x - 9, x - 4]) shape(frame, [[mx, y + 6], [mx + 3, y + 6], [mx - 1, y + 13], [mx - 3, y + 13]], INK, { outline: 0 });
}

/** Tengui: wolf ears and tail, dark fur in place of hair and eyes lit by the hypnosis. */
function paintHypnotist(frame: PixelFrame, crown: Box): void {
  const fur: RGB = [80, 66, 108];
  const shade: RGB = [52, 42, 76];
  const tip: RGB = [232, 220, 248];
  const centre = Math.round((crown.left + crown.right) / 2);
  const { top: y } = crown;
  recolor(frame, [[HAIR, fur], [HAIR_SHADE, shade], [HAIR_LIGHT, [112, 96, 142]], [HAIR_DARK, shade]]);
  // The bald crown becomes fur; the hands and chin keep the skin colour.
  for (let py = Math.max(0, crown.top - 3); py <= crown.bottom + 3; py += 1) {
    for (let px = crown.left - 3; px <= crown.right + 3; px += 1) {
      const at = offset(frame, px, py);
      const colour = key([frame.data[at], frame.data[at + 1], frame.data[at + 2]]);
      if (colour === key(SKIN) || colour === key(SKIN_SHADE)) frame.data.set(fur, at);
    }
  }
  shape(frame, [[centre - 20, y + 42], [centre - 36, y + 46], [centre - 48, y + 36], [centre - 50, y + 18], [centre - 40, y + 24], [centre - 32, y + 34], [centre - 20, y + 32]], fur, { behind: true });
  shape(frame, [[centre - 50, y + 18], [centre - 41, y + 25], [centre - 49, y + 29]], tip, { outline: 0 });
  for (const side of [-1, 1]) {
    shape(frame, [[centre + side * 22, y + 9], [centre + side * 22, y - 16], [centre + side * 7, y + 1]], fur);
    shape(frame, [[centre + side * 19, y + 3], [centre + side * 20, y - 9], [centre + side * 12, y + 1]], [214, 150, 190], { outline: 0 });
  }
  for (const ex of [centre - 6, centre + 9]) {
    shape(frame, [[ex - 4, y + 24], [ex + 4, y + 22], [ex + 3, y + 27], [ex - 3, y + 27]], [255, 216, 58], { outline: 1 });
  }
}

/** Puggnas: blond hair, tanned skin, green eyes and a standard in the team's cloth. */
function paintStrategist(frame: PixelFrame, face: Box, cloth: RGB): void {
  recolor(frame, [
    [HAIR, [232, 190, 82]], [HAIR_SHADE, [176, 128, 52]], [HAIR_LIGHT, [255, 232, 146]], [HAIR_DARK, [136, 96, 44]],
    [SKIN, [188, 132, 90]], [SKIN_SHADE, [146, 98, 68]],
  ]);
  const { left: x, top: y } = face;
  // A commander's cape in Puggnas green, trimmed in gold.
  shape(frame, [[x - 10, y + 15], [x - 27, y + 24], [x - 36, y + 38], [x - 24, y + 35], [x - 18, y + 40], [x - 2, y + 28]], [47, 98, 52], { behind: true });
  shape(frame, [[x - 34, y + 35], [x - 24, y + 31], [x - 18, y + 36], [x - 18, y + 39], [x - 24, y + 34], [x - 34, y + 38]], [232, 199, 122], { behind: true, outline: 0 });
  shape(frame, rect(x - 31, y - 38, 3, 70), [150, 104, 62], { behind: true });
  shape(frame, [[x - 55, y - 36], [x - 31, y - 36], [x - 31, y - 12], [x - 55, y - 12], [x - 47, y - 24]], cloth, { behind: true });
  shape(frame, disc(x - 30, y - 41, 4), [255, 214, 90]);
  // The standard bears the watching eye.
  shape(frame, [[x - 51, y - 24], [x - 43, y - 30], [x - 35, y - 24], [x - 43, y - 18]], [246, 234, 208], { outline: 1 });
  shape(frame, disc(x - 43, y - 24, 3), [62, 190, 90], { outline: 0 });
  shape(frame, rect(x - 44, y - 26, 2, 4), INK, { outline: 0 });
  // A strategist's gold circlet with a green stone.
  shape(frame, [[x - 5, y - 9], [x + 4, y - 11], [x + 18, y - 8], [x + 18, y - 5], [x + 4, y - 8], [x - 5, y - 6]], [255, 214, 90], { outline: 1 });
  shape(frame, [[x + 7, y - 9], [x + 11, y - 15], [x + 15, y - 9], [x + 11, y - 5]], [62, 190, 90], { outline: 1 });
  // A rolled battle map carried at the hip.
  shape(frame, [[x - 6, y + 24], [x + 22, y + 17], [x + 24, y + 24], [x - 4, y + 31]], [246, 234, 208]);
  shape(frame, [[x + 6, y + 21], [x + 11, y + 20], [x + 13, y + 27], [x + 8, y + 28]], [80, 130, 70], { outline: 0 });
  for (const ex of [x + 5, x + 14]) shape(frame, rect(ex, y + 1, 3, 4), [62, 190, 90], { outline: 1 });
}

/**
 * Paints one frame in place. Returns false (leaving it untouched) when the head cannot be
 * found, so a different pack version never produces a broken sprite.
 */
export function paintUnitFrame(kind: UniqueKind, frame: PixelFrame): boolean {
  const regions = colourRegions(frame, SKIN).filter((region) => region.area >= 40);
  if (regions.length === 0) return false;
  // The monk is anchored on the crown of the head (highest patch); pawns on the face (largest).
  const anchor = regions.reduce((best, region) =>
    (kind === 'hypnotist' ? region.top < best.top : region.area > best.area) ? region : best);
  const cloth = CLOTH.find((colour) => colourRegions(frame, colour).length > 0) ?? CLOTH[0];
  if (kind === 'ambusher') paintAmbusher(frame, anchor, cloth);
  else if (kind === 'hypnotist') paintHypnotist(frame, anchor);
  else paintStrategist(frame, anchor, cloth);
  return true;
}

/** Copy of a sheet with every frame painted. */
export function paintedSheet(kind: UniqueKind, source: CanvasImageSource & { width: number; height: number }, frameSize: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let left = 0; left + frameSize <= canvas.width; left += frameSize) {
    paintUnitFrame(kind, { data: image.data, stride: canvas.width, left, size: frameSize });
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
