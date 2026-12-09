/**
 * Combat feedback particles: a spark burst for unit hits, team-coloured shards when a unit
 * falls and falling chunks when a building is struck. Presentation only: it never reads or
 * changes simulation state, and every particle is derived from the effect's position, so
 * the same hit always looks the same and nothing needs to be stored per particle.
 */

export type CombatBurstKind = 'burst' | 'shards' | 'chunks';

export interface Particle {
  x: number;
  y: number;
  /** Side of the square pixel, in world pixels. */
  size: number;
  /** 0..1: how much of the base alpha this particle keeps. */
  alpha: number;
  /** Lighter particles (the white core) are drawn with the highlight colour. */
  bright: boolean;
}

export const COMBAT_FX = {
  burstMs: 190,
  shardsMs: 520,
  chunksMs: 380,
  burstCount: 7,
  shardCount: 8,
  chunkCount: 5,
  burstReach: 15,
  shardReach: 19,
  gravity: 34,
} as const;

/** Small deterministic hash so the particles of one effect do not change between frames. */
function unit(seed: number, index: number): number {
  let h = Math.imul(Math.floor(seed) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function seedFor(x: number, y: number): number {
  return Math.floor(x * 7.31) * 131 + Math.floor(y * 3.17);
}

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);

/** Positions and sizes of every particle of an effect at `progress` (0..1). */
export function particles(kind: CombatBurstKind, seed: number, progress: number, scale = 1): Particle[] {
  const t = Math.min(1, Math.max(0, progress));
  const out: Particle[] = [];
  if (kind === 'burst') {
    for (let i = 0; i < COMBAT_FX.burstCount; i += 1) {
      const angle = (i / COMBAT_FX.burstCount) * Math.PI * 2 + unit(seed, i) * 0.7;
      const reach = (0.55 + unit(seed, i + 20) * 0.45) * COMBAT_FX.burstReach * scale;
      const d = easeOut(t) * reach;
      out.push({
        x: Math.cos(angle) * d, y: Math.sin(angle) * d,
        size: Math.max(2, Math.round((1 - t * 0.6) * 3.4 * scale)), alpha: 1 - t * t * t, bright: i % 3 === 0,
      });
    }
    // A short white core that is gone after the first third.
    if (t < 0.4) out.push({ x: 0, y: 0, size: Math.round(5 * scale), alpha: 1 - t * 2.2, bright: true });
    return out;
  }
  if (kind === 'shards') {
    for (let i = 0; i < COMBAT_FX.shardCount; i += 1) {
      const angle = -Math.PI * (0.1 + unit(seed, i) * 0.8);
      const reach = (0.5 + unit(seed, i + 20) * 0.5) * COMBAT_FX.shardReach * scale;
      const d = easeOut(t) * reach;
      out.push({
        x: Math.cos(angle) * d,
        y: Math.sin(angle) * d + COMBAT_FX.gravity * t * t * 0.5 * scale,
        size: Math.max(2, Math.round((3 + unit(seed, i + 40) * 2) * (1 - t * 0.4) * scale)),
        alpha: 1 - t * t * t, bright: i % 4 === 0,
      });
    }
    return out;
  }
  for (let i = 0; i < COMBAT_FX.chunkCount; i += 1) {
    const side = unit(seed, i) < 0.5 ? -1 : 1;
    const push = (0.4 + unit(seed, i + 20) * 0.9) * 7 * scale;
    out.push({
      x: side * easeOut(t) * push,
      y: -easeOut(Math.min(1, t * 2)) * 5 * scale + COMBAT_FX.gravity * t * t * 0.55 * scale,
      size: Math.max(2, Math.round((2.4 + unit(seed, i + 40) * 2.2) * scale)),
      alpha: 1 - t * t * t, bright: false,
    });
  }
  return out;
}

/** Slightly darker copy of a colour, used for the shaded half of shards and chunks. */
export function shade(color: number, factor: number): number {
  const r = Math.round(((color >> 16) & 255) * factor);
  const g = Math.round(((color >> 8) & 255) * factor);
  const b = Math.round((color & 255) * factor);
  return (r << 16) | (g << 8) | b;
}

/** Colours of the cloth that flies off a fallen unit, per team. */
export const TEAM_SHARD_COLORS = { blue: 0xe0b23c, red: 0xc9473f, neutral: 0xb8b2a2 } as const;

export function teamShardColor(team: string): number {
  return team === 'blue' ? TEAM_SHARD_COLORS.blue : team === 'red' ? TEAM_SHARD_COLORS.red : TEAM_SHARD_COLORS.neutral;
}

/** 3x5 pixel digits (one string per row, "#" is lit), drawn with plain rectangles: no text objects. */
const DIGIT_ROWS: Record<string, readonly string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
};

export const DAMAGE_NUMBER = {
  durationMs: 720,
  risePixels: 11,
  /** World pixels per font pixel. */
  pixel: 2,
  gap: 1,
  maxValue: 99,
} as const;

export interface NumberPixel { x: number; y: number }

/** Lit pixels of a number, centred on (0, 0) and measured in font pixels. */
export function numberLayout(value: number): { pixels: NumberPixel[]; width: number; height: number } {
  const text = String(Math.min(DAMAGE_NUMBER.maxValue, Math.max(0, Math.round(value))));
  const width = text.length * 3 + (text.length - 1) * DAMAGE_NUMBER.gap;
  const pixels: NumberPixel[] = [];
  [...text].forEach((digit, index) => {
    const left = index * (3 + DAMAGE_NUMBER.gap) - width / 2;
    DIGIT_ROWS[digit].forEach((row, y) => {
      [...row].forEach((cell, x) => { if (cell === '#') pixels.push({ x: left + x, y: y - 2.5 }); });
    });
  });
  return { pixels, width, height: 5 };
}

/** How far the number has floated up and how visible it is at `progress` (0..1). */
export function numberMotion(progress: number): { rise: number; alpha: number } {
  const t = Math.min(1, Math.max(0, progress));
  return { rise: (1 - (1 - t) * (1 - t)) * DAMAGE_NUMBER.risePixels, alpha: t < 0.6 ? 1 : (1 - t) / 0.4 };
}
