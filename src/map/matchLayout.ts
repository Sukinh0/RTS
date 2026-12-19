import { euclid } from './euclid';
import { BALANCE } from '../config/balance';
import { SeededRng } from '../core/game/SeededRng';
import { MapGrid, type MapDefinition, type Point, type Team } from './MapGrid';
import { waterForSeed, withWater, type WaterVariant } from './waterMaps';

/**
 * Onde as coisas nascem em cada partida. Nada aqui depende de uma coordenada do mapa:
 * as posições saem de regras aplicadas ao terreno vigente, então mudar o terreno não
 * exige mexer em código. A água e o terreno em volta dela vêm da versão sorteada (waterMaps).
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
  /** Distância mínima, em células, entre a base e o mar. */
  waterGap: 6,
  /** Madeira e pedra precisam estar a esta caminhada do primeiro operário. */
  resourceWalk: 45,
} as const;

/**
 * Vilas de uma partida: duas simples por lado e uma central, em cima da linha que divide o
 * mapa. As colunas contam a partir da borda do próprio lado; distâncias vão de borda a borda.
 */
export const VILLAGE_RULES = {
  perSide: 2,
  /** A vila lateral cabe inteira entre estas colunas (a final fica de fora). */
  sideFrom: 40,
  sideEnd: 80,
  edgeMargin: 6,
  /** Distância entre as duas vilas do mesmo lado. Não vale entre lados nem para a central. */
  sameSideMinGap: 60,
  sameSideMaxGap: 80,
  baseGap: 20,
  /** Terreno limpo ao redor da vila, para ela poder nascer em qualquer altura. */
  clearingRadius: 4,
  /** Chão seco em volta da vila: a limpeza não remove o mar. */
  waterGap: 1,
} as const;

/**
 * Gold mines of a match. Bands are columns counted from a side's own edge; the middle band
 * straddles the centre line. Where each mine falls inside its band is luck of the seed.
 */
export const MINE_RULES = {
  /** Per side, in the spawn band (`SPAWN_RULES.bandDepth` columns). */
  spawnPerSide: 2,
  /** Per side, between the spawn band and this column. */
  middlePerSide: 2,
  middleEnd: 80,
  /** Shared by both sides, between `middleEnd` and its mirror. */
  center: 2,
  edgeMargin: 6,
  /** Minimum distance between two mines, so that one army cannot sit on a pair. */
  spacing: 25,
  /** Only so that a mine and its workers do not sit on top of a village. */
  villageGap: 2,
  /**
   * The first mine of each side's spawn band is its native mine: not too close to the base nor too
   * far, and a short walk from the first worker, so bad luck never costs a player the opening.
   */
  nativeGapMin: 14,
  nativeGapMax: 28,
  nativeWalk: 36,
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
  return euclid(dx, dy);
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

const seaCache = new WeakMap<string[], Uint8Array>();

/** No sea inside a rectangle grown by `ring` cells. */
export function isDry(definition: MapDefinition, rect: Rect, ring: number): boolean {
  const rows = definition.water;
  if (!rows) return true;
  let sea = seaCache.get(rows);
  if (!sea) {
    seaCache.set(rows, sea = new Uint8Array(definition.width * definition.height));
    for (let y = 0; y < rows.length; y += 1) {
      for (const run of rows[y] ? rows[y].split(',') : []) {
        const [from, to] = run.split('-').map(Number);
        sea.fill(1, y * definition.width + from, y * definition.width + to + 1);
      }
    }
  }
  for (let y = Math.max(0, rect.y - ring); y < Math.min(definition.height, rect.y + rect.height + ring); y += 1) {
    for (let x = Math.max(0, rect.x - ring); x < Math.min(definition.width, rect.x + rect.width + ring); x += 1) {
      if (sea[y * definition.width + x]) return false;
    }
  }
  return true;
}

/** A start is only good when most of the open map can be walked to from it. */
function opensToTheMap(definition: MapDefinition, team: Team, base: Point): boolean {
  const other: Team = team === 'blue' ? 'red' : 'blue';
  // The other base goes to a spot far from this one just so the grid can be built.
  const spareX = team === 'blue' ? definition.width - BASE.width - 1 : 1;
  const rows = [definition.height - BASE.height - 2, 2, 50, 100, 150, 25, 75, 125, 175];
  if (base[1] >= definition.height / 2) [rows[0], rows[1]] = [rows[1], rows[0]];
  const spare: Point = [spareX, rows.find((y) => isDry(definition, baseRect([spareX, y]), 1)) ?? rows[0]];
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
    if (isDry(definition, baseRect(base), SPAWN_RULES.waterGap) && opensToTheMap(definition, team, base)) {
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

/** The column range of each mine of a match, west to east. */
export function mineBands(width: number): Array<{ from: number; to: number; count: number }> {
  const { bandDepth } = SPAWN_RULES;
  const { spawnPerSide, middlePerSide, middleEnd, center, edgeMargin } = MINE_RULES;
  return [
    { from: edgeMargin, to: bandDepth - 1, count: spawnPerSide },
    { from: bandDepth, to: middleEnd - 1, count: middlePerSide },
    { from: middleEnd, to: width - middleEnd - 1, count: center },
    { from: width - middleEnd, to: width - bandDepth - 1, count: middlePerSide },
    { from: width - bandDepth, to: width - edgeMargin - 1, count: spawnPerSide },
  ];
}

type VillageDefinition = NonNullable<MapDefinition['villages']>[number];

const villageRect = ({ x, y }: { x: number; y: number }): Rect => ({ x, y, width: VILLAGE.width, height: VILLAGE.height });

/** Draws the five villages after the bases: two on each side and one on the dividing line. */
function placeVillages(definition: MapDefinition, seed: number): MapDefinition {
  const { perSide, sideFrom, sideEnd, edgeMargin, sameSideMinGap, sameSideMaxGap, baseGap, clearingRadius, waterGap } = VILLAGE_RULES;
  const rng = new SeededRng((Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) ^ 0x7111a) >>> 0);
  const between = (min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1));
  const height = () => between(edgeMargin, definition.height - edgeMargin - VILLAGE.height);
  const farFromBases = (spot: { x: number; y: number }) => (['blue', 'red'] as const)
    .every((team) => rectGap(villageRect(spot), baseRect(definition.teamStarts[team].base)) >= baseGap);
  const clearingOf = (spot: { x: number; y: number }) => ({ ...villageRect(spot), radius: clearingRadius });
  /** The clearing alone could leave a village walled in, so its ground must be reachable. */
  const reachable = (spots: Array<{ x: number; y: number }>) => {
    const grid = new MapGrid({ ...definition, clearings: [...definition.clearings ?? [], ...spots.map(clearingOf)] });
    const steps = walkDistances(grid, definition.teamStarts.blue.workers[0]);
    return spots.every(({ x, y }) => steps[(y - 1) * grid.width + x] >= 0);
  };
  const draw = (pick: () => Array<{ x: number; y: number }>, valid: (spots: Array<{ x: number; y: number }>) => boolean) => {
    for (let attempt = 0; attempt < 2000; attempt += 1) {
      const spots = pick();
      if (spots.every((spot) => farFromBases(spot) && isDry(definition, villageRect(spot), waterGap))
        && valid(spots) && reachable(spots)) return spots;
    }
    throw new Error('No room for a village');
  };

  const villages: VillageDefinition[] = [];
  for (const team of ['blue', 'red'] as const) {
    const column = () => {
      const fromEdge = between(sideFrom, sideEnd - VILLAGE.width);
      return team === 'blue' ? fromEdge : definition.width - VILLAGE.width - fromEdge;
    };
    const spots = draw(
      () => Array.from({ length: perSide }, () => ({ x: column(), y: height() })),
      ([first, second]) => {
        const gap = rectGap(villageRect(first), villageRect(second));
        return gap >= sameSideMinGap && gap <= sameSideMaxGap;
      },
    );
    spots.forEach((spot, i) => villages.push({
      id: i === 0 ? `village-${team}` : `village-${team}-${i + 1}`, ...spot, tier: 'near', near: team,
    }));
  }
  const line = Math.floor((definition.width - VILLAGE.width) / 2);
  const [center] = draw(() => [{ x: line, y: height() }], () => true);
  villages.push({ id: 'village-center', ...center, tier: 'center' });

  return { ...definition, villages, clearings: [...definition.clearings ?? [], ...villages.map(clearingOf)] };
}

/** Draws the mines on open, reachable ground, away from bases, villages and each other. */
function placeMines(definition: MapDefinition, seed: number): MapDefinition {
  const grid = new MapGrid(definition);
  const reachable = walkDistances(grid, definition.teamStarts.blue.workers[0]);
  const rng = new SeededRng((Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) ^ 0x601d) >>> 0);
  const between = (min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1));
  const mines: Patch[] = [];
  const fits = (mine: Patch) => {
    // The mine and its eight neighbours are open, so its four workers have room.
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const x = mine.x + dx, y = mine.y + dy;
      if (grid.cellAt(x, y)?.terrain !== 'plain' || reachable[y * grid.width + x] < 0) return false;
    }
    return (['blue', 'red'] as const).every((team) => rectGap(mine, baseRect(definition.teamStarts[team].base)) > SPAWN_RULES.clearingRadius)
      && (definition.villages ?? []).every((v) => rectGap(mine,
        { x: v.x, y: v.y, width: VILLAGE.width, height: VILLAGE.height }) >= MINE_RULES.villageGap)
      && mines.every((other) => rectGap(mine, other) >= MINE_RULES.spacing);
  };
  const bands = mineBands(definition.width);
  // Walking distance from each side's first worker, only as far as the native mine can be.
  const nativeWalk = (['blue', 'red'] as const).map((team) =>
    walkDistances(grid, definition.teamStarts[team].workers[0], MINE_RULES.nativeWalk));
  const isNative = (mine: Patch, team: Team) => {
    const gap = rectGap(mine, baseRect(definition.teamStarts[team].base));
    return gap >= MINE_RULES.nativeGapMin && gap <= MINE_RULES.nativeGapMax
      && nativeWalk[team === 'blue' ? 0 : 1][mine.y * grid.width + mine.x] >= 0;
  };
  bands.forEach((band, bandIndex) => {
    // The first band belongs to blue, the last to red; its first mine is that side's native mine.
    const team: Team | null = bandIndex === 0 ? 'blue' : bandIndex === bands.length - 1 ? 'red' : null;
    for (let n = 0; n < band.count; n += 1) {
      let placed = false;
      if (team && n === 0) {
        // Every cell that fits, drawn from by the seed: it never fails while any place exists.
        const candidates: Patch[] = [];
        for (let y = MINE_RULES.edgeMargin; y <= definition.height - MINE_RULES.edgeMargin - 1; y += 1) {
          for (let x = band.from; x <= band.to; x += 1) {
            const mine: Patch = { terrain: 'mine', x, y, width: 1, height: 1, mirrorX: false };
            if (fits(mine) && isNative(mine, team)) candidates.push(mine);
          }
        }
        if (candidates.length > 0) {
          mines.push(candidates[between(0, candidates.length - 1)]);
          placed = true;
        }
      }
      for (let attempt = 0; attempt < 3000 && !placed; attempt += 1) {
        const mine: Patch = {
          terrain: 'mine', x: between(band.from, band.to),
          y: between(MINE_RULES.edgeMargin, definition.height - MINE_RULES.edgeMargin - 1),
          width: 1, height: 1, mirrorX: false,
        };
        if (fits(mine)) { mines.push(mine); placed = true; }
      }
      if (!placed) throw new Error(`No room for a mine between columns ${band.from} and ${band.to}`);
    }
  });
  return { ...definition, startPatches: mines };
}

/**
 * Adds a wood or stone patch near any base that has none within a walk. The patch only
 * covers open ground, never a clearing or the surroundings of a village.
 */
function guaranteeResources(definition: MapDefinition, seed: number): MapDefinition {
  const startPatches: Patch[] = [...definition.startPatches ?? []];
  const mines = startPatches.filter((patch) => patch.terrain === 'mine');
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
        const crowdsMine = mines.some((mine) => rectGap(patch, mine) < 3);
        if (nearVillage || inClearing || crowdsMine) continue;
        if (cellsInReach(new MapGrid({ ...definition, startPatches: [...startPatches, patch] })) < needed) continue;
        startPatches.push(patch);
        placed = true;
      }
      if (!placed) throw new Error(`No room for ${terrain} near the ${team} base`);
    }
  }
  return { ...definition, startPatches };
}

/**
 * The map of one match: the same seed always gives the same map. `water` forces one water
 * version; left out, the seed draws it. The terrain, mines and villages written in the file
 * belong to the fixed test scenario only.
 */
export function layoutForSeed(definition: MapDefinition, seed: number, water: WaterVariant = waterForSeed(seed)): MapDefinition {
  const terrain = withWater(definition, water);
  const picked = spawnIndices(seed);
  const blue = spawnPoint(terrain, 'blue', picked.blue);
  const red = spawnPoint(terrain, 'red', picked.red);
  const withBases: MapDefinition = {
    ...terrain,
    teamStarts: { blue: startFor('blue', blue), red: startFor('red', red) },
    clearings: [blue, red].map((base) => ({ ...baseRect(base), radius: SPAWN_RULES.clearingRadius })),
  };
  return guaranteeResources(placeMines(placeVillages(withBases, seed), seed), seed);
}
