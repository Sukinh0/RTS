import { describe, expect, it } from 'vitest';
import { applyFrameCap, FrameGovernor, frameCapPolicy } from './frameGovernor';

describe('FrameGovernor', () => {
  it('uses the active rate during and shortly after activity, then drops to idle', () => {
    const governor = new FrameGovernor({ activeFps: 30, idleFps: 15, graceMs: 500 });
    expect(governor.targetFps(0)).toBe(15);
    governor.poke(1000);
    expect(governor.targetFps(1400)).toBe(30);
    expect(governor.targetFps(1501)).toBe(15);
  });
});

describe('frameCapPolicy', () => {
  it('is cooler on touch devices and honors a forced ?fps value', () => {
    expect(frameCapPolicy('', true)).toEqual({ activeFps: 30, idleFps: 15, forced: false });
    expect(frameCapPolicy('', false)).toEqual({ activeFps: 60, idleFps: 30, forced: false });
    expect(frameCapPolicy('?fps=45', true)).toEqual({ activeFps: 45, idleFps: 45, forced: true });
    expect(frameCapPolicy('?fps=abc', false).forced).toBe(false);
  });
});

describe('applyFrameCap', () => {
  it('updates the limiter fields only when the rate changes', () => {
    const loop = { fpsLimit: 0, hasFpsLimit: false, _limitRate: 0 };
    applyFrameCap(loop, 30);
    expect(loop.hasFpsLimit).toBe(true);
    expect(loop._limitRate).toBeCloseTo(1000 / 30 - 2);
    const rate = loop._limitRate;
    applyFrameCap(loop, 30);
    expect(loop._limitRate).toBe(rate);
  });
});
