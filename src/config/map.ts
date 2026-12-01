import map from '../../config/map-test-01.json';
import type { MapDefinition } from '../map/MapGrid';
import { layoutForSeed } from '../map/matchLayout';

/**
 * The map file. Its `teamStarts` are only the fixed test scenario: in a match the bases
 * are drawn by `matchMap`, so game code must read positions from the running match.
 */
export const MAP_DEFINITION = map as unknown as MapDefinition;

/** `fixed` keeps the scenario written in the file; tests of game mechanics use it. */
export const mapLayout: { mode: 'random' | 'fixed' } = { mode: 'random' };

export function matchMap(seed: number): MapDefinition {
  return mapLayout.mode === 'fixed' ? MAP_DEFINITION : layoutForSeed(MAP_DEFINITION, seed);
}
