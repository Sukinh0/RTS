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

export interface LockstepOptions {
  /** How many ticks ahead an order runs: the time it has to reach the other side. */
  delay?: number;
  hashEvery?: number;
  /** The outcome of one of this side's own orders, once it has run. */
  onApplied?: (order: PlayerOrder, result: CommandResult | GroupResult[]) => void;
  onDesync?: (tick: number) => void;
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
  private readonly local = new Map<number, PlayerOrder[]>();
  private readonly remote = new Map<number, PlayerOrder[]>();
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
  }

  queue(order: PlayerOrder): void {
    this.queued.push(order);
  }

  receive(message: LockstepMessage): void {
    if (message.type === 'turn') {
      // The other side only ever gives orders in its own name.
      this.remote.set(message.tick, message.orders.filter((order) => order.team !== this.side));
    } else {
      this.remoteHashes.set(message.tick, message.hash);
      this.compare(message.tick);
    }
  }

  /** Runs one tick if it can; false while the other side's orders for it have not arrived. */
  step(): boolean {
    if (this.desynced || this.simulation.result) return false;
    const tick = this.simulation.clock.ticks;
    this.announce(tick + this.delay);
    // Nobody can give an order for the first ticks: they would have had to be sent before the start.
    const theirs = tick < this.delay ? [] : this.remote.get(tick);
    if (!theirs) return false;
    if (tick === 0) this.check(0);
    const mine = this.local.get(tick) ?? [];
    for (const order of this.side === 'blue' ? [...mine, ...theirs] : [...theirs, ...mine]) {
      const result = applyOrder(this.simulation, order);
      if (order.team === this.side) this.options.onApplied?.(order, result);
    }
    this.local.delete(tick);
    this.remote.delete(tick);
    this.simulation.gameSpeed = 1; // the clock belongs to both sides: no pause, no fast forward
    this.simulation.advance(FIXED_STEP_MS);
    const done = this.simulation.clock.ticks;
    if (done % this.hashEvery === 0) this.check(done);
    return true;
  }

  private announce(tick: number): void {
    if (this.local.has(tick)) return;
    const orders = this.queued;
    this.queued = [];
    this.local.set(tick, orders);
    this.send({ type: 'turn', tick, orders });
  }

  private check(tick: number): void {
    const hash = stateHash(this.simulation);
    this.localHashes.set(tick, hash);
    this.send({ type: 'hash', tick, hash });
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
