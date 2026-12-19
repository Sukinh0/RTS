/**
 * The player's own rule: a win is always worth more than any draw, and a loss is
 * worth nothing. Inside wins and draws, the more convincing the better. A win that
 * comes early is worth more than one that drags on.
 */
export interface SideFacts {
  workersLost: number;
  troopsLost: number;
  troopsKilled: number;
  buildingsLost: number;
  /** Health missing from the buildings still standing, as a share of their total. */
  buildingDamage: number;
  /** Standing buildings other than barricades. */
  buildings: number;
  collected: number;
  stock: number;
  /** Share of the map revealed. */
  explored: number;
}

export interface Quality {
  untouched: number; economy: number; losses: number; buildings: number; kills: number; vision: number;
  /** How early a win came (0 for a draw or a loss). */
  speed: number;
}

/** The match's clock and how it ended, for the speed of a win. */
export interface Timing { seconds: number; maxSeconds: number; won: boolean }

/** A win inside this time is fully fast. */
export const FAST_WIN_SECONDS = 360;

/** His priorities, in order. */
export const QUALITY_WEIGHTS: Readonly<Quality> = {
  untouched: 0.17, losses: 0.13, economy: 0.20, buildings: 0.10, kills: 0.20, vision: 0.02, speed: 0.18,
};

/** 1 up to six minutes, falling in a straight line to 0 at the end of the match; only a win has any. */
export function winSpeed({ seconds, maxSeconds, won }: Timing): number {
  if (!won) return 0;
  if (seconds <= FAST_WIN_SECONDS) return 1;
  return unit(1 - (seconds - FAST_WIN_SECONDS) / Math.max(1, maxSeconds - FAST_WIN_SECONDS));
}

const share = (mine: number, theirs: number) => (mine + theirs > 0 ? mine / (mine + theirs) : 0.5);
const unit = (value: number) => Math.min(1, Math.max(0, value));

export function qualityParts(own: SideFacts, enemy: SideFacts, timing?: Timing): Quality {
  const waste = own.collected > 0 ? unit(own.stock / own.collected) : 0;
  return {
    untouched: unit(1 - own.workersLost / 5 - own.buildingsLost / 4 - own.buildingDamage),
    // Fewer troops lost, and little left idle in the bank.
    losses: 0.7 * unit(1 - own.troopsLost / 20) + 0.3 * (1 - waste),
    economy: share(own.collected, enemy.collected),
    // Capped, so spamming buildings earns nothing extra.
    buildings: unit(own.buildings / 9),
    kills: share(own.troopsKilled, own.troopsLost),
    vision: unit(own.explored / 0.6),
    speed: timing ? winSpeed(timing) : 0,
  };
}

/** How convincing a match was, by the given priorities (his own by default). */
export function qualityOf(parts: Readonly<Quality>, weights: Readonly<Quality> = QUALITY_WEIGHTS): number {
  return (Object.keys(QUALITY_WEIGHTS) as (keyof Quality)[])
    .reduce((sum, key) => sum + parts[key] * weights[key], 0);
}

export function quality(own: SideFacts, enemy: SideFacts, timing?: Timing): number {
  return qualityOf(qualityParts(own, enemy, timing));
}

/**
 * A profile's own priorities, mixed with his. `amount` 0 is his rule alone; 1 is the
 * profile's alone. Both sum to 1, so the mix does too and a win stays worth more than a draw.
 */
export function blendWeights(goal: Readonly<Quality>, amount: number): Quality {
  const mix = (key: keyof Quality) => QUALITY_WEIGHTS[key] * (1 - amount) + goal[key] * amount;
  return { untouched: mix('untouched'), economy: mix('economy'), losses: mix('losses'), buildings: mix('buildings'), kills: mix('kills'), vision: mix('vision'), speed: mix('speed') };
}

export function points(result: 'win' | 'draw' | 'loss', matchQuality: number): number {
  if (result === 'loss') return 0;
  return result === 'win' ? 0.6 + 0.4 * matchQuality : 0.05 + 0.25 * matchQuality;
}
