import { describe, expect, it } from 'vitest';
import type { BuildingEntity } from '../entities/EntityStore';
import type { VillageState } from '../systems/VillageSystem';
import { pickVillage, stagingPoint, villageChoiceFor } from './villageTactics';

function village(id: string, x: number, y: number, team: BuildingEntity['team'], tier: 'near' | 'center', near: 'blue' | 'red' | null, choice: VillageState['choice'] = null) {
  const entity = { id, x, y, width: 4, height: 4, team } as BuildingEntity;
  const state = { id, tier, near, choice, pending: null, firstChoice: {}, levy: new Set(), nextIncomeTick: 0, nextLevyTick: 0 } as VillageState;
  return { entity, state };
}

const world = [
  village('blue-near', 49, 68, 'neutral', 'near', 'blue'),
  village('red-near', 147, 68, 'neutral', 'near', 'red'),
  village('middle', 98, 140, 'neutral', 'center', null),
];

describe('village tactics', () => {
  it('goes for the village on its own side first', () => {
    expect(pickVillage(world, 'blue', [30, 100], 5)?.id).toBe('blue-near');
    expect(pickVillage(world, 'red', [170, 100], 5)?.id).toBe('red-near');
  });

  it('needs a bigger group for the middle than for its own side', () => {
    const rest = world.filter(({ entity }) => entity.id === 'middle');
    expect(pickVillage(rest, 'blue', [30, 100], 6)).toBeNull();
    expect(pickVillage(rest, 'blue', [30, 100], 8)?.id).toBe('middle');
  });

  it('leaves the enemy-held village for a big group, and never takes its own', () => {
    const held = [village('blue-near', 49, 68, 'red', 'near', 'blue', 'ally'), village('mine', 60, 60, 'blue', 'near', 'blue', 'ally')];
    expect(pickVillage(held, 'blue', [30, 100], 6)).toBeNull();
    expect(pickVillage(held, 'blue', [30, 100], 8)?.id).toBe('blue-near');
  });

  it('allies the first village, then colonizes the next, then allies again', () => {
    const mine = (id: string, choice: VillageState['choice']) => village(id, 0, 0, 'blue', 'near', 'blue', choice);
    expect(villageChoiceFor('blue', [])).toBe('ally');
    expect(villageChoiceFor('blue', [mine('a', 'ally')])).toBe('colonize');
    expect(villageChoiceFor('blue', [mine('a', 'ally'), mine('b', 'colonize')])).toBe('ally');
  });

  it('stages the group outside the village, on the side of home', () => {
    const [x, y] = stagingPoint(world[0].entity, [30, 100], 7);
    expect(Math.hypot(x - 50.5, y - 69.5)).toBeCloseTo(7, 0);
    expect(x).toBeLessThan(50.5);
    expect(y).toBeGreaterThan(69.5);
  });
});
