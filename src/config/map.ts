import map from '../../config/map-test-01.json';
import type { MapDefinition } from '../map/MapGrid';
import { layoutForSeed } from '../map/matchLayout';
import { waterVariant } from '../map/waterMaps';
import { practiceMap } from '../map/practiceMap';

/**
 * The map file. Its `teamStarts` are only the fixed test scenario: in a match the bases
 * are drawn by `matchMap`, so game code must read positions from the running match.
 */
export const MAP_DEFINITION = map as unknown as MapDefinition;

/** `fixed` keeps the scenario written in the file; tests of game mechanics use it. */
export const mapLayout: { mode: 'random' | 'fixed' | 'practice'; water?: string } = { mode: 'random' };

export function matchMap(seed: number): MapDefinition {
  if (mapLayout.mode === 'fixed') return MAP_DEFINITION;
  if (mapLayout.mode === 'practice') return practiceMap();
  // `water` forces one version, such as "3C"; an unknown or missing id leaves it to the seed.
  return layoutForSeed(MAP_DEFINITION, seed, mapLayout.water ? waterVariant(mapLayout.water) : undefined);
}
