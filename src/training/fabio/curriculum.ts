import type { SeededRng } from '../../core/game/SeededRng';
import { summarizeSeed, type MapKind } from './mapSummary';

/** Benchmark seeds start here and are never trained on. */
export const BENCHMARK_SEED = 900_000;
export const MAP_KINDS: readonly MapKind[] = ['aberto', 'gargalo', 'agua'];
const kindCache = new Map<number, MapKind>();

export function kindOfSeed(seed: number): MapKind {
  let kind = kindCache.get(seed);
  if (!kind) {
    kind = summarizeSeed(seed).kind;
    if (kindCache.size > 5000) kindCache.clear();
    kindCache.set(seed, kind);
  }
  return kind;
}

/**
 * Training seeds in balanced lots: as many open maps, bottlenecks and water maps as
 * `count` allows, instead of whatever the dice give. Never touches the benchmark seeds.
 * If a kind does not come up (a fixed map, say), the rest is filled with what was drawn.
 */
export function curriculumSeeds(rng: SeededRng, count: number): number[] {
  const wanted = Math.max(1, Math.ceil(count / MAP_KINDS.length));
  const lots = new Map<MapKind, number[]>(MAP_KINDS.map((kind) => [kind, []]));
  const spare: number[] = [];
  for (let draws = 0; draws < count * 4; draws += 1) {
    const seed = Math.floor(rng.next() * BENCHMARK_SEED);
    const lot = lots.get(kindOfSeed(seed))!;
    if (lot.length < wanted) lot.push(seed); else spare.push(seed);
    if (MAP_KINDS.every((kind) => lots.get(kind)!.length >= wanted)) break;
  }
  const picked: number[] = [];
  for (let round = 0; picked.length < count && round < wanted; round += 1) {
    for (const kind of MAP_KINDS) {
      const seed = lots.get(kind)![round];
      if (seed !== undefined && picked.length < count) picked.push(seed);
    }
  }
  for (const seed of spare) if (picked.length < count) picked.push(seed);
  while (picked.length < count) picked.push(Math.floor(rng.next() * BENCHMARK_SEED));
  return picked;
}
