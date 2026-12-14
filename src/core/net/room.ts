import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { Simulation } from '../game/Simulation';
import type { PlayerOrder } from '../commands/PlayerOrder';
import type { Race } from '../races/races';
import { Lockstep, type LockstepMessage, type LockstepOptions, type MatchHistory } from './lockstep';

/** Who is in the room and what map they are on: both sides have to agree before the first tick. */
export interface Hello {
  type: 'hello';
  side: Team;
  race: Race | null;
  map: string;
  /** False while this side is still choosing its race. */
  ready: boolean;
  /** True once this side has heard from the other: no answer is needed. */
  met: boolean;
}

/** For a player who reloaded the page in the middle of the match. */
export interface Resume {
  type: 'resume';
  to: string;
  map: string;
  races: Record<Team, Race | null>;
  history: MatchHistory;
}

/** After a lost connection: the last tick whose orders arrived. */
export interface Sync {
  type: 'sync';
  heard: number;
}

export type PeerMessage = (Hello | Resume | Sync | LockstepMessage) & { from: string };

/** Peer messages, and the server saying whether the other side is connected. */
export type RoomMessage = PeerMessage | { type: 'peer'; present: boolean };

/** How messages travel, through the room server. Delivery is reliable and in order. */
export interface Channel {
  post(message: RoomMessage): void;
  listen(receive: (message: RoomMessage) => void): void;
  /** Says when the channel stops working for good, and why. */
  lost?(report: (reason: 'side-taken' | 'offline') => void): void;
  /** Says when the connection drops and when it is back. */
  link?(report: (up: boolean) => void): void;
  close(): void;
}

export type RoomStatus = 'choosing' | 'waiting' | 'playing' | 'stalled' | 'away' | 'reconnecting' | 'resuming'
  | 'side-taken' | 'other-map' | 'offline' | 'desync';

export interface RoomOptions extends LockstepOptions {
  channel: Channel;
  side: Team;
  /** Identifies the map: seed and anything else that changes it. */
  map: string;
  id?: string;
  onStart: (opponentRace: Race | null) => void;
  /** This page came back to a match already running, with these races. */
  onResume?: (ownRace: Race | null, opponentRace: Race | null) => void;
}

/** At most this much lost time is made up at once after a wait. */
const CATCH_UP_TICKS = 10;
const STALL_MS = 2000;
const HELLO_EVERY_MS = 500;
/** How long the other side may be gone before the match can be claimed. */
export const ABANDON_MS = 60_000;
/** Ticks played again in one go by a page that came back. */
const REPLAY_TICKS = 150;

/** One side of a two-player match: the meeting, the pace and the lockstep. */
export class Room {
  private readonly id: string;
  private readonly lockstep: Lockstep;
  private hello: Hello | null = null;
  private opponent: Race | null = null;
  private linked = true;
  private absent = false;
  private absentSince: number | null = null;
  private peer: string | null = null;
  private lastHelloAt = -Infinity;
  private lastPumpAt: number | null = null;
  private lastStepAt = 0;
  private budgetMs = 0;
  private ticksRun = 0;
  private failure: 'side-taken' | 'other-map' | 'offline' | 'desync' | null = null;

  constructor(private readonly simulation: Simulation, private readonly options: RoomOptions) {
    this.id = options.id ?? Math.random().toString(36).slice(2, 10);
    this.lockstep = new Lockstep(simulation, options.side,
      (message) => this.options.channel.post({ ...message, from: this.id }),
      { ...options, onDesync: (tick) => { this.failure = 'desync'; options.onDesync?.(tick); } });
    options.channel.listen((message) => this.receive(message));
    options.channel.lost?.((reason) => { this.failure ??= reason; });
    options.channel.link?.((up) => { this.linked = up; });
  }

  /** This side has chosen its race and can start. */
  ready(race: Race | null): void {
    if (this.peer) return; // a match that came back already knows its races
    this.hello = { type: 'hello', side: this.options.side, race, map: this.options.map, ready: true, met: false };
  }

  queue(order: PlayerOrder): void {
    this.lockstep.queue(order);
  }

  status(now: number): RoomStatus {
    if (this.failure) return this.failure;
    if (!this.linked) return 'reconnecting';
    if (!this.hello) return 'choosing';
    if (!this.peer) return 'waiting';
    if (this.lockstep.replaying) return 'resuming';
    if (this.absent) return 'away';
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
    if (this.failure) return;
    if (!this.absent) this.absentSince = null;
    else this.absentSince ??= now;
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
    let replay = REPLAY_TICKS;
    while (this.lockstep.replaying && replay > 0 && this.lockstep.step()) {
      replay -= 1;
      this.budgetMs = 0;
      this.ticksRun += 1;
      this.lastStepAt = now;
    }
    while (this.budgetMs >= FIXED_STEP_MS && this.lockstep.step()) {
      this.budgetMs -= FIXED_STEP_MS;
      this.ticksRun += 1;
      this.lastStepAt = now;
    }
  }

  /** The other side has been gone long enough for this one to end the match as the winner. */
  canClaim(now: number): boolean {
    return this.status(now) === 'away' && this.absentSince !== null && now - this.absentSince >= ABANDON_MS
      && !this.simulation.result;
  }

  claim(now: number): void {
    if (!this.canClaim(now)) return;
    this.simulation.surrender(this.options.side === 'blue' ? 'red' : 'blue', 'abandon');
    this.close(); // whoever comes back later finds nobody
  }

  close(): void {
    this.options.channel.close();
  }

  private greet(): void {
    const hello = this.hello ?? { type: 'hello' as const, side: this.options.side, race: null, map: this.options.map, ready: false, met: false };
    this.options.channel.post({ ...hello, met: this.peer !== null, from: this.id });
  }

  private receive(message: RoomMessage): void {
    if (this.failure) return;
    if (message.type === 'peer') {
      this.absent = !message.present;
      // Either side may have just come back: ask for whatever was lost on the way.
      if (message.present && this.peer) {
        this.options.channel.post({ type: 'sync', heard: this.lockstep.heard, from: this.id });
      }
    } else if (message.type === 'hello') this.meet(message);
    else if (message.type === 'resume') this.resume(message);
    else if (message.from !== this.peer) return;
    else if (message.type === 'sync') this.lockstep.resendAfter(message.heard);
    else this.lockstep.receive(message);
  }

  private meet(message: Hello & { from: string }): void {
    if (this.peer) {
      if (message.from === this.peer) {
        if (!message.met) this.greet(); // it has not heard from this side yet
      } else this.welcomeBack(message);
      return;
    }
    if (!this.hello || !message.ready) return;
    if (message.side === this.options.side) this.failure = 'side-taken';
    else if (message.map !== this.options.map) this.failure = 'other-map';
    else {
      this.peer = message.from;
      this.opponent = message.race;
      this.greet(); // in case the other side has not heard from this one yet
      this.options.onStart(message.race);
    }
  }

  /** A new page on the other side of a running match: hand it everything that happened. */
  private welcomeBack(message: Hello & { from: string }): void {
    // A finished match is not resumed: both players start a new one.
    if (message.side === this.options.side || this.simulation.result) return;
    if (message.map !== this.options.map) {
      this.failure = 'other-map';
      return;
    }
    this.peer = message.from;
    const own = this.hello?.race ?? null;
    this.options.channel.post({
      type: 'resume', from: this.id, to: message.from, map: this.options.map,
      races: this.options.side === 'blue' ? { blue: own, red: this.opponent } : { blue: this.opponent, red: own },
      history: this.lockstep.history(),
    });
  }

  private resume(message: Resume & { from: string }): void {
    if (this.peer || message.to !== this.id || message.map !== this.options.map) return;
    const own = message.races[this.options.side];
    this.opponent = message.races[this.options.side === 'blue' ? 'red' : 'blue'];
    this.peer = message.from;
    this.hello = { type: 'hello', side: this.options.side, race: own, map: this.options.map, ready: true, met: false };
    this.lockstep.restore(message.history);
    this.options.onResume?.(own, this.opponent);
  }
}
