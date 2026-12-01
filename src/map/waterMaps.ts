import data from '../../config/water-maps.v1.json';
import { SeededRng } from '../core/game/SeededRng';
import type { MapDefinition, Point } from './MapGrid';

/**
 * As versões de água das partidas: seis modelos com três versões cada. O arquivo é gerado por
 * `scripts/generate-water-maps.py`; cada versão traz a água e as manchas de floresta, pedra e
 * montanha já acomodadas em volta dela.
 */
export interface WaterVariant {
  /** Modelo (número) e versão (letra), como em `3C`. */
  id: string;
  name: string;
  /** Passagens desenhadas: largura em células e os dois pontos entre os quais foi medida. */
  passages: Array<{ width: number; from: Point; to: Point }>;
  /** Uma linha por altura do mapa: trechos de água como "10-24,90-101". */
  water: string[];
  terrain: MapDefinition['terrainPatches'];
}

export const WATER_VARIANTS = (data as unknown as { variants: WaterVariant[] }).variants;
export const WATER_FAMILIES = [...new Set(WATER_VARIANTS.map((variant) => variant.id[0]))];

export function waterVariant(id: string): WaterVariant | undefined {
  return WATER_VARIANTS.find((variant) => variant.id === id.toUpperCase());
}

/** Sorteia primeiro o modelo e depois a versão, para todos os modelos terem a mesma chance. */
export function waterForSeed(seed: number): WaterVariant {
  const rng = new SeededRng((Math.imul(seed ^ (seed >>> 14), 0x27d4eb2f) ^ 0xa9a1) >>> 0);
  rng.next();
  const family = WATER_FAMILIES[Math.floor(rng.next() * WATER_FAMILIES.length)];
  const versions = WATER_VARIANTS.filter((variant) => variant.id[0] === family);
  return versions[Math.floor(rng.next() * versions.length)];
}

const caches = new WeakMap<MapDefinition, Map<string, MapDefinition>>();

/**
 * O mapa do arquivo com o terreno de uma versão de água. Devolve sempre o mesmo objeto para a
 * mesma versão, porque as posições prontas das bases ficam guardadas por mapa.
 */
export function withWater(definition: MapDefinition, variant: WaterVariant): MapDefinition {
  let cache = caches.get(definition);
  if (!cache) caches.set(definition, cache = new Map());
  let map = cache.get(variant.id);
  if (!map) {
    cache.set(variant.id, map = { ...definition, terrainPatches: variant.terrain, water: variant.water, waterId: variant.id });
  }
  return map;
}
