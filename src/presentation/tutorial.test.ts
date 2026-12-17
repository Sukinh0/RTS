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
  it('are short and each has a title and a text', () => {
    const slides = tutorialSlides(false);
    expect(slides.length).toBeLessThanOrEqual(6);
    for (const slide of slides) {
      expect(slide.title.length).toBeGreaterThan(0);
      expect(slide.text.length).toBeGreaterThan(20);
    }
  });

  it('talk about taps on a phone and keys on a computer', () => {
    const phone = tutorialSlides(true).map((slide) => slide.text).join(' ');
    const computer = tutorialSlides(false).map((slide) => slide.text).join(' ');
    expect(phone).toContain('Toque');
    expect(phone).not.toContain('botão direito');
    expect(computer).toContain('botão direito');
    expect(computer).toContain('WASD');
  });
});
