import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import { applyOrder, type GroupResult, type PlayerOrder } from '../commands/PlayerOrder';
import type { CommandResult } from '../commands/MoveCommand';
import type { Simulation } from '../game/Simulation';
import { stateHash } from './stateHash';

/** What the two machines say to each other once the match is running. */
export type LockstepMessage =
  | { type: 'turn'; tick: number; orders: PlayerOrder[] }
  | { type: 'hash'; tick: number; hash: string };

/** One side's orders up to a tick; ticks without orders are left out. */
export interface TurnLog {
  upTo: number;
  turns: [number, PlayerOrder[]][];
}

/** All it takes to play the match again from the start, as seen by the side that wrote it. */
export interface MatchHistory {
  mine: TurnLog;
  theirs: TurnLog;
  check: { tick: number; hash: string } | null;
}

export interface LockstepOptions {
  /** How many ticks ahead an order runs: the time it has to reach the other side. */
  delay?: number;
  hashEvery?: number;
  /** The outcome of one of this side's own orders, once it has run. */
  onApplied?: (order: PlayerOrder, result: CommandResult | GroupResult[]) => void;
  onDesync?: (tick: number) => void;
  /** An order the game could not carry out. It fails the same way on both sides. */
  onError?: (error: unknown, order: PlayerOrder) => void;
}

export const INPUT_DELAY_TICKS = 4;

/**
 * Keeps two copies of a match in step. Each side sends, for every tick, the orders that will run
 * on it (usually none); a tick only runs once the orders of both sides for it are known.
 */
export class Lockstep {
  private readonly delay: number;
  private readonly hashEvery: number;
  private queued: PlayerOrder[] = [];
  // Kept for the whole match: a player who reloads the page gets them back.
  private readonly local = new Map<number, PlayerOrder[]>();
  private readonly remote = new Map<number, PlayerOrder[]>();
  private sentUpTo: number;
  private heardUpTo: number;
  private replayUntil = -1;
  private lastCheck: MatchHistory['check'] = null;
  private readonly localHashes = new Map<number, string>();
  private readonly remoteHashes = new Map<number, string>();
  desynced = false;

  constructor(
    private readonly simulation: Simulation,
    private readonly side: Team,
    private readonly send: (message: LockstepMessage) => void,
    private readonly options: LockstepOptions = {},
  ) {
    this.delay = options.delay ?? INPUT_DELAY_TICKS;
    this.hashEvery = options.hashEvery ?? 30;
    // Nobody can give an order for the first ticks: they would have had to be sent before the start.
    this.sentUpTo = this.delay - 1;
    this.heardUpTo = this.delay - 1;
  }

  queue(order: PlayerOrder): void {
    this.queued.push(order);
  }

  receive(message: LockstepMessage): void {
    if (message.type === 'turn') {
      // Only the next one counts: after a lost connection the missing ones are sent again, in order.
      if (message.tick !== this.heardUpTo + 1) return;
      this.heardUpTo = message.tick;
      // The other side only ever gives orders in its own name.
      const orders = message.orders.filter((order) => order.team !== this.side);
      if (orders.length > 0) this.remote.set(message.tick, orders);
    } else {
      this.remoteHashes.set(message.tick, message.hash);
      this.compare(message.tick);
    }
  }

  /** The last tick whose orders from the other side are here. */
  get heard(): number {
    return this.heardUpTo;
  }

  /** True while a restored match is still catching up with where it was. */
  get replaying(): boolean {
    return this.simulation.clock.ticks <= this.replayUntil;
  }

  /** Sends again whatever the other side did not get. */
  resendAfter(tick: number): void {
    for (let next = tick + 1; next <= this.sentUpTo; next += 1) {
      this.send({ type: 'turn', tick: next, orders: this.local.get(next) ?? [] });
    }
  }

  history(): MatchHistory {
    return {
      mine: { upTo: this.sentUpTo, turns: [...this.local] },
      theirs: { upTo: this.heardUpTo, turns: [...this.remote] },
      check: this.lastCheck,
    };
  }

  /** Takes the history the other side wrote, before the first tick: its "theirs" are this side's. */
  restore({ mine, theirs, check }: MatchHistory): void {
    for (const [tick, orders] of theirs.turns) this.local.set(tick, orders);
    for (const [tick, orders] of mine.turns) this.remote.set(tick, orders);
    this.sentUpTo = theirs.upTo;
    this.heardUpTo = mine.upTo;
    this.replayUntil = theirs.upTo;
    if (check) this.remoteHashes.set(check.tick, check.hash);
  }

  /** The history of this side's own save, turned round to be restored by the same side. */
  restoreOwn({ mine, theirs, check }: MatchHistory): void {
    this.restore({ mine: theirs, theirs: mine, check });
  }

  /** Runs one tick if it can; false while the other side's orders for it have not arrived. */
  step(): boolean {
    if (this.desynced || this.simulation.result) return false;
    const tick = this.simulation.clock.ticks;
    this.announce(tick + this.delay);
    if (tick > this.heardUpTo) return false;
    const replayed = this.replaying;
    const theirs = this.remote.get(tick) ?? [];
    if (tick === 0) this.check(0);
    const mine = this.local.get(tick) ?? [];
    for (const order of this.side === 'blue' ? [...mine, ...theirs] : [...theirs, ...mine]) {
      try {
        const result = applyOrder(this.simulation, order);
        if (order.team === this.side && !replayed) this.options.onApplied?.(order, result);
      } catch (error) {
        // Left to fly, it would be tried again on every turn and stop the match for good.
        this.options.onError?.(error, order);
      }
    }
    this.simulation.gameSpeed = 1; // the clock belongs to both sides: no pause, no fast forward
    this.simulation.advance(FIXED_STEP_MS);
    const done = this.simulation.clock.ticks;
    if (done % this.hashEvery === 0) this.check(done);
    return true;
  }

  private announce(tick: number): void {
    if (tick <= this.sentUpTo) return;
    this.sentUpTo = tick;
    const orders = this.queued;
    this.queued = [];
    if (orders.length > 0) this.local.set(tick, orders);
    this.send({ type: 'turn', tick, orders });
  }

  private check(tick: number): void {
    const hash = stateHash(this.simulation);
    this.localHashes.set(tick, hash);
    // The other side has long checked the ticks that are being played again.
    if (tick > this.replayUntil) {
      this.lastCheck = { tick, hash };
      this.send({ type: 'hash', tick, hash });
    }
    this.compare(tick);
  }

  private compare(tick: number): void {
    const mine = this.localHashes.get(tick);
    const theirs = this.remoteHashes.get(tick);
    if (mine === undefined || theirs === undefined) return;
    this.localHashes.delete(tick);
    this.remoteHashes.delete(tick);
    if (mine !== theirs && !this.desynced) {
      this.desynced = true;
      this.options.onDesync?.(tick);
    }
  }
}
