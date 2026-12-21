import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOUCH, TouchGestures, type TouchHost, type TouchMode } from './TouchGestures';

function setup(mode: TouchMode = 'normal', sameKind = true, armed = false, ignoreTap = false) {
  const log: string[] = [];
  let clock = 0;
  const host: TouchHost = {
    mode: () => mode,
    boxArmed: () => armed,
    press: (x, y, b) => log.push(`press${b}@${x},${y}`),
    drag: (x, y, b) => log.push(`drag${b}@${x},${y}`),
    release: (x, y, b) => log.push(`release${b}@${x},${y}`),
    hover: (x, y) => log.push(`hover@${x},${y}`),
    abort: () => log.push('abort'),
    tapAt: (x, y) => (ignoreTap ? null : { button: 2, x, y }),
    selectSameKind: () => { log.push('sameKind'); return sameKind; },
    pinch: (scale) => log.push(`pinch ${scale}`),
  };
  return { log, touch: new TouchGestures(host, () => clock), tick: (ms: number) => { clock += ms; } };
}

describe('TouchGestures', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('turns a tap into the button the scene chooses', () => {
    const { touch, log } = setup();
    touch.down(1, 10, 10);
    touch.up(1, 10, 10);
    expect(log).toEqual(['press2@10,10', 'release2@10,10']);
  });

  it('does nothing when the scene ignores the tap', () => {
    const { touch, log } = setup('normal', true, false, true);
    touch.down(1, 3, 3);
    touch.up(1, 3, 3);
    expect(log).toEqual([]);
  });

  it('recovers from a finger whose lift never arrived', () => {
    const { touch, log } = setup();
    touch.down(1, 10, 10);
    touch.down(2, 40, 40);
    // The system cancelled both touches: no up events, the screen reports nothing down.
    touch.sync(new Set());
    expect(touch.fingerCount).toBe(0);
    touch.down(1, 50, 50);
    touch.up(1, 50, 50);
    expect(log).toEqual(['press2@50,50', 'release2@50,50']);
  });

  it('a single survivor of a pinch does not tap or pan', () => {
    const { touch, log } = setup();
    touch.down(1, 10, 10);
    touch.down(2, 40, 40);
    touch.sync(new Set([2]));
    touch.up(2, 40, 40);
    expect(log).toEqual([]);
  });

  it('pans on drag and never orders', () => {
    const { touch, log } = setup();
    touch.down(1, 0, 0);
    touch.move(1, 40, 0);
    touch.up(1, 40, 0);
    expect(log).toEqual(['press1@0,0', 'drag1@40,0', 'release1@40,0']);
  });

  it('draws a selection box after holding still', () => {
    const { touch, log } = setup();
    touch.down(1, 0, 0);
    vi.advanceTimersByTime(TOUCH.holdMs);
    touch.move(1, 50, 50);
    touch.up(1, 50, 50);
    expect(log).toEqual(['press0@0,0', 'drag0@50,50', 'release0@50,50']);
  });

  it('draws a box straight away while the box button is on', () => {
    const { touch, log } = setup('normal', true, true);
    touch.down(1, 0, 0);
    touch.move(1, 60, 60);
    touch.up(1, 60, 60);
    expect(log).toEqual(['press0@0,0', 'drag0@60,60', 'release0@60,60']);
  });

  it('selects the same kind on a double tap', () => {
    const { touch, log, tick } = setup();
    touch.down(1, 5, 5);
    touch.up(1, 5, 5);
    tick(100);
    touch.down(1, 5, 5);
    touch.up(1, 5, 5);
    expect(log).toEqual(['press2@5,5', 'release2@5,5', 'sameKind']);
  });

  it('pinches with two fingers and the one left behind does nothing', () => {
    const { touch, log } = setup();
    touch.down(1, 0, 0);
    touch.down(2, 100, 0);
    touch.move(2, 200, 0);
    touch.up(2, 200, 0);
    touch.move(1, 80, 80);
    touch.up(1, 80, 80);
    expect(log).toEqual(['pinch 2']);
  });

  it('drops a pan that turns into a pinch', () => {
    const { touch, log } = setup();
    touch.down(1, 0, 0);
    touch.move(1, 40, 0);
    touch.down(2, 100, 0);
    expect(log.at(-1)).toBe('abort');
  });

  it('moves the preview and places where the finger lifts', () => {
    const { touch, log } = setup('target');
    touch.down(1, 0, 0);
    touch.move(1, 30, 30);
    touch.up(1, 30, 30);
    expect(log).toEqual(['hover@0,0', 'hover@30,30', 'press0@30,30', 'release0@30,30']);
  });

  it('draws a barricade line by dragging', () => {
    const { touch, log } = setup('line');
    touch.down(1, 0, 0);
    touch.move(1, 30, 0);
    touch.up(1, 30, 0);
    expect(log).toEqual(['press0@0,0', 'drag0@30,0', 'release0@30,0']);
  });
});
