/** Adaptive frame-rate cap for the presentation layer.
 *
 * The simulation runs at a fixed 30 ticks/s regardless of how often the screen is
 * drawn, so drawing faster than needed only burns GPU/CPU (and heats phones). The
 * governor picks a render rate from recent activity: full rate while something is
 * moving or the player interacts, a lower rate while the picture is nearly static.
 */
export interface FrameGovernorOptions {
  /** Target FPS while the player interacts or the scene animates. */
  activeFps: number;
  /** Target FPS once the scene has been calm for `graceMs`. */
  idleFps: number;
  /** How long activity keeps the active rate after the last activity signal. */
  graceMs?: number;
}

export class FrameGovernor {
  private lastActivityMs = Number.NEGATIVE_INFINITY;
  private readonly graceMs: number;

  constructor(private readonly options: FrameGovernorOptions) {
    this.graceMs = options.graceMs ?? 900;
  }

  /** Marks activity (input, motion, camera or visible effects) at `nowMs`. */
  poke(nowMs: number): void {
    this.lastActivityMs = nowMs;
  }

  /** Render rate to use at `nowMs`. */
  targetFps(nowMs: number): number {
    return nowMs - this.lastActivityMs <= this.graceMs ? this.options.activeFps : this.options.idleFps;
  }
}

export interface FrameCapPolicy {
  activeFps: number;
  idleFps: number;
  /** True when the cap was forced from the URL and must not vary. */
  forced: boolean;
}

/** Chooses caps for the device: phones/tablets (coarse pointer) get the cooler profile. */
export function frameCapPolicy(search: string, coarsePointer: boolean): FrameCapPolicy {
  const forced = Number(new URLSearchParams(search).get('fps'));
  if (Number.isFinite(forced) && forced >= 10 && forced <= 240) {
    return { activeFps: forced, idleFps: forced, forced: true };
  }
  return coarsePointer
    ? { activeFps: 30, idleFps: 15, forced: false }
    : { activeFps: 60, idleFps: 30, forced: false };
}

/** Applies a render-rate cap to a running Phaser TimeStep (the game must start with fps.limit set). */
export function applyFrameCap(loop: { fpsLimit: number; hasFpsLimit: boolean; _limitRate: number }, fps: number): void {
  if (loop.fpsLimit === fps) return;
  loop.fpsLimit = fps;
  loop.hasFpsLimit = true;
  // Slightly under the period so requestAnimationFrame jitter never skips a whole extra frame.
  loop._limitRate = Math.max(0, 1000 / fps - 2);
}
