/**
 * Prepara a arte do pacote para o HUD em DOM. Os painéis do Tiny Swords vêm como nove peças
 * separadas por vãos transparentes e os quadros das unidades têm muita margem vazia; aqui as
 * peças são costuradas e os quadros recortados em um canvas, e o resultado vira variável CSS.
 * Sem o pacote (ou se um arquivo faltar), o CSS usa as cores e os símbolos de reserva.
 */
import type { Race } from '../core/races/races';
import { lookoutIconUrl } from './lookoutArt';
import { hasRaceVariant, paintRaceFrame, raceLookKinds } from './raceVariants';
import { paintPackStable, stableIconUrl, STABLE_CANVAS } from './stableArt';
import { paintUnitFrame, type PixelFrame, type UniqueKind } from './unitVariants';

export type Run = readonly [start: number, length: number];

/** Trechos contínuos ocupados, em ordem. */
export function occupiedRuns(occupied: readonly boolean[]): Run[] {
  const runs: Run[] = [];
  let start = -1;
  for (let i = 0; i <= occupied.length; i += 1) {
    if (i < occupied.length && occupied[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      runs.push([start, i - start]);
      start = -1;
    }
  }
  return runs;
}

export interface Box { x: number; y: number; width: number; height: number }

/** Menor retângulo com pixels visíveis dentro da área pedida. */
export function opaqueBounds(alpha: (x: number, y: number) => number, width: number, height: number): Box | null {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha(x, y) <= 24) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

const UI = 'UI Elements/UI Elements/';

const PANELS: Record<string, string> = {
  wood: `${UI}Wood Table/WoodTable.png`,
  paper: `${UI}Papers/RegularPaper.png`,
};

interface Crop { file: string; frame?: number; variant?: UniqueKind }

const units = (color: string): Record<string, Crop> => ({
  worker: { file: `Units/${color} Units/Pawn/Pawn_Idle.png`, frame: 192 },
  builder: { file: `Units/${color} Units/Pawn/Pawn_Idle Hammer.png`, frame: 192 },
  soldier: { file: `Units/${color} Units/Warrior/Warrior_Idle.png`, frame: 192 },
  shieldbearer: { file: `Units/${color} Units/Warrior/Warrior_Guard.png`, frame: 192 },
  archer: { file: `Units/${color} Units/Archer/Archer_Idle.png`, frame: 192 },
  lancer: { file: `Units/${color} Units/Lancer/Lancer_Idle.png`, frame: 320 },
  knight: { file: `Units/${color} Units/Warrior/Warrior_Idle.png`, frame: 192 },
  ambusher: { file: `Units/${color} Units/Pawn/Pawn_Idle Knife.png`, frame: 192, variant: 'ambusher' },
  hypnotist: { file: `Units/${color} Units/Monk/Idle.png`, frame: 192, variant: 'hypnotist' },
  strategist: { file: `Units/${color} Units/Pawn/Pawn_Idle.png`, frame: 192, variant: 'strategist' },
  scout: { file: `Units/${color} Units/Lancer/Lancer_Idle.png`, frame: 320 },
});

const buildings = (color: string): Record<string, Crop> => ({
  base: { file: `Buildings/${color} Buildings/Castle.png` },
  house: { file: `Buildings/${color} Buildings/House1.png` },
  barracks: { file: `Buildings/${color} Buildings/Barracks.png` },
  archery: { file: `Buildings/${color} Buildings/Archery.png` },
  // The stable has no sheet in the pack: its icon is painted by stableArt.ts.
  tower: { file: `Buildings/${color} Buildings/Tower.png` },
  barricade: { file: 'Terrain/Resources/Wood/Wood Resource/Wood Resource.png' },
});

export function hudIconSources(): Record<string, Crop> {
  const icon = (n: string): Crop => ({ file: `${UI}Icons/Icon_${n}.png` });
  const sources: Record<string, Crop> = {
    hammer: icon('01'), wood: icon('02'), gold: icon('03'), sword: icon('05'), shield: icon('06'),
    rally: icon('07'), clear: icon('09'), gear: icon('10'), info: icon('11'), sound: icon('12'),
    stone: { file: 'Terrain/Decorations/Rocks/Rock2.png' },
    population: { file: `${UI}Human Avatars/Avatars_02.png` },
  };
  // A equipe azul do jogo usa a arte amarela do pacote (ver VisualRegistry).
  for (const [team, color] of [['blue', 'Yellow'], ['red', 'Red']] as const) {
    for (const [kind, crop] of Object.entries({ ...units(color), ...buildings(color) })) sources[`${team}-${kind}`] = crop;
  }
  return sources;
}

const CURSORS: Record<string, { file: string; hotX: number; hotY: number; fallback: string }> = {
  default: { file: `${UI}Cursors/Cursor_01.png`, hotX: 1, hotY: 1, fallback: 'default' },
  pointer: { file: `${UI}Cursors/Cursor_02.png`, hotX: 8, hotY: 1, fallback: 'pointer' },
  forbidden: { file: `${UI}Cursors/Cursor_03.png`, hotX: 14, hotY: 14, fallback: 'not-allowed' },
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
}

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingEnabled = false;
  return [canvas, context];
}

function cropped(
  image: HTMLImageElement,
  frame?: number,
  painter?: (pixelFrame: PixelFrame) => void,
): HTMLCanvasElement {
  const width = frame ?? image.width;
  const height = frame ?? image.height;
  const [source, context] = canvasOf(width, height);
  context.drawImage(image, 0, 0, width, height, 0, 0, width, height);
  if (painter) {
    const pixels = context.getImageData(0, 0, width, height);
    painter({ data: pixels.data, stride: width, left: 0, size: width });
    context.putImageData(pixels, 0, 0);
  }
  const data = context.getImageData(0, 0, width, height).data;
  const box = opaqueBounds((x, y) => data[(y * width + x) * 4 + 3], width, height) ?? { x: 0, y: 0, width, height };
  const [out, outContext] = canvasOf(box.width, box.height);
  outContext.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  return out;
}

function stitched(image: HTMLImageElement): { canvas: HTMLCanvasElement; slice: string } {
  const [source, context] = canvasOf(image.width, image.height);
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, image.width, image.height).data;
  const cols = new Array<boolean>(image.width).fill(false);
  const rows = new Array<boolean>(image.height).fill(false);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (data[(y * image.width + x) * 4 + 3] > 24) cols[x] = rows[y] = true;
    }
  }
  const xs = occupiedRuns(cols);
  const ys = occupiedRuns(rows);
  if (xs.length !== 3 || ys.length !== 3) throw new Error('painel sem nove peças');
  const total = (runs: Run[]) => runs.reduce((sum, run) => sum + run[1], 0);
  const [canvas, out] = canvasOf(total(xs), total(ys));
  let dy = 0;
  for (const [sy, sh] of ys) {
    let dx = 0;
    for (const [sx, sw] of xs) {
      out.drawImage(source, sx, sy, sw, sh, dx, dy, sw, sh);
      dx += sw;
    }
    dy += sh;
  }
  return { canvas, slice: `${ys[0][1]} ${xs[2][1]} ${ys[2][1]} ${xs[0][1]}` };
}

export async function applyHudArt(root: HTMLElement, base: string): Promise<void> {
  const url = (file: string) => encodeURI(`${base}assets/tiny-swords/${file}`);
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  const attempt = async (task: () => Promise<void>) => {
    try { await task(); } catch (error) { console.warn('HUD: arte indisponível', error); }
  };
  await Promise.all([
    ...Object.entries(PANELS).map(([name, file]) => attempt(async () => {
      const panel = stitched(await loadImage(url(file)));
      set(`--panel-${name}`, `url("${panel.canvas.toDataURL()}")`);
      set(`--panel-${name}-slice`, panel.slice);
      root.classList.add(`has-panel-${name}`);
    })),
    ...Object.entries(hudIconSources()).map(([name, crop]) => attempt(async () => {
      const image = await loadImage(url(crop.file));
      const baseValue = `url("${cropped(image, crop.frame, crop.variant ? (pf) => paintUnitFrame(crop.variant!, pf) : undefined).toDataURL()}")`;
      set(`--art-base-${name}`, baseValue);
      if (!root.style.getPropertyValue(`--art-${name}`).startsWith('var(--art-')) {
        set(`--art-${name}`, baseValue);
      }
      for (const race of ['raffitz', 'tengui', 'puggnas'] as const) {
        for (const team of ['blue', 'red'] as const) {
          const prefix = `${team}-`;
          if (!name.startsWith(prefix)) continue;
          const kind = name.slice(prefix.length);
          if (!hasRaceVariant(race, kind)) continue;
          const raceValue = `url("${cropped(image, crop.frame, (pf) => paintRaceFrame(race, kind, pf)).toDataURL()}")`;
          set(`--art-${race}-${name}`, raceValue);
        }
      }
    })),
    ...Object.entries(CURSORS).map(([name, cursor]) => attempt(async () => {
      const art = cropped(await loadImage(url(cursor.file)));
      set(`--cursor-${name}`, `url("${art.toDataURL()}") ${cursor.hotX} ${cursor.hotY}, ${cursor.fallback}`);
    })),
  ]);
  // The stable is the pack's Archery without its targets; without the pack, the painted barn stands in.
  for (const [team, color] of [['blue', 'Yellow'], ['red', 'Red']] as const) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = STABLE_CANVAS.width;
      canvas.height = STABLE_CANVAS.height;
      paintPackStable(canvas.getContext('2d')!, await loadImage(url(`Buildings/${color} Buildings/Archery.png`)));
      set(`--art-${team}-stable`, `url("${canvas.toDataURL()}")`);
    } catch {
      set(`--art-${team}-stable`, `url("${stableIconUrl(team)}")`);
    }
  }
  set('--art-blue-lookout', `url("${lookoutIconUrl('blue')}")`);
  set('--art-red-lookout', `url("${lookoutIconUrl('red')}")`);
  root.classList.add('has-hud-art');
}

const ALL_RACE_HUD_KINDS = Array.from(new Set([...raceLookKinds('raffitz'), ...raceLookKinds('tengui'), ...raceLookKinds('puggnas')]));

/** Points a team's HUD unit icons at the chosen race's painted variants (or restores the pack defaults). */
export function applyRaceHudArt(root: HTMLElement, side: 'blue' | 'red', race: Race | null): void {
  for (const kind of ALL_RACE_HUD_KINDS) {
    const key = `--art-${side}-${kind}`;
    if (race && hasRaceVariant(race, kind)) {
      root.style.setProperty(key, `var(--art-${race}-${side}-${kind}, var(--art-base-${side}-${kind}))`);
    } else {
      const base = root.style.getPropertyValue(`--art-base-${side}-${kind}`);
      if (base) root.style.setProperty(key, base);
      else root.style.removeProperty(key);
    }
  }
}
