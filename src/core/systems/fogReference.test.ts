/** The fog and the map connectivity are optimized, so they are checked against plain versions. */
import { describe, expect, it } from 'vitest';
import type { Point } from '../../map/MapGrid';
import { SeededRng } from '../game/SeededRng';
import { Simulation } from '../game/Simulation';

describe('unit sight', () => {
  it('reveals exactly the disc of each unit, clipped at the edges of the map', () => {
    const simulation = new Simulation(1);
    const { map, entities, fog } = simulation;
    // Only units of this test see anything.
    for (const entity of [...entities.all()]) if (entity.category === 'unit') entities.remove(entity.id);
    const rng = new SeededRng(5);
    const places: Point[] = [[0, 0], [map.width - 1, map.height - 1], [0, map.height - 1], [map.width - 1, 0]];
    while (places.length < 12) places.push([Math.floor(rng.next() * map.width), Math.floor(rng.next() * map.height)]);
    const wrong: string[] = [];
    for (const [index, [x, y]] of places.entries()) {
      if (!entities.isFreeForUnit(x, y, '')) continue;
      // What the buildings see on their own, before the unit arrives.
      fog.update();
      const already = new Set<number>();
      for (let cell = 0; cell < map.width * map.height; cell++) {
        if (fog.stateAt('blue', cell % map.width, Math.floor(cell / map.width)) === 'visible') already.add(cell);
      }
      const unit = entities.spawnUnit('blue', 'scout', x, y);
      unit.vision = 1 + (index % 8);
      fog.update();
      for (let cell = 0; cell < map.width * map.height; cell++) {
        const cx = cell % map.width, cy = Math.floor(cell / map.width);
        const inside = (cx - x) ** 2 + (cy - y) ** 2 <= unit.vision ** 2;
        if ((fog.stateAt('blue', cx, cy) === 'visible') !== (inside || already.has(cell))) wrong.push(`${cx},${cy} from ${x},${y}`);
      }
      entities.remove(unit.id);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('keeps remembered terrain equal to the map, also after the map changes out of sight', () => {
    const simulation = new Simulation(1);
    const scout = simulation.entities.spawnUnit('blue', 'scout', 30, 99);
    simulation.fog.update();
    simulation.entities.remove(scout.id);
    simulation.fog.update();
    expect(simulation.fog.stateAt('blue', 36, 99)).not.toBe('unknown');
    simulation.map.setTerrain(36, 99, 'forest');
    simulation.fog.update();
    expect(simulation.fog.cell('blue', 36, 99)?.terrain).toBe('forest');
    simulation.map.setTerrain(36, 99, 'plain');
    simulation.fog.update();
    expect(simulation.fog.cell('blue', 36, 99)?.terrain).toBe('plain');
  });
});

describe('map connectivity', () => {
  it('matches a plain flood after random changes, including along the edges', () => {
    const { map } = new Simulation(1);
    const rng = new SeededRng(9);
    const pick = (count: number) => Math.floor(rng.next() * count);
    const flood = ([sx, sy]: Point): Set<number> => {
      const reached = new Set([sy * map.width + sx]);
      const queue: Point[] = [[sx, sy]];
      for (let head = 0; head < queue.length; head++) {
        const [x, y] = queue[head];
        for (const [nx, ny] of [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]] as Point[]) {
          if (!map.isPassable(nx, ny) || reached.has(ny * map.width + nx)) continue;
          reached.add(ny * map.width + nx);
          queue.push([nx, ny]);
        }
      }
      return reached;
    };
    const openCell = (): Point => {
      for (;;) {
        const cell: Point = [pick(map.width), pick(map.height)];
        if (map.isPassable(...cell)) return cell;
      }
    };
    for (let round = 0; round < 8; round++) {
      for (let i = 0; i < 1500; i++) map.setTerrain(pick(map.width), pick(map.height), rng.next() < 0.6 ? 'mountain' : 'plain');
      // Walls along both side edges would show a flood that wraps from one row into the next.
      for (let y = 0; y < map.height; y++) map.setTerrain(1, y, 'water');
      const start = openCell();
      const reached = flood(start);
      for (let i = 0; i < 400; i++) {
        const goal = openCell();
        expect(map.hasStaticConnection(start, goal)).toBe(reached.has(goal[1] * map.width + goal[0]));
      }
    }
  });
});
