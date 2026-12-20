import { describe, expect, it } from 'vitest';
import { LOOKOUT_CANVAS } from './lookoutArt';
import { BUILDING_VISUALS } from './VisualRegistry';

describe('lookout art', () => {
  it('is painted at the same proportions the lookout is displayed at, so it is not stretched', () => {
    const visual = BUILDING_VISUALS.lookout;
    expect(LOOKOUT_CANVAS.width / LOOKOUT_CANVAS.height).toBeCloseTo(visual.width / visual.height, 5);
  });
});
