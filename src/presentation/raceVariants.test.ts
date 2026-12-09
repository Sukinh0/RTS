import { describe, expect, it } from 'vitest';
import { isRaffitzKind, paintRaffitz, RAFFITZ_KINDS } from './raceVariants';
import type { PixelFrame } from './unitVariants';

const SKIN = [239, 225, 171] as const;
const SIZE = 192;

function frameWithHelmet(): PixelFrame {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 70; y < 105; y += 1) {
    for (let x = 85; x < 111; x += 1) data.set([...SKIN, 255], (y * SIZE + x) * 4);
  }
  return { data, stride: SIZE, left: 0, size: SIZE };
}

describe('Raffitz troop art', () => {
  it('covers the four common troops', () => {
    expect([...RAFFITZ_KINDS].sort()).toEqual(['archer', 'scout', 'shieldbearer', 'soldier']);
    expect(isRaffitzKind('soldier')).toBe(true);
    expect(isRaffitzKind('ambusher')).toBe(false);
  });

  it('paints a distinct look for each troop', () => {
    const looks = RAFFITZ_KINDS.map((kind) => {
      const frame = frameWithHelmet();
      expect(paintRaffitz(kind, frame)).toBe(true);
      return Buffer.from(frame.data).toString('base64');
    });
    expect(new Set(looks).size).toBeGreaterThanOrEqual(2);
  });

  it('leaves a frame without a head untouched', () => {
    const frame: PixelFrame = { data: new Uint8ClampedArray(SIZE * SIZE * 4), stride: SIZE, left: 0, size: SIZE };
    expect(paintRaffitz('soldier', frame)).toBe(false);
    expect(frame.data.every((value) => value === 0)).toBe(true);
  });
});
