import type { Simulation } from '../game/Simulation';
import type { Point, Team } from '../../map/MapGrid';

/** The map is 200 by 200 in the reference scenario; fixed points of the AI are written for that size. */
const REFERENCE = 200;

/** A point written for the reference map, moved to this map's size. */
export function scaled(simulation: Simulation, x: number, y: number): Point {
  return [Math.round(x * simulation.map.width / REFERENCE), Math.round(y * simulation.map.height / REFERENCE)];
}

export function mapCenter(simulation: Simulation): Point {
  return [Math.round(simulation.map.width / 2), Math.round(simulation.map.height / 2)];
}

/**
 * Where the enemy base may be when none was seen yet. Bases are drawn in a 40-column strip on each side,
 * so the search covers that strip in rows; the closest point still in fog comes first.
 */
export function enemySearchPoints(simulation: Simulation, team: Team): Point[] {
  const { width, height } = simulation.map;
  const columns = team === 'blue' ? [width - 12, width - 30] : [12, 30];
  const rows = [0.5, 0.3, 0.7, 0.15, 0.85].map((share) => Math.round(height * share));
  return rows.flatMap((y) => columns.map((x): Point => [x, y]));
}

export function nextEnemySearch(simulation: Simulation, team: Team, from: Point): Point {
  const points = enemySearchPoints(simulation, team);
  const unknown = points.filter(([x, y]) => simulation.fog.stateAt(team, x, y) === 'unknown');
  const pool = unknown.length > 0 ? unknown : points.slice(0, 1);
  return pool.sort((a, b) => Math.hypot(a[0] - from[0], a[1] - from[1]) - Math.hypot(b[0] - from[0], b[1] - from[1]))[0];
}
