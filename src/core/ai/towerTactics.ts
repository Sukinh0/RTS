/** How the scripted opponent mans its own towers and deals with manned enemy ones. */
import { euclid } from '../../map/euclid';
import type { Point } from '../../map/MapGrid';
import type { BuildingEntity, GameEntity, UnitEntity } from '../entities/EntityStore';
import { towerDistance } from '../systems/CombatSystem';
import { TOWER_GARRISON } from '../systems/GarrisonSystem';

/**
 * Fighters it takes to bring down a manned tower. Measured: up to 3 marching soldiers or archers
 * all die with the tower standing; 4 destroy it. Each soldier guarding it asks for one more.
 */
export const TOWER_ASSAULT_GROUP = 4;
/** Fighters this close to a tower count as the group going for it. */
const GATHERING_RADIUS = 16;
/** One step outside the tower's reach already counts as danger. */
const DANGER_RADIUS = TOWER_GARRISON.range + 1;
const GUARD_RADIUS = 8;

const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => euclid(a.x - b.x, a.y - b.y);

/** Manned enemy towers seen so far. One stays known after it leaves sight, as a player would remember it. */
export class EnemyTowers {
  private readonly known = new Map<string, BuildingEntity>();

  update(visible: readonly GameEntity[], canSee: (x: number, y: number) => boolean): void {
    const inSight = new Set<string>();
    for (const entity of visible) {
      if (entity.category !== 'building' || entity.kind !== 'tower') continue;
      inSight.add(entity.id);
      if (entity.garrison) this.known.set(entity.id, { ...entity });
      else this.known.delete(entity.id);
    }
    // Looking at where it stood and not finding it means it is gone.
    for (const [id, tower] of this.known) {
      if (!inSight.has(id) && canSee(tower.x, tower.y)) this.known.delete(id);
    }
  }

  all(): readonly BuildingEntity[] {
    return [...this.known.values()];
  }

  covers(point: { x: number; y: number }): boolean {
    return this.all().some((tower) => towerDistance(tower, point) <= DANGER_RADIUS);
  }
}

export interface TowerResponse {
  /** Attack this tower with these units. */
  assaults: Array<{ tower: BuildingEntity; ids: string[] }>;
  /** Too few to take it: these leave its reach. */
  withdraw: string[];
}

/** For every manned tower in sight or memory: enough fighters go for it, too few get out. */
export function answerTowers(
  towers: readonly BuildingEntity[], visibleIds: ReadonlySet<string>,
  fighters: readonly UnitEntity[], enemyFighters: readonly UnitEntity[],
): TowerResponse {
  const response: TowerResponse = { assaults: [], withdraw: [] };
  const taken = new Set<string>();
  for (const tower of towers) {
    const inDanger = fighters.filter((u) => !taken.has(u.id) && towerDistance(tower, u) <= DANGER_RADIUS);
    if (inDanger.length === 0) continue;
    const group = fighters.filter((u) => !taken.has(u.id) && towerDistance(tower, u) <= GATHERING_RADIUS);
    const guards = enemyFighters.filter((e) => towerDistance(tower, e) <= GUARD_RADIUS).length;
    if (group.length >= TOWER_ASSAULT_GROUP + guards) {
      // Soldiers right on top of them are fought first; the others go for the tower.
      const free = group.filter((u) => !enemyFighters.some((e) => apart(u, e) <= 3));
      for (const unit of group) taken.add(unit.id);
      if (visibleIds.has(tower.id) && free.length > 0) response.assaults.push({ tower, ids: free.map((u) => u.id) });
    } else {
      for (const unit of inDanger) {
        taken.add(unit.id);
        response.withdraw.push(unit.id);
      }
    }
  }
  return response;
}

/**
 * Fighters losing health with no enemy they can see within reach: they are being shot from
 * outside their sight and should not stand there.
 */
export class UnseenFire {
  private readonly health = new Map<string, number>();

  hit(fighters: readonly UnitEntity[], visible: readonly GameEntity[]): string[] {
    const struck: string[] = [];
    for (const unit of fighters) {
      const before = this.health.get(unit.id);
      this.health.set(unit.id, unit.hp);
      if (before !== undefined && unit.hp < before
        && !visible.some((enemy) => apart(unit, enemy) <= TOWER_GARRISON.range + 1)) struck.push(unit.id);
    }
    return struck;
  }
}

/** Where a unit backs off to: a few cells towards home. */
export function stepBack(unit: { x: number; y: number }, home: Point, cells = 8): Point {
  const length = euclid(home[0] - unit.x, home[1] - unit.y);
  if (length <= cells) return home;
  return [Math.round(unit.x + (home[0] - unit.x) / length * cells), Math.round(unit.y + (home[1] - unit.y) / length * cells)];
}
