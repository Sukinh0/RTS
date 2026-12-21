import { describe, expect, it } from 'vitest';
import {
  hasRaceVariant, isPuggnasKind, isRaffitzKind, isTenguiKind,
  paintPuggnas, paintRaffitz, paintTengui,
  PUGGNAS_KINDS, RAFFITZ_KINDS, TENGUI_KINDS,
} from './raceVariants';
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

  it('differentiates all 5 192px classes (including mounted knight) and lancer vs flag-bearing scout', () => {
    const regular192 = (['soldier', 'shieldbearer', 'knight', 'archer', 'worker'] as const).map((kind) => {
      const frame = frameWithHead(SIZE);
      expect(paintPuggnas(kind, frame)).toBe(true);
      return Buffer.from(frame.data).toString('base64');
    });
    expect(new Set(regular192).size).toBe(5);

    const lancerFrame = frameWithHead(LANCER_SIZE, false, true);
    const scoutFrame = frameWithHead(LANCER_SIZE, false, true);
    expect(paintPuggnas('lancer', lancerFrame)).toBe(true);
    expect(paintPuggnas('scout', scoutFrame)).toBe(true);
    expect(Buffer.from(lancerFrame.data).equals(Buffer.from(scoutFrame.data))).toBe(false);
  });

  it('animates the mounted knight warhorse stride across frames and adapts to Red team', () => {
    const blueF0 = frameWithHead(SIZE, false);
    const blueF2 = frameWithHead(SIZE, false);
    const redF0 = frameWithHead(SIZE, true);
    expect(paintPuggnas('knight', blueF0, 0)).toBe(true);
    expect(paintPuggnas('knight', blueF2, 2)).toBe(true);
    expect(paintPuggnas('knight', redF0, 0)).toBe(true);
    expect(Buffer.from(blueF0.data).equals(Buffer.from(blueF2.data))).toBe(false);
    expect(Buffer.from(blueF0.data).equals(Buffer.from(redF0.data))).toBe(false);
  });

  it('leaves a frame without a head anchor untouched', () => {
    const empty: PixelFrame = { data: new Uint8ClampedArray(SIZE * SIZE * 4), stride: SIZE, left: 0, size: SIZE };
    for (const kind of PUGGNAS_KINDS) {
      expect(paintPuggnas(kind, empty)).toBe(false);
    }
    expect(empty.data.every((value) => value === 0)).toBe(true);
  });
});
