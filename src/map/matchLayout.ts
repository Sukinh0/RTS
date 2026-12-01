import { BALANCE } from '../config/balance';
import { SeededRng } from '../core/game/SeededRng';
import { MapGrid, type MapDefinition, type Point, type Team } from './MapGrid';

/**
 * Onde as coisas nascem em cada partida. Nada aqui depende de uma coordenada do mapa:
 * as posições saem de regras aplicadas ao terreno vigente, então mudar o terreno ou as
 * vilas não exige mexer em código.
 *
 * Cada lado tem POOL_SIZE posições prontas (cada uma é uma semente própria). A semente da
 * partida sorteia uma de cada lado, de forma independente.
 */
export const SPAWN_RULES = {
  /** Colunas, a partir da borda do próprio lado, em que a base inteira precisa caber. */
  bandDepth: 40,
  sideMargin: 6,
  verticalMargin: 12,
  /** Terreno limpo ao redor da base, em células. */
  clearingRadius: 10,
  /** Distância mínima entre a base e uma vila: a clareira mais uma folga. */
  villageGap: 16,
  /** Madeira e pedra precisam estar a esta caminhada do primeiro operário. */
  resourceWalk: 45,
} as const;

export const POOL_SIZE = 50;
export type SpawnDepth = 'back' | 'middle' | 'front';
/** 45% recuadas, 35% intermediárias e 20% avançadas, em cada lado. */
export const DEPTH_QUOTA: Record<SpawnDepth, number> = { back: 23, middle: 17, front: 10 };

type Patch = MapDefinition['terrainPatches'][number];
interface Rect { x: number; y: number; width: number; height: number }

const BASE = BALANCE.buildings.base;
const VILLAGE = BALANCE.buildings.village;
const SIDE_SALT: Record<Team, number> = { blue: 0x1b0e, red: 0x7ed0 };

export function spawnDepthOf(index: number): SpawnDepth {
  return index < DEPTH_QUOTA.back ? 'back' : index < DEPTH_QUOTA.back + DEPTH_QUOTA.middle ? 'middle' : 'front';
}

/** Distance in cells between two rectangles of cells (0 when they touch or overlap). */
export function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, b.x - (a.x + a.width - 1), a.x - (b.x + b.width - 1));
  const dy = Math.max(0, b.y - (a.y + a.height - 1), a.y - (b.y + b.height - 1));
  return Math.hypot(dx, dy);
}

const baseRect = ([x, y]: Point): Rect => ({ x, y, width: BASE.width, height: BASE.height });

/** The two starting workers stand just outside the base, on the side facing the middle. */
export function startFor(team: Team, base: Point): { base: Point; workers: Point[] } {
  const x = team === 'blue' ? base[0] + BASE.width + 1 : base[0] - 2;
  return { base, workers: [[x, base[1] - 1], [x, base[1] + 1]] };
}

/** Walking distance in steps (four directions) from a cell, limited to `limit`. */
export function walkDistances(map: MapGrid, from: Point, limit = Infinity): Int32Array {
  const steps = new Int32Array(map.width * map.height).fill(-1);
  const queue = [from[1] * map.width + from[0]];
  steps[queue[0]] = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head];
    if (steps[cell] >= limit) continue;
    const x = cell % map.width, y = Math.floor(cell / map.width);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!map.isPassable(nx, ny) || steps[ny * map.width + nx] >= 0) continue;
      steps[ny * map.width + nx] = steps[cell] + 1;
      queue.push(ny * map.width + nx);
    }
  }
  return steps;
}

/** No village close to the base and no mine swallowed by its clearing. */
function respectsFixtures(definition: MapDefinition, terrain: MapGrid, base: Point): boolean {
  const rect = baseRect(base);
  const villagesFar = (definition.villages ?? []).every((v) => rectGap(rect,
    { x: v.x, y: v.y, width: VILLAGE.width, height: VILLAGE.height }) >= SPAWN_RULES.villageGap);
  if (!villagesFar) return false;
  const reach = SPAWN_RULES.clearingRadius;
  for (let y = Math.max(0, rect.y - reach); y <= Math.min(terrain.height - 1, rect.y + rect.height - 1 + reach); y += 1) {
    for (let x = Math.max(0, rect.x - reach); x <= Math.min(terrain.width - 1, rect.x + rect.width - 1 + reach); x += 1) {
      if (terrain.cellAt(x, y)!.terrain === 'mine' && rectGap(rect, { x, y, width: 1, height: 1 }) <= reach) return false;
    }
  }
  return true;
}

/** A start is only good when most of the open map can be walked to from it. */
function opensToTheMap(definition: MapDefinition, team: Team, base: Point): boolean {
  const other: Team = team === 'blue' ? 'red' : 'blue';
  // The other base goes to a spot far from this one just so the grid can be built.
  const spare: Point = [team === 'blue' ? definition.width - BASE.width - 1 : 1,
    base[1] < definition.height / 2 ? definition.height - BASE.height - 2 : 2];
  const grid = new MapGrid({
    ...definition,
    teamStarts: { [team]: startFor(team, base), [other]: startFor(other, spare) } as MapDefinition['teamStarts'],
    clearings: [{ ...baseRect(base), radius: SPAWN_RULES.clearingRadius }, { ...baseRect(spare), radius: 2 }],
  });
  const reached = walkDistances(grid, startFor(team, base).workers[0]).reduce((n, s) => n + (s >= 0 ? 1 : 0), 0);
  let open = 0;
  for (let y = 0; y < grid.height; y += 1) for (let x = 0; x < grid.width; x += 1) if (grid.isPassable(x, y)) open += 1;
  return reached > open * 0.9;
}

const caches = new WeakMap<MapDefinition, Map<string, Point>>();

/** The ready-made position number `index` (0..POOL_SIZE-1) of one side. Always the same for one map. */
export function spawnPoint(definition: MapDefinition, team: Team, index: number): Point {
  let cache = caches.get(definition);
  if (!cache) caches.set(definition, cache = new Map());
  const key = `${team}-${index}`;
  const known = cache.get(key);
  if (known) return known;

  const terrain = new MapGrid(definition);
  const rng = new SeededRng(SIDE_SALT[team] * 1000 + index);
  const between = (min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1));

  // Corner columns that keep the whole base inside the band, counted from the side's own edge.
  const first = SPAWN_RULES.sideMargin;
  const columns = SPAWN_RULES.bandDepth - BASE.width - first + 1;
  const third = (n: number) => first + Math.round(columns * n / 3);
  const slot = { back: 0, middle: 1, front: 2 }[spawnDepthOf(index)];
  const top = SPAWN_RULES.verticalMargin;
  const bottom = definition.height - SPAWN_RULES.verticalMargin - BASE.height;
  // 21 is coprime with POOL_SIZE: each position starts in its own horizontal slice of the map.
  const slice = (index * 21 + (team === 'blue' ? 0 : 17)) % POOL_SIZE;
  const sliceHeight = (bottom - top + 1) / POOL_SIZE;

  for (let attempt = 0; attempt < 400; attempt += 1) {
    const depth = between(third(slot), third(slot + 1) - 1);
    const y = attempt < 20
      ? between(Math.floor(top + slice * sliceHeight), Math.floor(top + (slice + 1) * sliceHeight) - 1)
      : between(top, bottom);
    const base: Point = [team === 'blue' ? depth : definition.width - BASE.width - depth, y];
    if (respectsFixtures(definition, terrain, base) && opensToTheMap(definition, team, base)) {
      cache.set(key, base);
      return base;
    }
  }
  throw new Error(`No valid start for ${team} position ${index}`);
}

/** Which ready-made position each side gets in a match. The two draws are independent. */
export function spawnIndices(seed: number): Record<Team, number> {
  // Scramble the seed so neighbouring seeds do not give related draws.
  const rng = new SeededRng((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) ^ 0x5eed) >>> 0);
  rng.next();
  return { blue: Math.floor(rng.next() * POOL_SIZE), red: Math.floor(rng.next() * POOL_SIZE) };
}

/**
 * Adds a wood or stone patch near any base that has none within a walk. The patch only
 * covers open ground, never a clearing or the surroundings of a village.
 */
function guaranteeResources(definition: MapDefinition, seed: number): MapDefinition {
  const startPatches: Patch[] = [];
  const rng = new SeededRng((seed ^ 0x0a11) >>> 0);
  for (const team of ['blue', 'red'] as const) {
    const start = definition.teamStarts[team];
    for (const terrain of ['forest', 'stone'] as const) {
      const size = terrain === 'forest' ? { width: 12, height: 11 } : { width: 8, height: 7 };
      const cellsInReach = (grid: MapGrid) => {
        const steps = walkDistances(grid, start.workers[0], SPAWN_RULES.resourceWalk);
        return steps.reduce((n, s, i) => n + (s >= 0 && grid.terrainAtIndex(i) === terrain ? 1 : 0), 0);
      };
      const needed = size.width * size.height / 4;
      if (cellsInReach(new MapGrid({ ...definition, startPatches })) >= needed) continue;
      let placed = false;
      for (let attempt = 0; attempt < 200 && !placed; attempt += 1) {
        const angle = rng.next() * Math.PI * 2;
        const distance = 20 + rng.next() * 16;
        const x = Math.round(start.base[0] + BASE.width / 2 + Math.cos(angle) * distance - size.width / 2);
        const y = Math.round(start.base[1] + BASE.height / 2 + Math.sin(angle) * distance - size.height / 2);
        if (x < 0 || y < 0 || x + size.width > definition.width || y + size.height > definition.height) continue;
        const patch: Patch = { terrain, x, y, ...size, mirrorX: false, shape: 'blob', seed: Math.floor(rng.next() * 1000) };
        const nearVillage = (definition.villages ?? []).some((v) => rectGap(patch,
          { x: v.x, y: v.y, width: VILLAGE.width, height: VILLAGE.height }) < 4);
        const inClearing = (['blue', 'red'] as const).some((side) => rectGap(patch,
          baseRect(definition.teamStarts[side].base)) <= SPAWN_RULES.clearingRadius);
        if (nearVillage || inClearing) continue;
        if (cellsInReach(new MapGrid({ ...definition, startPatches: [...startPatches, patch] })) < needed) continue;
        startPatches.push(patch);
        placed = true;
      }
      if (!placed) throw new Error(`No room for ${terrain} near the ${team} base`);
    }
  }
  return { ...definition, startPatches };
}

/** The map of one match: the same seed always gives the same map. */
export function layoutForSeed(definition: MapDefinition, seed: number): MapDefinition {
  const picked = spawnIndices(seed);
  const blue = spawnPoint(definition, 'blue', picked.blue);
  const red = spawnPoint(definition, 'red', picked.red);
  return guaranteeResources({
    ...definition,
    teamStarts: { blue: startFor('blue', blue), red: startFor('red', red) },
    clearings: [blue, red].map((base) => ({ ...baseRect(base), radius: SPAWN_RULES.clearingRadius })),
  }, picked.blue * POOL_SIZE + picked.red);
}
