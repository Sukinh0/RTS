import { BALANCE } from '../config/balance';
import type { MapDefinition, Point } from './MapGrid';
import { startFor } from './matchLayout';

/**
 * The map of the guided practice: a small island (about 34 by 26 cells) inside the usual grid,
 * surrounded by water, with a forest, two gold mines and a stone deposit next to the player's
 * base and nothing else, so that everything the player needs is in view. No villages. The enemy
 * base is out at sea, where the camera never goes.
 */
export const PRACTICE_AREA = { x0: 8, y0: 8, x1: 41, y1: 33 } as const;

export const PRACTICE_BASES: Record<'blue' | 'red', Point> = { blue: [11, 18], red: [100, 100] };

/** Where the practice enemies appear: open ground in front of the base, in sight of it. */
export const PRACTICE_FOES: readonly Point[] = [[25, 19], [25, 22]];
/** Where the reinforcements appear, beside the base. */
export const PRACTICE_ALLIES: readonly Point[] = [[17, 21], [17, 23]];

export function practiceMap(): MapDefinition {
  const { x0, y0, x1, y1 } = PRACTICE_AREA;
  const sea = `0-${BALANCE.map.width - 1}`;
  const [redX, redY] = PRACTICE_BASES.red;
  const water = Array.from({ length: BALANCE.map.height }, (_, y) => {
    if (y >= y0 && y <= y1) return `0-${x0 - 1},${x1 + 1}-${BALANCE.map.width - 1}`;
    // A speck of land far out at sea for the enemy base, which nobody ever reaches.
    if (Math.abs(y - redY) <= 6) return `0-${redX - 8},${redX + 8}-${BALANCE.map.width - 1}`;
    return sea;
  });
  const patch = (terrain: 'forest' | 'mine' | 'stone', x: number, y: number, width: number, height: number) =>
    ({ terrain, x, y, width, height, mirrorX: false } as const);
  return {
    id: 'PRACTICE_ISLAND',
    width: BALANCE.map.width,
    height: BALANCE.map.height,
    teamStarts: { blue: startFor('blue', PRACTICE_BASES.blue), red: startFor('red', PRACTICE_BASES.red) },
    terrainPatches: [
      patch('forest', 13, 9, 9, 6),
      patch('mine', 12, 28, 1, 1),
      patch('mine', 15, 29, 1, 1),
      patch('stone', 21, 28, 3, 2),
    ],
    clearings: [
      { x: PRACTICE_BASES.blue[0], y: PRACTICE_BASES.blue[1], width: BALANCE.buildings.base.width, height: BALANCE.buildings.base.height, radius: 4 },
      { x: PRACTICE_BASES.red[0], y: PRACTICE_BASES.red[1], width: BALANCE.buildings.base.width, height: BALANCE.buildings.base.height, radius: 4 },
    ],
    water,
  };
}
