import type { MapGrid } from '../../map/MapGrid';
import type { EntityStore, UnitEntity } from '../entities/EntityStore';
import { TICKS_PER_SECOND } from '../../config/runtime';

/** Tuning of the forest hiding rule, in seconds and cells. */
export const FOREST_COVER = {
  /** A unit that stops moving and working goes out of sight after this long. */
  restSeconds: 4,
  /** Striking or casting keeps a unit in sight for this long. */
  afterActionSeconds: 5,
  /** An enemy this close sees it anyway: walking in to look is the way to find an ambush. */
  revealDistance: 2,
} as const;

/**
 * A unit standing still in a forest cannot be seen. Moving, working or fighting gives it away;
 * so does an enemy right next to it. Off by default: only the game turns it on, so training and
 * headless matches keep the rules the computer was trained on.
 */
export class ForestCoverSystem {
  enabled = false;
  private readonly lastCell = new Map<string, string>();
  private readonly lastCooldown = new Map<string, number>();
  /** Tick from which the unit has been quiet. Striking pushes it ahead to make up the longer wait. */
  private readonly quietSince = new Map<string, number>();

  constructor(
    private readonly entities: EntityStore,
    private readonly map: MapGrid,
    private readonly isWorking: (unit: UnitEntity) => boolean,
  ) {}

  update(tick: number): void {
    const rest = FOREST_COVER.restSeconds * TICKS_PER_SECOND;
    const extra = (FOREST_COVER.afterActionSeconds - FOREST_COVER.restSeconds) * TICKS_PER_SECOND;
    for (const unit of this.entities.all()) {
      if (unit.category !== 'unit') continue;
      if (!this.enabled) {
        if (unit.inCover) unit.inCover = false;
        continue;
      }
      const cell = `${unit.x},${unit.y}`;
      let quiet = this.quietSince.get(unit.id) ?? tick;
      if (unit.moveTarget || this.lastCell.get(unit.id) !== cell || this.isWorking(unit)) quiet = tick;
      if (this.lastCooldown.has(unit.id) && unit.cooldownUntilTick > (this.lastCooldown.get(unit.id) ?? 0)) quiet = tick + extra;
      this.lastCell.set(unit.id, cell);
      this.lastCooldown.set(unit.id, unit.cooldownUntilTick);
      this.quietSince.set(unit.id, quiet);
      unit.inCover = this.map.cellAt(unit.x, unit.y)?.terrain === 'forest' && tick - quiet >= rest;
    }
  }
}
