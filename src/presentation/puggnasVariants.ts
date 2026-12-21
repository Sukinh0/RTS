/**
 * Renderizador da linha completa de unidades Puggnas a partir das sprites aprovadas na
 * Visão em Game (Parado, Movimento e Ataque nos times Azul e Vermelho).
 * Nenhum PNG derivado entra no repositório: os quadros vivem em `puggnasSpriteData.ts`.
 */
import { CLOTH, colourRegions, type PixelFrame, type RGB } from './unitVariants';
import {
  PUGGNAS_PALETTE, PUGGNAS_PALETTE_CHARS, PUGGNAS_SPRITES,
  type PuggnasSpriteEntry,
} from './puggnasSpriteData';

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

type PoseKey = 'idle' | 'move' | 'atk';

const CLOTH_DARK_RED: RGB = [146, 65, 89];

const FOOT_Y: Record<PuggnasLookKind, number> = {
  soldier: 137,
  shieldbearer: 137,
  archer: 136,
  knight: 137,
  lancer: 198,
  scout: 198,
  worker: 135,
};

const PALETTE_RGB: readonly RGB[] = PUGGNAS_PALETTE.map((hex) => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
]);

const CHAR_TO_INDEX = new Map<string, number>(
  Array.from(PUGGNAS_PALETTE_CHARS, (ch, idx) => [ch, idx]),
);

const decodedCache = new Map<string, Uint8ClampedArray>();

function decodeEntry(key: string, entry: PuggnasSpriteEntry): Uint8ClampedArray {
  const cached = decodedCache.get(key);
  if (cached) return cached;
  const pixels = new Uint8ClampedArray(entry.w * entry.h * 4);
  const { rle } = entry;
  let cursor = 0;
  let i = 0;
  while (i < rle.length && cursor < entry.w * entry.h) {
    let count = 1;
    if (rle[i] === '~') {
      i += 1;
      let num = 0;
      while (i < rle.length && rle[i] >= '0' && rle[i] <= '9') {
        num = num * 10 + Number(rle[i]);
        i += 1;
      }
      count = num;
    }
    const ch = rle[i] ?? '.';
    i += 1;
    const palIndex = ch === '.' ? -1 : (CHAR_TO_INDEX.get(ch) ?? -1);
    if (palIndex >= 0) {
      const [r, g, b] = PALETTE_RGB[palIndex];
      for (let k = 0; k < count && cursor < entry.w * entry.h; k += 1) {
        const at = cursor * 4;
        pixels[at] = r;
        pixels[at + 1] = g;
        pixels[at + 2] = b;
        pixels[at + 3] = 255;
        cursor += 1;
      }
    } else {
      cursor += count;
    }
  }
  decodedCache.set(key, pixels);
  return pixels;
}

function resolvePose(state: string): PoseKey {
  if (state === 'move' || state === 'carryWood' || state === 'carryStone') return 'move';
  if (state === 'attack' || state === 'gatherWood' || state === 'gatherStone' || state === 'mine' || state === 'build') {
    return 'atk';
  }
  return 'idle';
}

function detectTeam(frame: PixelFrame): 'blue' | 'red' {
  if (colourRegions(frame, CLOTH[1]).length > 0 || colourRegions(frame, CLOTH_DARK_RED).length > 0) {
    return 'red';
  }
  return 'blue';
}

function frameHasOpaquePixels(frame: PixelFrame): boolean {
  for (let y = 0; y < frame.size; y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      if (frame.data[(y * frame.stride + frame.left + x) * 4 + 3] > 0) return true;
    }
  }
  return false;
}

function drawGroundShadow(frame: PixelFrame, cx: number, cy: number, rx: number, ry: number): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(frame.size - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(frame.size - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        const at = (y * frame.stride + frame.left + x) * 4;
        frame.data[at] = 22;
        frame.data[at + 1] = 28;
        frame.data[at + 2] = 46;
        frame.data[at + 3] = 72;
      }
    }
  }
}

/**
 * Replaces one animation frame with the approved Puggnas sprite for its team, class, and state.
 * Returns false (untouched) if the source frame is empty.
 */
export function paintPuggnas(
  kind: PuggnasLookKind,
  frame: PixelFrame,
  state = 'idle',
  frameIndex = 0,
): boolean {
  if (!frameHasOpaquePixels(frame)) return false;
  const team = detectTeam(frame);
  const pose = resolvePose(state);
  const key = `${team}:${kind}:${pose}`;
  const entry = PUGGNAS_SPRITES[key];
  if (!entry) return false;

  const pixels = decodeEntry(key, entry);

  // Clear original Tiny Swords frame cleanly
  for (let y = 0; y < frame.size; y += 1) {
    for (let x = 0; x < frame.size; x += 1) {
      const at = (y * frame.stride + frame.left + x) * 4;
      frame.data[at] = 0;
      frame.data[at + 1] = 0;
      frame.data[at + 2] = 0;
      frame.data[at + 3] = 0;
    }
  }

  const baseFootY = Math.round((FOOT_Y[kind] * frame.size) / (kind === 'lancer' || kind === 'scout' ? 320 : 192));
  const centerX = Math.round(frame.size * 0.5);

  // Subtle animation pulse per frameIndex while keeping idle/move/attack poses faithful to the preview
  const bobY = pose === 'move'
    ? (frameIndex % 2 === 1 ? -3 : 0)
    : pose === 'atk'
      ? (frameIndex === 1 ? -2 : frameIndex === 2 ? 1 : 0)
      : (frameIndex % 4 === 2 ? -1 : 0);
  const lungeX = pose === 'atk' && frameIndex >= 1 && frameIndex <= 2 ? 3 : 0;

  const shadowRx = kind === 'knight' ? Math.round(frame.size * 0.16) : Math.round(frame.size * 0.11);
  const shadowRy = Math.round(shadowRx * 0.42);
  drawGroundShadow(frame, centerX + lungeX, baseFootY - 1, shadowRx, shadowRy);

  const dstH = entry.dh;
  const dstW = Math.max(1, Math.round((entry.w * dstH) / entry.h));
  const startX = Math.round(centerX - dstW * 0.5) + lungeX;
  const startY = baseFootY - dstH + bobY;

  for (let dy = 0; dy < dstH; dy += 1) {
    const ty = startY + dy;
    if (ty < 0 || ty >= frame.size) continue;
    const sy = Math.min(entry.h - 1, Math.floor((dy * entry.h) / dstH));
    for (let dx = 0; dx < dstW; dx += 1) {
      const tx = startX + dx;
      if (tx < 0 || tx >= frame.size) continue;
      const sx = Math.min(entry.w - 1, Math.floor((dx * entry.w) / dstW));
      const sat = (sy * entry.w + sx) * 4;
      if (pixels[sat + 3] === 0) continue;
      const tat = (ty * frame.stride + frame.left + tx) * 4;
      frame.data[tat] = pixels[sat];
      frame.data[tat + 1] = pixels[sat + 1];
      frame.data[tat + 2] = pixels[sat + 2];
      frame.data[tat + 3] = 255;
    }
  }
  return true;
}

/** Copy of a sprite sheet with every frame rendered in the approved Puggnas look. */
export function paintedPuggnasSheet(
  kind: PuggnasLookKind,
  source: CanvasImageSource & { width: number; height: number },
  frameSize: number,
  state = 'idle',
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let left = 0, index = 0; left + frameSize <= canvas.width; left += frameSize, index += 1) {
    paintPuggnas(kind, { data: image.data, stride: canvas.width, left, size: frameSize }, state, index);
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
