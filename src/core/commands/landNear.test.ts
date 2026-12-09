import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { recordMatch } from '../../recording/MatchRecorder';
import { dispatchGroupMove } from './dispatchGroupMove';
import { findLandNear, resolvePlayerDestination } from './landNear';
import type { Point } from '../../map/MapGrid';

function find(simulation: Simulation, wanted: (x: number, y: number) => boolean): Point {
  const { width, height } = simulation.map;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) if (wanted(x, y)) return [x, y];
  }
  throw new Error('no such cell');
}

const terrainAt = (simulation: Simulation, x: number, y: number) => simulation.map.cellAt(x, y)?.terrain;

/** A water cell with ground close by, deep enough that the plain ring search of an order could not reach it. */
function lakeCell(simulation: Simulation): Point {
  return find(simulation, (x, y) => {
    if (terrainAt(simulation, x, y) !== 'water') return false;
    let ground = false;
    for (let dy = -8; dy <= 8 && !ground; dy += 1) for (let dx = -8; dx <= 8; dx += 1) {
      if (simulation.map.isPassable(x + dx, y + dy)) { ground = true; break; }
    }
    return ground;
  });
}

describe('player destination on water or mountain', () => {
  it('is taken to the closest ground', () => {
    const simulation = new Simulation(3);
    const water = lakeCell(simulation);
    const resolved = resolvePlayerDestination(simulation, water)!;
    expect(resolved.requested).toEqual(water);
    expect(simulation.map.isPassable(resolved.destination[0], resolved.destination[1])).toBe(true);
    expect(resolved.destination).toEqual(findLandNear(simulation, water[0], water[1]));
  });

  it('is left alone on ground', () => {
    const simulation = new Simulation(3);
    const ground = find(simulation, (x, y) => simulation.map.isPassable(x, y));
    expect(resolvePlayerDestination(simulation, ground)).toEqual({ destination: ground, requested: null });
  });

  it('is refused when there is no ground in range', () => {
    const simulation = new Simulation(3);
    // A sea 40 cells wide: the middle is more than 12 cells from any shore.
    for (let y = 80; y < 120; y += 1) for (let x = 80; x < 120; x += 1) simulation.map.setTerrain(x, y, 'water');
    expect(resolvePlayerDestination(simulation, [100, 100])).toBeNull();
    expect(resolvePlayerDestination(simulation, [100, 82])).not.toBeNull();
  });
});

describe('recording of a moved order', () => {
  it('keeps the clicked cell next to the real destination', () => {
    const simulation = new Simulation(3, true);
    const lines: Array<Record<string, unknown>> = [];
    recordMatch(simulation, 'blue', { write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
    const worker = simulation.entities.get('blue-worker-1')!;
    const [wx, wy] = [worker.x, worker.y];
    // Any water cell with ground in reach of the worker's side.
    const water = find(simulation, (x, y) => terrainAt(simulation, x, y) === 'water' && Math.abs(x - wx) < 60
      && Math.abs(y - wy) < 60 && findLandNear(simulation, x, y) !== null);
    const resolved = resolvePlayerDestination(simulation, water)!;
    dispatchGroupMove(simulation, 'blue', [worker.id], resolved.destination, false, null, resolved.requested);
    const orders = lines.filter((line) => line.t === 'ordem');
    expect(orders.length).toBeGreaterThan(0);
    const command = orders[0].comando as { requested?: Point; destination: Point };
    expect(command.requested).toEqual(water);
    expect(simulation.map.isPassable(command.destination[0], command.destination[1])).toBe(true);
  });

  it('does not add the field to an ordinary order', () => {
    const simulation = new Simulation(3, true);
    const lines: Array<Record<string, unknown>> = [];
    recordMatch(simulation, 'blue', { write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
    const worker = simulation.entities.get('blue-worker-1')!;
    dispatchGroupMove(simulation, 'blue', [worker.id], [worker.x + 3, worker.y]);
    const orders = lines.filter((line) => line.t === 'ordem');
    expect(orders[0].comando).not.toHaveProperty('requested');
  });
});
