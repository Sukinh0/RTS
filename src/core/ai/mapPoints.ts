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
  return rows.flatMap((y) => columns.map((x): Point => landNear(simulation, x, y)));
}

/** Water takes a good share of the map: a search point on it is moved to the closest ground. */
export function landNear(simulation: Simulation, x: number, y: number): Point {
  if (simulation.map.isPassable(x, y)) return [x, y];
  for (let radius = 1; radius <= 12; radius += 1) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === radius && simulation.map.isPassable(x + dx, y + dy)) return [x + dx, y + dy];
      }
    }
  }
  return [x, y];
}

export function nextEnemySearch(simulation: Simulation, team: Team, from: Point): Point {
  const points = enemySearchPoints(simulation, team);
  const unknown = points.filter(([x, y]) => simulation.fog.stateAt(team, x, y) === 'unknown');
  const pool = unknown.length > 0 ? unknown : points.slice(0, 1);
  return pool.sort((a, b) => Math.hypot(a[0] - from[0], a[1] - from[1]) - Math.hypot(b[0] - from[0], b[1] - from[1]))[0];
}

/** Workers on a search keep this far from a village that is not theirs. */
const VILLAGE_AVOID = 14;

/**
 * Where a worker looks for mines, forests and stone: the unexplored ground closest to it, in the 40
 * columns of its own side first (mines are drawn there, also behind and beside the base), away from
 * the villages that shoot. Null when everything around is explored.
 */
export function resourceSearchPoint(simulation: Simulation, team: Team, base: { x: number; y: number }, from: Point): Point | null {
  const { width, height } = simulation.map;
  const villages = simulation.villages.all().filter((v) => v.team !== team);
  const inBand = (x: number) => (team === 'blue' ? x < 40 : x >= width - 40);
  const candidates: Point[] = [];
  for (let dx = -48; dx <= 48; dx += 6) {
    for (let dy = -114; dy <= 114; dy += 6) {
      const x = Math.round(base.x + dx);
      const y = Math.round(base.y + dy);
      if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) continue;
      if (!simulation.map.isPassable(x, y) || simulation.fog.stateAt(team, x, y) !== 'unknown') continue;
      if (villages.some((v) => Math.hypot(v.x - x, v.y - y) <= VILLAGE_AVOID)) continue;
      candidates.push([x, y]);
    }
  }
  const band = candidates.filter(([x]) => inBand(x));
  const pool = band.length > 0 ? band : candidates;
  pool.sort((a, b) => Math.hypot(a[0] - from[0], a[1] - from[1]) - Math.hypot(b[0] - from[0], b[1] - from[1]));
  return pool[0] ?? null;
}
