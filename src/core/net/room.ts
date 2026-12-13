import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { Simulation } from '../game/Simulation';
import type { PlayerOrder } from '../commands/PlayerOrder';
import type { Race } from '../races/races';
import { Lockstep, type LockstepMessage, type LockstepOptions } from './lockstep';

/** Who is in the room and what map they are on: both sides have to agree before the first tick. */
export interface Hello {
  type: 'hello';
  side: Team;
  race: Race | null;
  map: string;
}

export type RoomMessage = (Hello | LockstepMessage) & { from: string };

/** How messages travel, through the room server. Delivery is reliable and in order. */
export interface Channel {
  post(message: RoomMessage): void;
  listen(receive: (message: RoomMessage) => void): void;
  /** Says when the channel stops working, and why. */
  lost?(report: (reason: 'side-taken' | 'offline') => void): void;
  close(): void;
}

export type RoomStatus = 'choosing' | 'waiting' | 'playing' | 'stalled' | 'side-taken' | 'other-map' | 'offline' | 'desync';

export interface RoomOptions extends LockstepOptions {
  channel: Channel;
  side: Team;
  /** Identifies the map: seed and anything else that changes it. */
  map: string;
  id?: string;
  onStart: (opponentRace: Race | null) => void;
}

/** At most this much lost time is made up at once after a wait. */
const CATCH_UP_TICKS = 10;
const STALL_MS = 2000;
const HELLO_EVERY_MS = 500;

/** One side of a two-player match: the meeting, the pace and the lockstep. */
export class Room {
  private readonly id: string;
  private readonly lockstep: Lockstep;
  private hello: Hello | null = null;
  private peer: string | null = null;
  private lastHelloAt = -Infinity;
  private lastPumpAt: number | null = null;
  private lastStepAt = 0;
  private budgetMs = 0;
  private ticksRun = 0;
  private failure: 'side-taken' | 'other-map' | 'offline' | 'desync' | null = null;

  constructor(simulation: Simulation, private readonly options: RoomOptions) {
    this.id = options.id ?? Math.random().toString(36).slice(2, 10);
    this.lockstep = new Lockstep(simulation, options.side,
      (message) => this.options.channel.post({ ...message, from: this.id }),
      { ...options, onDesync: (tick) => { this.failure = 'desync'; options.onDesync?.(tick); } });
    options.channel.listen((message) => this.receive(message));
    options.channel.lost?.((reason) => { this.failure ??= reason; });
  }

  /** This side has chosen its race and can start. */
  ready(race: Race | null): void {
    this.hello = { type: 'hello', side: this.options.side, race, map: this.options.map };
  }

  queue(order: PlayerOrder): void {
    this.lockstep.queue(order);
  }

  status(now: number): RoomStatus {
    if (this.failure) return this.failure;
    if (!this.hello) return 'choosing';
    if (!this.peer) return 'waiting';
    return now - this.lastStepAt > STALL_MS ? 'stalled' : 'playing';
  }

  /** The ticks run since the last call, for the screen to refresh itself. */
  takeTicks(): number {
    const ticks = this.ticksRun;
    this.ticksRun = 0;
    return ticks;
  }

  /** Call often (every frame, or from a timer while the tab is hidden) with the time in ms. */
  pump(now: number): void {
    if (!this.hello || this.failure) return;
    if (!this.peer) {
      if (now - this.lastHelloAt >= HELLO_EVERY_MS) {
        this.lastHelloAt = now;
        this.greet();
      }
      return;
    }
    if (this.lastPumpAt === null) this.lastStepAt = now;
    else this.budgetMs = Math.min(this.budgetMs + now - this.lastPumpAt, CATCH_UP_TICKS * FIXED_STEP_MS);
    this.lastPumpAt = now;
    while (this.budgetMs >= FIXED_STEP_MS && this.lockstep.step()) {
      this.budgetMs -= FIXED_STEP_MS;
      this.ticksRun += 1;
      this.lastStepAt = now;
    }
  }

  close(): void {
    this.options.channel.close();
  }

  private greet(): void {
    if (this.hello) this.options.channel.post({ ...this.hello, from: this.id });
  }

  private receive(message: RoomMessage): void {
    if (message.type !== 'hello') {
      if (message.from === this.peer) this.lockstep.receive(message);
      return;
    }
    // A match has two players: once it has them, anyone else is ignored.
    if (this.peer || !this.hello) return;
    if (message.side === this.options.side) this.failure = 'side-taken';
    else if (message.map !== this.options.map) this.failure = 'other-map';
    else {
      this.peer = message.from;
      this.greet(); // in case the other side has not heard from this one yet
      this.options.onStart(message.race);
    }
  }
}
