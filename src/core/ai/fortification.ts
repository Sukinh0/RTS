import type { GameEntity } from '../entities/EntityStore';

/** Fortified enough that waves of five only feed it. */
export const FORTIFIED_LEVEL = 2;
/** The most shieldbearers the army asks for, and their share of it. */
export const MAX_SHIELDBEARERS = 12;
export const SHIELD_SHARE = 0.35;
/** Fighters a group needs for each point of fortification, on top of the usual minimum. */
export const GROUP_PER_LEVEL = 3;
/** And for each attack that already failed: a wave that was thrown back must not return as small. */
export const GROUP_PER_FAILURE = 2;
export const MAX_FAILURES = 4;
const BARRICADES_PER_LEVEL = 6;

interface Seen {
  x: number;
  y: number;
  manned: boolean;
}

/**
 * What the enemy has built that shoots or blocks: towers (manned ones count double) and barricades.
 * Remembered after they leave sight and forgotten when the spot is seen empty.
 */
export class EnemyFortification {
  /** Off, he ignores what the enemy built: a yardstick for what reacting to it is worth. */
  enabled = false;
  private readonly towers = new Map<string, Seen>();
  private readonly barricades = new Map<string, Seen>();

  update(visible: readonly GameEntity[], canSee: (x: number, y: number) => boolean): void {
    const inSight = new Set<string>();
    for (const entity of visible) {
      if (entity.category !== 'building') continue;
      if (entity.kind === 'tower') {
        inSight.add(entity.id);
        this.towers.set(entity.id, { x: entity.x, y: entity.y, manned: Boolean(entity.garrison) });
      } else if (entity.kind === 'barricade') {
        inSight.add(entity.id);
        this.barricades.set(entity.id, { x: entity.x, y: entity.y, manned: false });
      }
    }
    for (const memory of [this.towers, this.barricades]) {
      for (const [id, seen] of memory) if (!inSight.has(id) && canSee(seen.x, seen.y)) memory.delete(id);
    }
  }

  level(): number {
    if (!this.enabled) return 0;
    const manned = [...this.towers.values()].filter((t) => t.manned).length;
    return this.towers.size + manned + Math.floor(this.barricades.size / BARRICADES_PER_LEVEL);
  }

  fortified(): boolean {
    return this.level() >= FORTIFIED_LEVEL;
  }

  /** Shieldbearers to have in an army of this size: they take tower shots and hold the line. */
  shieldsWanted(army: number): number {
    return this.fortified() ? Math.min(MAX_SHIELDBEARERS, Math.ceil(SHIELD_SHARE * Math.max(army, 8))) : 0;
  }

  /** Smallest group worth sending, given what he saw and how many attacks were thrown back. */
  groupWanted(minimum: number, failures: number): number {
    return minimum + GROUP_PER_LEVEL * this.level() + GROUP_PER_FAILURE * Math.min(failures, MAX_FAILURES);
  }
}
