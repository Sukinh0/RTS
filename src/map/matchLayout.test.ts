import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAP_DEFINITION, mapLayout } from '../config/map';
import { BALANCE } from '../config/balance';
import { Simulation } from '../core/game/Simulation';
import { MapGrid, type Point, type Team } from './MapGrid';
import {
  DEPTH_QUOTA, POOL_SIZE, SPAWN_RULES, layoutForSeed, rectGap, spawnDepthOf, spawnIndices, spawnPoint, walkDistances,
} from './matchLayout';

const TEAMS: Team[] = ['blue', 'red'];
const base = BALANCE.buildings.base;
const village = BALANCE.buildings.village;
const rectAt = ([x, y]: Point) => ({ x, y, width: base.width, height: base.height });
const edgeDistance = (team: Team, x: number) => (team === 'blue' ? x : MAP_DEFINITION.width - base.width - x);
const pool = (team: Team) => Array.from({ length: POOL_SIZE }, (_, i) => spawnPoint(MAP_DEFINITION, team, i));

describe('posições prontas das bases', () => {
  for (const team of TEAMS) {
    it(`${team}: ${POOL_SIZE} posições distintas, dentro da faixa e longe das vilas e minas`, () => {
      const points = pool(team);
      expect(new Set(points.map(String)).size).toBe(POOL_SIZE);
      const plain = new MapGrid(MAP_DEFINITION);
      for (const point of points) {
        const [x, y] = point;
        const columns = team === 'blue' ? [x, x + base.width - 1] : [MAP_DEFINITION.width - x - base.width, MAP_DEFINITION.width - 1 - x];
        expect(Math.min(...columns)).toBeGreaterThanOrEqual(SPAWN_RULES.sideMargin);
        expect(Math.max(...columns)).toBeLessThan(SPAWN_RULES.bandDepth);
        expect(y).toBeGreaterThanOrEqual(SPAWN_RULES.verticalMargin);
        expect(y + base.height).toBeLessThanOrEqual(MAP_DEFINITION.height - SPAWN_RULES.verticalMargin);
        for (const v of MAP_DEFINITION.villages ?? []) {
          expect(rectGap(rectAt(point), { x: v.x, y: v.y, width: village.width, height: village.height }))
            .toBeGreaterThanOrEqual(SPAWN_RULES.villageGap);
        }
        for (const mine of MAP_DEFINITION.terrainPatches.filter((p) => p.terrain === 'mine')) {
          expect(plain.cellAt(mine.x, mine.y)?.terrain).toBe('mine');
          expect(rectGap(rectAt(point), mine)).toBeGreaterThan(SPAWN_RULES.clearingRadius);
        }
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
            expect(map.cellAt(x, y)!.terrain).toBe('plain');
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
      expect(sim.villages.all()).toHaveLength(MAP_DEFINITION.villages!.length);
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
