import { describe, expect, it } from 'vitest';
import { MAP_DEFINITION, mapLayout, matchMap } from '../config/map';
import { BALANCE } from '../config/balance';
import { MapGrid, type MapDefinition, type Point, type Team } from './MapGrid';
import { SPAWN_RULES, isDry, layoutForSeed, walkDistances } from './matchLayout';
import { WATER_FAMILIES, WATER_VARIANTS, waterForSeed, waterVariant, withWater, type WaterVariant } from './waterMaps';

const TEAMS: Team[] = ['blue', 'red'];
const cellsOf = (variant: WaterVariant) => {
  const sea = new Set<number>();
  variant.water.forEach((row, y) => {
    for (const run of row ? row.split(',') : []) {
      const [from, to] = run.split('-').map(Number);
      for (let x = from; x <= to; x += 1) sea.add(y * MAP_DEFINITION.width + x);
    }
  });
  return sea;
};
const waterIn = (map: MapGrid) => {
  const cells: number[] = [];
  for (let i = 0; i < map.width * map.height; i += 1) if (map.terrainAtIndex(i) === 'water') cells.push(i);
  return cells;
};
const buildingRect = ([x, y]: Point, type: 'base' | 'village') => ({
  x, y, width: BALANCE.buildings[type].width, height: BALANCE.buildings[type].height,
});

describe('versões de água', () => {
  it('são 18: seis modelos com três versões', () => {
    expect(WATER_VARIANTS.map((v) => v.id)).toEqual(
      ['1', '2', '3', '4', '5', '6'].flatMap((family) => ['A', 'B', 'C'].map((version) => family + version)));
    for (const variant of WATER_VARIANTS) {
      expect(variant.water).toHaveLength(MAP_DEFINITION.height);
      expect(variant.terrain.every((p) => p.terrain !== 'water' && p.terrain !== 'mine')).toBe(true);
    }
  });

  it('o sorteio dá a mesma chance a cada modelo e usa as 18 versões', () => {
    const total = 18_000;
    const drawn = Array.from({ length: total }, (_, seed) => waterForSeed(seed).id);
    for (const family of WATER_FAMILIES) {
      const share = drawn.filter((id) => id[0] === family).length / total;
      expect(share).toBeGreaterThan(1 / 6 - 0.015);
      expect(share).toBeLessThan(1 / 6 + 0.015);
    }
    expect(new Set(drawn).size).toBe(18);
    expect(waterForSeed(42)).toBe(waterForSeed(42));
  });

  it('nenhuma montanha atravessa as passagens desenhadas', () => {
    for (const variant of WATER_VARIANTS) {
      const sea = cellsOf(variant);
      for (const { from, to } of variant.passages) {
        const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) * 2);
        for (let i = 0; i <= steps; i += 1) {
          const x = Math.round(from[0] + ((to[0] - from[0]) * i) / steps);
          const y = Math.round(from[1] + ((to[1] - from[1]) * i) / steps);
          if (sea.has(y * MAP_DEFINITION.width + x)) continue;
          expect(variant.terrain.some((p) => p.terrain === 'mountain'
            && x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height), `${variant.id} ${x},${y}`).toBe(false);
        }
      }
    }
  });

  it.each(WATER_VARIANTS.map((v) => [v.id, v] as const))('%s: partidas válidas em várias sementes', (_, variant) => {
    const sea = [...cellsOf(variant)].sort((a, b) => a - b);
    for (let n = 0; n < 40; n += 1) {
      const seed = n * 7907 + 5;
      const layout: MapDefinition = layoutForSeed(MAP_DEFINITION, seed, variant);
      const map = new MapGrid(layout);
      // Nem a clareira, nem a base, nem a vila abrem buraco no mar.
      expect(waterIn(map), `seed ${seed}`).toEqual(sea);
      for (const team of TEAMS) {
        expect(isDry(layout, buildingRect(layout.teamStarts[team].base, 'base'), SPAWN_RULES.waterGap)).toBe(true);
      }
      for (const village of layout.villages!) expect(isDry(layout, buildingRect([village.x, village.y], 'village'), 1)).toBe(true);
      const start = layout.teamStarts.blue.workers[0];
      const steps = walkDistances(map, start);
      const reached = ([x, y]: Point) => steps[y * map.width + x] >= 0;
      expect(reached(layout.teamStarts.red.workers[0]), `seed ${seed}`).toBe(true);
      for (const village of layout.villages!) expect(reached([village.x, village.y - 1])).toBe(true);
      const mines = layout.startPatches!.filter((p) => p.terrain === 'mine');
      expect(mines).toHaveLength(10);
      for (const mine of mines) expect(reached([mine.x, mine.y])).toBe(true);
      for (const team of TEAMS) {
        const near = walkDistances(map, layout.teamStarts[team].workers[0], SPAWN_RULES.resourceWalk);
        for (const terrain of ['forest', 'stone'] as const) {
          expect(near.some((s, i) => s >= 0 && map.terrainAtIndex(i) === terrain), `${terrain} ${team} seed ${seed}`).toBe(true);
        }
      }
    }
  }, 120_000);

  it('o endereço força uma versão; sem ela, ou com nome desconhecido, vale o sorteio', () => {
    mapLayout.mode = 'random';
    try {
      mapLayout.water = '3c';
      expect(matchMap(7).waterId).toBe('3C');
      mapLayout.water = 'xx';
      expect(matchMap(7).waterId).toBe(waterForSeed(7).id);
      mapLayout.water = undefined;
      expect(matchMap(7).waterId).toBe(waterForSeed(7).id);
    } finally {
      mapLayout.mode = 'fixed';
      mapLayout.water = undefined;
    }
    expect(matchMap(7)).toBe(MAP_DEFINITION);
    expect(waterVariant('3C')!.name).toContain('nordeste');
    expect(withWater(MAP_DEFINITION, waterVariant('3C')!)).toBe(withWater(MAP_DEFINITION, waterVariant('3C')!));
  });
});
