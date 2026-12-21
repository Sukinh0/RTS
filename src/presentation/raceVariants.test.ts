import { describe, expect, it } from 'vitest';
import {
  hasRaceVariant, isPuggnasKind, isRaffitzKind, isTenguiKind,
  paintPuggnas, paintRaffitz, paintTengui,
  PUGGNAS_KINDS, RAFFITZ_KINDS, TENGUI_KINDS,
} from './raceVariants';
import { PUGGNAS_PALETTE_CHARS, PUGGNAS_SPRITES } from './puggnasSpriteData';
import type { PixelFrame } from './unitVariants';

const SKIN = [239, 225, 171] as const;
const RED_CLOTH = [231, 97, 97] as const;
const YELLOW_GEAR = [213, 204, 69] as const;
const SIZE = 192;
const LANCER_SIZE = 320;

function frameWithHead(size = SIZE, redTeam = false, withUpperPole = false): PixelFrame {
  const data = new Uint8ClampedArray(size * size * 4);
  const hx0 = size === LANCER_SIZE ? 155 : 85;
  const hx1 = size === LANCER_SIZE ? 176 : 111;
  const hy0 = size === LANCER_SIZE ? 156 : 70;
  const hy1 = size === LANCER_SIZE ? 170 : 105;
  for (let y = hy0; y < hy1; y += 1) {
    for (let x = hx0; x < hx1; x += 1) data.set([...SKIN, 255], (y * size + x) * 4);
  }
  if (redTeam) {
    for (let y = hy1 + 2; y < hy1 + 10; y += 1) {
      for (let x = hx0; x < hx0 + 10; x += 1) data.set([...RED_CLOTH, 255], (y * size + x) * 4);
    }
  }
  if (withUpperPole) {
    for (let y = 70; y < hy0 - 20; y += 1) {
      for (let x = 130; x < 135; x += 1) data.set([...YELLOW_GEAR, 255], (y * size + x) * 4);
    }
  }
  return { data, stride: size, left: 0, size };
}

describe('Raffitz troop art', () => {
  it('covers the four common troops', () => {
    expect([...RAFFITZ_KINDS].sort()).toEqual(['archer', 'scout', 'shieldbearer', 'soldier']);
    expect(isRaffitzKind('soldier')).toBe(true);
    expect(isRaffitzKind('ambusher')).toBe(false);
  });

  it('paints a distinct look for each troop', () => {
    const looks = RAFFITZ_KINDS.map((kind) => {
      const frame = frameWithHead();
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

describe('Tengui troop art', () => {
  it('covers all seven regular Tengui units and excludes unique hypnotist', () => {
    expect([...TENGUI_KINDS].sort()).toEqual([
      'archer', 'knight', 'lancer', 'scout', 'shieldbearer', 'soldier', 'worker',
    ]);
    for (const kind of TENGUI_KINDS) {
      expect(isTenguiKind(kind)).toBe(true);
      expect(hasRaceVariant('tengui', kind)).toBe(true);
    }
    expect(isTenguiKind('hypnotist')).toBe(false);
    expect(hasRaceVariant('tengui', 'hypnotist')).toBe(false);
    expect(hasRaceVariant(null, 'soldier')).toBe(false);
  });

  it('differentiates soldier, shieldbearer, knight, archer, worker, and lancer vs flag-bearing scout', () => {
    const regular192 = (['soldier', 'shieldbearer', 'knight', 'archer', 'worker'] as const).map((kind) => {
      const frame = frameWithHead(SIZE);
      expect(paintTengui(kind, frame)).toBe(true);
      return Buffer.from(frame.data).toString('base64');
    });
    expect(new Set(regular192).size).toBe(5);

    const lancerFrame = frameWithHead(LANCER_SIZE, false, true);
    const scoutFrame = frameWithHead(LANCER_SIZE, false, true);
    expect(paintTengui('lancer', lancerFrame)).toBe(true);
    expect(paintTengui('scout', scoutFrame)).toBe(true);
    expect(Buffer.from(lancerFrame.data).equals(Buffer.from(scoutFrame.data))).toBe(false);
  });

  it('adapts mantle and banner colours to the Red team palette', () => {
    const blueScout = frameWithHead(LANCER_SIZE, false, true);
    const redScout = frameWithHead(LANCER_SIZE, true, true);
    expect(paintTengui('scout', blueScout)).toBe(true);
    expect(paintTengui('scout', redScout)).toBe(true);
    expect(Buffer.from(blueScout.data).equals(Buffer.from(redScout.data))).toBe(false);
  });

  it('leaves a frame without a head anchor untouched', () => {
    const empty: PixelFrame = { data: new Uint8ClampedArray(SIZE * SIZE * 4), stride: SIZE, left: 0, size: SIZE };
    for (const kind of TENGUI_KINDS) {
      expect(paintTengui(kind, empty)).toBe(false);
    }
    expect(empty.data.every((value) => value === 0)).toBe(true);
  });
});

describe('Puggnas troop art', () => {
  it('covers all seven regular Puggnas units including mounted knight and excludes strategist', () => {
    expect([...PUGGNAS_KINDS].sort()).toEqual([
      'archer', 'knight', 'lancer', 'scout', 'shieldbearer', 'soldier', 'worker',
    ]);
    for (const kind of PUGGNAS_KINDS) {
      expect(isPuggnasKind(kind)).toBe(true);
      expect(hasRaceVariant('puggnas', kind)).toBe(true);
    }
    expect(isPuggnasKind('strategist')).toBe(false);
    expect(hasRaceVariant('puggnas', 'strategist')).toBe(false);
  });

  it('differentiates all 5 192px classes and lancer vs flag-bearing scout, across idle/move/attack', () => {
    const regular192 = (['soldier', 'shieldbearer', 'knight', 'archer', 'worker'] as const).map((kind) => {
      const frame = frameWithHead(SIZE);
      expect(paintPuggnas(kind, frame, 'idle')).toBe(true);
      return Buffer.from(frame.data).toString('base64');
    });
    expect(new Set(regular192).size).toBe(5);

    const lancerIdle = frameWithHead(LANCER_SIZE, false, true);
    const scoutIdle = frameWithHead(LANCER_SIZE, false, true);
    const soldierMove = frameWithHead(SIZE);
    const soldierAtk = frameWithHead(SIZE);
    expect(paintPuggnas('lancer', lancerIdle, 'idle')).toBe(true);
    expect(paintPuggnas('scout', scoutIdle, 'idle')).toBe(true);
    expect(paintPuggnas('soldier', soldierMove, 'move')).toBe(true);
    expect(paintPuggnas('soldier', soldierAtk, 'attack')).toBe(true);
    expect(Buffer.from(lancerIdle.data).equals(Buffer.from(scoutIdle.data))).toBe(false);
    expect(Buffer.from(soldierMove.data).equals(Buffer.from(soldierAtk.data))).toBe(false);
  });

  it('adapts to Blue and Red teams and leaves an empty frame untouched', () => {
    const blueKnight = frameWithHead(SIZE, false);
    const redKnight = frameWithHead(SIZE, true);
    expect(paintPuggnas('knight', blueKnight, 'move', 1)).toBe(true);
    expect(paintPuggnas('knight', redKnight, 'move', 1)).toBe(true);
    expect(Buffer.from(blueKnight.data).equals(Buffer.from(redKnight.data))).toBe(false);

    const empty: PixelFrame = { data: new Uint8ClampedArray(SIZE * SIZE * 4), stride: SIZE, left: 0, size: SIZE };
    for (const kind of PUGGNAS_KINDS) {
      expect(paintPuggnas(kind, empty, 'idle')).toBe(false);
    }
    expect(empty.data.every((value) => value === 0)).toBe(true);
  });

  it('has unambiguous RLE palette chars and exact w*h pixel count for all 42 entries', () => {
    expect(PUGGNAS_PALETTE_CHARS).not.toMatch(/[0-9~.]/);
    const entries = Object.entries(PUGGNAS_SPRITES);
    expect(entries).toHaveLength(42);
    for (const [key, entry] of entries) {
      let cursor = 0;
      let i = 0;
      while (i < entry.rle.length) {
        let count = 1;
        if (entry.rle[i] === '~') {
          i += 1;
          let num = 0;
          while (i < entry.rle.length && entry.rle[i] >= '0' && entry.rle[i] <= '9') {
            num = num * 10 + Number(entry.rle[i]);
            i += 1;
          }
          count = num;
        }
        i += 1;
        cursor += count;
      }
      expect(cursor, key).toBe(entry.w * entry.h);
      expect(i, key).toBe(entry.rle.length);
    }
  });
});
