import { describe, expect, it } from 'vitest';
import { colourRegions, paintUnitFrame, UNIQUE_KINDS, type PixelFrame } from './unitVariants';

const SKIN = [239, 225, 171] as const;
const SIZE = 192;

function frameWithFace(): PixelFrame {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 98; y < 111; y += 1) {
    for (let x = 97; x < 117; x += 1) data.set([...SKIN, 255], (y * SIZE + x) * 4);
  }
  return { data, stride: SIZE, left: 0, size: SIZE };
}

describe('unique unit art', () => {
  it('finds the face as one region', () => {
    expect(colourRegions(frameWithFace(), SKIN)).toEqual([{ left: 97, top: 98, right: 116, bottom: 110, area: 260 }]);
  });

  it('paints a different look for each unique unit', () => {
    const looks = UNIQUE_KINDS.map((kind) => {
      const frame = frameWithFace();
      expect(paintUnitFrame(kind, frame)).toBe(true);
      return Buffer.from(frame.data).toString('base64');
    });
    expect(new Set(looks).size).toBe(3);
  });

  it('leaves a frame without a recognisable head untouched', () => {
    const frame: PixelFrame = { data: new Uint8ClampedArray(SIZE * SIZE * 4), stride: SIZE, left: 0, size: SIZE };
    expect(paintUnitFrame('ambusher', frame)).toBe(false);
    expect(frame.data.every((value) => value === 0)).toBe(true);
  });
});
