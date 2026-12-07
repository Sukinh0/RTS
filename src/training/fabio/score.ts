/**
 * The player's own rule: a win is always worth more than any draw, and a loss is
 * worth nothing. Inside wins and draws, the more convincing the better. Speed
 * does not count.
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
}

/** His priorities, in order. */
export const QUALITY_WEIGHTS: Readonly<Quality> = {
  untouched: 0.30, losses: 0.20, economy: 0.20, buildings: 0.15, kills: 0.10, vision: 0.05,
};

const share = (mine: number, theirs: number) => (mine + theirs > 0 ? mine / (mine + theirs) : 0.5);
const unit = (value: number) => Math.min(1, Math.max(0, value));

export function qualityParts(own: SideFacts, enemy: SideFacts): Quality {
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
  };
}

/** How convincing a match was, by the given priorities (his own by default). */
export function qualityOf(parts: Readonly<Quality>, weights: Readonly<Quality> = QUALITY_WEIGHTS): number {
  return (Object.keys(QUALITY_WEIGHTS) as (keyof Quality)[])
    .reduce((sum, key) => sum + parts[key] * weights[key], 0);
}

export function quality(own: SideFacts, enemy: SideFacts): number {
  return qualityOf(qualityParts(own, enemy));
}

/**
 * A profile's own priorities, mixed with his. `amount` 0 is his rule alone; 1 is the
 * profile's alone. Both sum to 1, so the mix does too and a win stays worth more than a draw.
 */
export function blendWeights(goal: Readonly<Quality>, amount: number): Quality {
  const mix = (key: keyof Quality) => QUALITY_WEIGHTS[key] * (1 - amount) + goal[key] * amount;
  return { untouched: mix('untouched'), economy: mix('economy'), losses: mix('losses'), buildings: mix('buildings'), kills: mix('kills'), vision: mix('vision') };
}

export function points(result: 'win' | 'draw' | 'loss', matchQuality: number): number {
  if (result === 'loss') return 0;
  return result === 'win' ? 0.6 + 0.4 * matchQuality : 0.05 + 0.25 * matchQuality;
}
