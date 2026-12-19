import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAP_DEFINITION, mapLayout } from '../config/map';
import { BALANCE } from '../config/balance';
import { Simulation } from '../core/game/Simulation';
import { MapGrid, type Point, type Team } from './MapGrid';
import {
  DEPTH_QUOTA, MINE_RULES, POOL_SIZE, SPAWN_RULES, VILLAGE_RULES, layoutForSeed, mineBands, rectGap, spawnDepthOf, spawnIndices, spawnPoint, walkDistances,
} from './matchLayout';

const TEAMS: Team[] = ['blue', 'red'];
const base = BALANCE.buildings.base;
const village = BALANCE.buildings.village;
const rectAt = ([x, y]: Point) => ({ x, y, width: base.width, height: base.height });
const edgeDistance = (team: Team, x: number) => (team === 'blue' ? x : MAP_DEFINITION.width - base.width - x);
const pool = (team: Team) => Array.from({ length: POOL_SIZE }, (_, i) => spawnPoint(MAP_DEFINITION, team, i));

describe('posições prontas das bases', () => {
  for (const team of TEAMS) {
    it(`${team}: ${POOL_SIZE} posições distintas e dentro da faixa`, () => {
      const points = pool(team);
      expect(new Set(points.map(String)).size).toBe(POOL_SIZE);
      for (const point of points) {
        const [x, y] = point;
        const columns = team === 'blue' ? [x, x + base.width - 1] : [MAP_DEFINITION.width - x - base.width, MAP_DEFINITION.width - 1 - x];
        expect(Math.min(...columns)).toBeGreaterThanOrEqual(SPAWN_RULES.sideMargin);
        expect(Math.max(...columns)).toBeLessThan(SPAWN_RULES.bandDepth);
        expect(y).toBeGreaterThanOrEqual(SPAWN_RULES.verticalMargin);
        expect(y + base.height).toBeLessThanOrEqual(MAP_DEFINITION.height - SPAWN_RULES.verticalMargin);
      }
    });

    it(`${team}: respeita a divisão de profundidade e usa a altura do mapa`, () => {
      const points = pool(team);
      const counts = { back: 0, middle: 0, front: 0 };
      points.forEach((_, i) => { counts[spawnDepthOf(i)] += 1; });
      expect(counts).toEqual(DEPTH_QUOTA);
      const mean = (depth: 'back' | 'middle' | 'front') => {
        const list = points.filter((_, i) => spawnDepthOf(i) === depth).map(([x]) => edgeDistance(team, x));
        return { min: Math.min(...list), max: Math.max(...list) };
      };
      expect(mean('back').max).toBeLessThan(mean('middle').min);
      expect(mean('middle').max).toBeLessThan(mean('front').min);
      const ys = points.map(([, y]) => y);
      expect(Math.min(...ys)).toBeLessThan(35);
      expect(Math.max(...ys)).toBeGreaterThan(160);
    });
  }

  it('sorteia os dois lados de forma independente e repete com a mesma semente', () => {
    expect(spawnIndices(1234)).toEqual(spawnIndices(1234));
    const pairs = Array.from({ length: 4000 }, (_, seed) => spawnIndices(seed));
    for (const team of TEAMS) expect(new Set(pairs.map((p) => p[team])).size).toBe(POOL_SIZE);
    // A mesma posição azul aparece com muitas posições vermelhas diferentes.
    expect(new Set(pairs.filter((p) => p.blue === 7).map((p) => p.red)).size).toBeGreaterThan(30);
    expect(layoutForSeed(MAP_DEFINITION, 99)).toEqual(layoutForSeed(MAP_DEFINITION, 99));
  });
});

describe('mapa de uma partida', () => {
  const seeds = Array.from({ length: 150 }, (_, i) => i * 7919 + 3);

  it('abre a clareira, liga as bases e garante madeira e pedra a uma caminhada', () => {
    for (const seed of seeds) {
      const definition = layoutForSeed(MAP_DEFINITION, seed);
      const map = new MapGrid(definition);
      for (const team of TEAMS) {
        const { base: corner, workers } = definition.teamStarts[team];
        for (let y = 0; y < map.height; y += 1) for (let x = 0; x < map.width; x += 1) {
          if (rectGap(rectAt(corner), { x, y, width: 1, height: 1 }) <= SPAWN_RULES.clearingRadius) {
            // A clareira limpa o terreno, mas nunca abre buraco no mar.
            expect(['plain', 'water']).toContain(map.cellAt(x, y)!.terrain);
          }
        }
        const steps = walkDistances(map, workers[0], SPAWN_RULES.resourceWalk);
        for (const terrain of ['forest', 'stone'] as const) {
          expect(steps.some((s, i) => s >= 0 && map.terrainAtIndex(i) === terrain), `${terrain} ${team} seed ${seed}`).toBe(true);
        }
      }
      expect(map.hasStaticConnection(definition.teamStarts.blue.workers[0], definition.teamStarts.red.workers[0])).toBe(true);
    }
  }, 60_000);
});

const minesOf = (map: MapGrid) => {
  const cells: Point[] = [];
  for (let i = 0; i < map.width * map.height; i += 1) {
    if (map.terrainAtIndex(i) === 'mine') cells.push([i % map.width, Math.floor(i / map.width)]);
  }
  return cells;
};

describe('minas de uma partida', () => {
  const seeds = Array.from({ length: 400 }, (_, i) => i * 6151 + 1);

  it('são 10, divididas por faixa, abertas, alcançáveis e separadas', () => {
    for (const seed of seeds) {
      const definition = layoutForSeed(MAP_DEFINITION, seed);
      const map = new MapGrid(definition);
      const mines = minesOf(map);
      expect(mines, `seed ${seed}`).toHaveLength(10);
      for (const band of mineBands(map.width)) {
        expect(mines.filter(([x]) => x >= band.from && x <= band.to)).toHaveLength(band.count);
      }
      const steps = walkDistances(map, definition.teamStarts.blue.workers[0]);
      for (const [x, y] of mines) {
        expect(steps[y * map.width + x]).toBeGreaterThan(0);
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) expect(map.isPassable(x + dx, y + dy)).toBe(true);
        for (const team of TEAMS) {
          expect(rectGap(rectAt(definition.teamStarts[team].base), { x, y, width: 1, height: 1 })).toBeGreaterThan(SPAWN_RULES.clearingRadius);
        }
        for (const other of mines) {
          if (other[0] !== x || other[1] !== y) expect(Math.hypot(other[0] - x, other[1] - y)).toBeGreaterThanOrEqual(MINE_RULES.spacing);
        }
      }
    }
  }, 120_000);

  it('dão a cada lado uma mina natal a distância justa da base e a poucos passos a pé', () => {
    for (let seed = 0; seed < 400; seed += 1) {
      const definition = layoutForSeed(MAP_DEFINITION, seed);
      const map = new MapGrid(definition);
      const mines = minesOf(map);
      const bands = mineBands(map.width);
      for (const team of TEAMS) {
        const band = team === 'blue' ? bands[0] : bands[bands.length - 1];
        const steps = walkDistances(map, definition.teamStarts[team].workers[0], MINE_RULES.nativeWalk);
        const native = mines.filter(([x]) => x >= band.from && x <= band.to).filter(([x, y]) => {
          const gap = rectGap(rectAt(definition.teamStarts[team].base), { x, y, width: 1, height: 1 });
          return gap >= MINE_RULES.nativeGapMin && gap <= MINE_RULES.nativeGapMax && steps[y * map.width + x] >= 0;
        });
        expect(native.length, `seed ${seed} ${team}`).toBeGreaterThanOrEqual(1);
      }
    }
  }, 120_000);

  it('mudam com a semente e se repetem com a mesma', () => {
    const cells = (seed: number) => String(minesOf(new MapGrid(layoutForSeed(MAP_DEFINITION, seed))));
    expect(cells(8)).toBe(cells(8));
    expect(new Set(Array.from({ length: 30 }, (_, seed) => cells(seed))).size).toBe(30);
  });
});

describe('vilas sorteadas', () => {
  const rectOf = (v: { x: number; y: number }) => ({ x: v.x, y: v.y, width: village.width, height: village.height });

  it('respeitam as regras em 1500 sementes, com terreno livre e caminho até todas', () => {
    const rows = { blue: new Set<number>(), center: new Set<number>() };
    for (let seed = 0; seed < 1500; seed += 1) {
      const layout = layoutForSeed(MAP_DEFINITION, seed);
      const villages = layout.villages!;
      expect(villages.map((v) => v.id)).toEqual(
        ['village-blue', 'village-blue-2', 'village-red', 'village-red-2', 'village-center']);
      for (const team of TEAMS) {
        const side = villages.filter((v) => v.near === team);
        expect(side.map((v) => v.tier)).toEqual(['near', 'near']);
        const pairGap = rectGap(rectOf(side[0]), rectOf(side[1]));
        expect(pairGap).toBeGreaterThanOrEqual(VILLAGE_RULES.sameSideMinGap);
        expect(pairGap).toBeLessThanOrEqual(VILLAGE_RULES.sameSideMaxGap);
        for (const v of side) {
          const fromEdge = team === 'blue' ? v.x : MAP_DEFINITION.width - village.width - v.x;
          expect(fromEdge).toBeGreaterThanOrEqual(VILLAGE_RULES.sideFrom);
          expect(fromEdge + village.width).toBeLessThanOrEqual(VILLAGE_RULES.sideEnd);
        }
      }
      const center = villages[4];
      expect(center.tier).toBe('center');
      expect(center.x + village.width / 2).toBe(MAP_DEFINITION.width / 2);
      for (const v of villages) {
        expect(v.y).toBeGreaterThanOrEqual(VILLAGE_RULES.edgeMargin);
        expect(v.y + village.height).toBeLessThanOrEqual(MAP_DEFINITION.height - VILLAGE_RULES.edgeMargin);
        for (const team of TEAMS) {
          expect(rectGap(rectOf(v), rectAt(layout.teamStarts[team].base))).toBeGreaterThanOrEqual(VILLAGE_RULES.baseGap);
        }
      }
      villages.filter((v) => v.near === 'blue').forEach((v) => rows.blue.add(v.y));
      rows.center.add(center.y);

      const grid = new MapGrid(layout);
      for (const v of villages) {
        // Falha se o chão não estiver livre: nem terreno, nem mina, nem outra vila.
        expect(grid.occupyStructure(v.x, v.y, village.width, village.height, 'neutral')).toBe(true);
      }
      const steps = walkDistances(grid, layout.teamStarts.blue.workers[0]);
      const reached = ([x, y]: Point) => steps[y * grid.width + x] >= 0;
      expect(reached(layout.teamStarts.red.workers[0])).toBe(true);
      for (const v of villages) expect(reached([v.x, v.y - 1])).toBe(true);
      for (const patch of layout.startPatches!.filter((p) => p.terrain === 'mine')) {
        expect(reached([patch.x, patch.y])).toBe(true);
      }
    }
    // A central usa o comprimento da linha; as laterais, quase toda a altura que a regra permite.
    // O mar tira parte das alturas em algumas versões.
    expect(rows.center.size).toBeGreaterThan(150);
    expect(rows.blue.size).toBeGreaterThan(150);
  }, 120_000);

  it('mudam com a semente e se repetem com a mesma', () => {
    const spots = (seed: number) => JSON.stringify(layoutForSeed(MAP_DEFINITION, seed).villages);
    expect(spots(8)).toBe(spots(8));
    expect(new Set(Array.from({ length: 30 }, (_, seed) => spots(seed))).size).toBe(30);
  });
});

describe('partida com bases sorteadas', () => {
  beforeAll(() => { mapLayout.mode = 'random'; });
  afterAll(() => { mapLayout.mode = 'fixed'; });

  it('põe base, operários e vilas conforme o mapa da partida', () => {
    for (const seed of [1, 2, 3]) {
      const sim = new Simulation(seed);
      const expected = layoutForSeed(MAP_DEFINITION, seed);
      for (const team of TEAMS) {
        expect(sim.entities.get(`${team}-base`)).toMatchObject({ x: expected.teamStarts[team].base[0], y: expected.teamStarts[team].base[1] });
        expect(sim.fog.stateAt(team, ...expected.teamStarts[team].base)).toBe('visible');
      }
      expect(sim.villages.all()).toHaveLength(5);
      for (const placed of expected.villages!) {
        expect(sim.entities.get(placed.id)).toMatchObject({ x: placed.x, y: placed.y });
      }
    }
  });

  it('roda vários minutos com as duas IAs sem erro', () => {
    for (const seed of [11, 12]) {
      const sim = new Simulation(seed, true);
      sim.enableAI('blue');
      for (let second = 0; second < 6 * 60 && !sim.result; second += 1) sim.advance(1000);
      expect(sim.entities.all().length).toBeGreaterThan(4);
    }
  }, 120_000);
});
