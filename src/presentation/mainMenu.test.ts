import { describe, expect, it } from 'vitest';
import { RACES } from '../core/races/races';
import { RACE_STORIES } from './mainMenu';
import { RACE_EMBLEMS } from './raceEmblems';

describe('main menu', () => {
  it('has a story and an emblem for every race', () => {
    for (const race of RACES) {
      expect(RACE_STORIES[race].story.length).toBeGreaterThan(40);
      expect(RACE_EMBLEMS[race]).toMatch(/^<svg .*<\/svg>$/);
    }
  });

  it('tells the Puggnas divine origin as a claim', () => {
    expect(RACE_STORIES.puggnas.story).toMatch(/^Dizem-se/);
  });
});
