import { describe, expect, it } from 'vitest';
import { pausedSpeed } from './pauseMenu';

describe('pausedSpeed', () => {
  it('stops the game and remembers the speed', () => {
    expect(pausedSpeed(2)).toEqual({ paused: 0, restore: 2 });
  });
  it('never restores to zero', () => {
    expect(pausedSpeed(0).restore).toBe(1);
  });
});
