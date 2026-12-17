import { describe, expect, it } from 'vitest';
import { shouldOfferTutorial } from './tutorial';

describe('when the tutorial is offered', () => {
  it('asks a person who has not opted out', () => {
    expect(shouldOfferTutorial('', false, false)).toBe(true);
  });

  it('stays quiet once the player chose not to see it again', () => {
    expect(shouldOfferTutorial('', false, true)).toBe(false);
  });

  it('leaves automated browser runs alone', () => {
    expect(shouldOfferTutorial('', true, false)).toBe(false);
  });

  it('can be forced on or off from the address', () => {
    expect(shouldOfferTutorial('?tutorial=1', true, true)).toBe(true);
    expect(shouldOfferTutorial('?tutorial=0', false, false)).toBe(false);
  });
});
