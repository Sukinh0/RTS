import { euclid } from '../../map/euclid';
import type { Point, Team } from '../../map/MapGrid';
import type { BuildingEntity } from '../entities/EntityStore';
import type { Race } from '../races/races';
import type { VillageState } from '../systems/VillageSystem';

/** Fighters needed to go for a village on his own side, and for one in the middle. */
export const VILLAGE_GROUP_NEAR = 4;
export const VILLAGE_GROUP_CENTER = 8;
/** A village in the enemy's hands is only worth the trip with a big group. */
export const VILLAGE_GROUP_TAKEN = 8;
/** Calm needed before a group leaves for a village, in seconds. */
export const VILLAGE_CALM_SECONDS = 20;

const away = (a: Point, b: BuildingEntity) => euclid(a[0] - b.x, a[1] - b.y);

/**
 * The village worth taking next: his own side first, then the middle, and the far side last.
 * A neutral village needs a normal group; one held by the enemy needs a bigger one.
 */
export function pickVillage(
  villages: Array<{ entity: BuildingEntity; state: VillageState }>, team: Team, home: Point, fighters: number,
): BuildingEntity | null {
  let best: { entity: BuildingEntity; score: number } | null = null;
  for (const { entity, state } of villages) {
    if (entity.team === team) continue;
    const needed = entity.team !== 'neutral' ? VILLAGE_GROUP_TAKEN
      : state.tier === 'center' ? VILLAGE_GROUP_CENTER : VILLAGE_GROUP_NEAR;
    if (fighters < needed) continue;
    const score = away(home, entity) + (state.near && state.near !== team ? 40 : 0) + (entity.team !== 'neutral' ? 30 : 0);
    if (!best || score < best.score) best = { entity, score };
  }
  return best?.entity ?? null;
}

/** First village allied, the next colonized, and so on: troops and resources both flow in. */
export function villageChoiceFor(
  team: Team, villages: Array<{ entity: BuildingEntity; state: VillageState }>, race: Race | null = null,
): 'ally' | 'colonize' {
  const own = villages.filter(({ entity, state }) => entity.team === team && state.choice !== null);
  // Tengui: the first village becomes a sanctuary, the circle that heals the army.
  if (race === 'tengui' && own.length === 0) return 'colonize';
  const allied = own.filter(({ state }) => state.choice === 'ally').length;
  return allied <= own.length - allied ? 'ally' : 'colonize';
}

/** A staging cell on the way from his base to the village, just outside its shots. */
export function stagingPoint(village: BuildingEntity, from: Point, distance: number): Point {
  const cx = village.x + (village.width - 1) / 2;
  const cy = village.y + (village.height - 1) / 2;
  const length = euclid(from[0] - cx, from[1] - cy) || 1;
  return [Math.round(cx + (from[0] - cx) / length * distance), Math.round(cy + (from[1] - cy) / length * distance)];
}
