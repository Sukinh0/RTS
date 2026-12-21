/**
 * Turns finger events into game gestures. It knows nothing about Phaser or the rules:
 * the scene says what each gesture does through `TouchHost`.
 */

/** `target`: a command waiting for a point. `line`: barricades, drawn by dragging. */
export type TouchMode = 'normal' | 'target' | 'line';
/** Same numbers as the mouse: 0 selects, 1 pans, 2 orders. */
export type TouchButton = 0 | 1 | 2;

export interface TouchHost {
  mode(): TouchMode;
  /** True while the box button is on: one finger draws the box without holding first. */
  boxArmed(): boolean;
  press(x: number, y: number, button: TouchButton): void;
  drag(x: number, y: number, button: TouchButton): void;
  release(x: number, y: number, button: TouchButton): void;
  /** Moves the placement preview without pressing anything. */
  hover(x: number, y: number): void;
  /** Drops a press that turned into a pinch. */
  abort(): void;
  /** What a tap means here (select or order) and where it lands, which may snap to a small target. */
  tapAt(x: number, y: number): { button: 0 | 2; x: number; y: number } | null;
  /** Double tap: true when it selected every unit of the tapped kind. */
  selectSameKind(x: number, y: number): boolean;
  pinch(scale: number, fromX: number, fromY: number, toX: number, toY: number): void;
}

export const TOUCH = { slop: 12, holdMs: 350, doubleTapMs: 300, doubleTapDistance: 32 } as const;

type State = 'idle' | 'waiting' | 'pan' | 'box' | 'target' | 'line' | 'pinch' | 'done';
interface Point { x: number; y: number }

export class TouchGestures {
  private readonly fingers = new Map<number, Point>();
  private state: State = 'idle';
  private start: Point = { x: 0, y: 0 };
  private lastTap: (Point & { at: number }) | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly host: TouchHost, private readonly now: () => number = () => performance.now()) {}

  down(id: number, x: number, y: number): void {
    this.fingers.set(id, { x, y });
    if (this.fingers.size === 2) {
      this.stopHold();
      if (this.state === 'pan' || this.state === 'box' || this.state === 'line') this.host.abort();
      this.state = 'pinch';
      return;
    }
    if (this.fingers.size > 2) return;
    this.start = { x, y };
    const mode = this.host.mode();
    if (mode === 'line') {
      this.state = 'line';
      this.host.press(x, y, 0);
    } else if (mode === 'target') {
      this.state = 'target';
      this.host.hover(x, y);
    } else if (this.host.boxArmed()) {
      this.state = 'box';
      this.host.press(x, y, 0);
    } else {
      this.state = 'waiting';
      this.holdTimer = setTimeout(() => {
        if (this.state !== 'waiting') return;
        this.state = 'box';
        this.host.press(this.start.x, this.start.y, 0);
      }, TOUCH.holdMs);
    }
  }

  move(id: number, x: number, y: number): void {
    const previous = this.fingers.get(id);
    if (!previous) return;
    if (this.state === 'pinch') {
      const [a, b] = [...this.fingers.keys()];
      if (id !== a && id !== b) return;
      const other = this.fingers.get(id === a ? b : a);
      this.fingers.set(id, { x, y });
      if (!other) return;
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(x - other.x, y - other.y);
      this.host.pinch(before > 0 ? after / before : 1,
        (previous.x + other.x) / 2, (previous.y + other.y) / 2, (x + other.x) / 2, (y + other.y) / 2);
      return;
    }
    this.fingers.set(id, { x, y });
    if (this.state === 'waiting') {
      if (Math.hypot(x - this.start.x, y - this.start.y) <= TOUCH.slop) return;
      this.stopHold();
      this.state = 'pan';
      this.host.press(this.start.x, this.start.y, 1);
    }
    if (this.state === 'pan') this.host.drag(x, y, 1);
    else if (this.state === 'box' || this.state === 'line') this.host.drag(x, y, 0);
    else if (this.state === 'target') this.host.hover(x, y);
  }

  up(id: number, x: number, y: number): void {
    if (!this.fingers.delete(id)) return;
    this.stopHold();
    const state = this.state;
    // After a pinch the finger left on the screen must not turn into a tap or a drag.
    this.state = this.fingers.size === 0 ? 'idle' : 'done';
    if (state === 'waiting') this.tap(x, y);
    else if (state === 'pan') this.host.release(x, y, 1);
    else if (state === 'box' || state === 'line') this.host.release(x, y, 0);
    else if (state === 'target') {
      this.host.press(x, y, 0);
      this.host.release(x, y, 0);
    }
  }

  /** How many fingers it believes are on the screen. */
  get fingerCount(): number { return this.fingers.size; }

  /**
   * Forgets every finger. iOS cancels touches (edge swipes, notifications, system gestures)
   * without a lift event, and a finger that never lifts would turn every later single touch
   * into half a pinch: the camera zooms and nothing can be selected.
   */
  reset(): void {
    this.stopHold();
    if (this.state === 'pan' || this.state === 'box' || this.state === 'line') this.host.abort();
    this.fingers.clear();
    this.state = 'idle';
  }

  /** Drops the fingers the screen no longer reports as down. */
  sync(activeIds: ReadonlySet<number>): void {
    if (this.fingers.size === 0) return;
    for (const id of [...this.fingers.keys()]) if (!activeIds.has(id)) this.fingers.delete(id);
    if (this.fingers.size === 0) this.reset();
    else if (this.fingers.size === 1 && this.state === 'pinch') this.state = 'done';
  }

  dispose(): void {
    this.stopHold();
    this.fingers.clear();
    this.state = 'idle';
  }

  private tap(x: number, y: number): void {
    const at = this.now();
    const last = this.lastTap;
    const double = last !== null && at - last.at <= TOUCH.doubleTapMs
      && Math.hypot(x - last.x, y - last.y) <= TOUCH.doubleTapDistance;
    this.lastTap = double ? null : { x, y, at };
    if (double && this.host.selectSameKind(x, y)) return;
    const hit = this.host.tapAt(x, y);
    if (!hit) return;
    this.host.press(hit.x, hit.y, hit.button);
    this.host.release(hit.x, hit.y, hit.button);
  }

  private stopHold(): void {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }
}
