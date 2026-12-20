import { describe, expect, it } from 'vitest';
import { STABLE_CANVAS } from './stableArt';
import { BUILDING_VISUALS } from './VisualRegistry';

describe('stable art', () => {
  it('is painted at the same proportions the stable is displayed at, so it is not stretched', () => {
    const visual = BUILDING_VISUALS.stable;
    expect(STABLE_CANVAS.width / STABLE_CANVAS.height).toBeCloseTo(visual.width / visual.height, 5);
  });
});
