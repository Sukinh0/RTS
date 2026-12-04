import type { Simulation } from '../game/Simulation';
import type { Point } from '../../map/MapGrid';

/** How far from the clicked cell a player order may be moved to reach solid ground. */
export const LAND_SEARCH_RADIUS = 12;

/** Closest passable cell around (x, y), scanning ring by ring, or null when there is none in range. */
export function findLandNear(simulation: Simulation, x: number, y: number, radius = LAND_SEARCH_RADIUS): Point | null {
  if (simulation.map.isPassable(x, y)) return [x, y];
  for (let ring = 1; ring <= radius; ring += 1) {
    for (let dy = -ring; dy <= ring; dy += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === ring && simulation.map.isPassable(x + dx, y + dy)) return [x + dx, y + dy];
      }
    }
  }
  return null;
}

/** Water takes a good share of the map: a point on it is moved to the closest ground (unchanged when none). */
export function landNear(simulation: Simulation, x: number, y: number): Point {
  return findLandNear(simulation, x, y) ?? [x, y];
}

export interface PlayerDestination {
  /** Where the order really goes. */
  destination: Point;
  /** The cell the player clicked, kept when the order was moved; null when it was not. */
  requested: Point | null;
}

/**
 * A player's click on water or mountain becomes the closest ground instead of a refusal.
 * Null when no ground is in range: the order is not accepted and the player is told.
 * Cells that are only occupied (a building, a unit) are not touched here: the usual search around them handles those.
 */
export function resolvePlayerDestination(simulation: Simulation, clicked: Point): PlayerDestination | null {
  const terrain = simulation.map.cellAt(clicked[0], clicked[1])?.terrain;
  if (terrain !== 'water' && terrain !== 'mountain') return { destination: clicked, requested: null };
  const land = findLandNear(simulation, clicked[0], clicked[1]);
  return land ? { destination: land, requested: clicked } : null;
}
