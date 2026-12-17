import { describe, expect, it } from 'vitest';
import { shouldOfferTutorial, tutorialSlides } from './tutorial';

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

describe('the cards', () => {
  const labels = (coarse: boolean) => tutorialSlides(coarse).flatMap((slide) => slide.rows.flat())
    .filter((item): item is Exclude<typeof item, string> => typeof item !== 'string');

  it('are few, and each has pictures and only a short caption', () => {
    const slides = tutorialSlides(false);
    expect(slides.length).toBeLessThanOrEqual(6);
    for (const slide of slides) {
      expect(slide.title.length).toBeGreaterThan(0);
      expect(slide.rows.flat().length).toBeGreaterThanOrEqual(2);
      expect(slide.caption.length).toBeLessThanOrEqual(70);
      for (const item of slide.rows.flat()) {
        if (typeof item === 'string') continue;
        expect(item.label.length).toBeLessThanOrEqual(30);
        expect(Boolean(item.art || item.key || item.mouse || item.tap)).toBe(true);
      }
    }
  });

  it('show taps on a phone and keys and the mouse on a computer', () => {
    expect(labels(true).some((item) => item.tap)).toBe(true);
    expect(labels(true).some((item) => item.mouse || item.key)).toBe(false);
    expect(labels(false).some((item) => item.mouse)).toBe(true);
    expect(labels(false).some((item) => item.key === 'WASD')).toBe(true);
    expect(labels(false).some((item) => item.tap)).toBe(false);
  });
});
