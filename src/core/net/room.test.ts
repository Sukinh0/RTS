import { describe, expect, it } from 'vitest';
import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { UnitEntity } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import type { Race } from '../races/races';
import { Room, type RoomMessage } from './room';
import { stateHash } from './stateHash';

/** Two ends of a wire that delivers after `latency` ms, in order, through JSON as a real one. */
function wire(latency: () => number) {
  let now = 0;
  const listeners: ((message: RoomMessage) => void)[] = [];
  const pending: { at: number; to: number; text: string }[] = [];
  const end = (index: number) => ({
    post: (message: RoomMessage) => {
      const to = 1 - index;
      const last = pending.filter((item) => item.to === to).at(-1)?.at ?? 0;
      pending.push({ at: Math.max(last, now + latency()), to, text: JSON.stringify(message) });
    },
    listen: (receive: (message: RoomMessage) => void) => { listeners[index] = receive; },
    close: () => {},
  });
  const deliver = (time: number) => {
    now = time;
    for (let i = 0; i < pending.length;) {
      if (pending[i].at > time) { i += 1; continue; }
      const [item] = pending.splice(i, 1);
      listeners[item.to](JSON.parse(item.text) as RoomMessage);
    }
  };
  return { end, deliver };
}

function player(side: Team, race: Race, channel: ReturnType<ReturnType<typeof wire>['end']>, map = 'seed-7') {
  const simulation = new Simulation(7);
  const refused: string[] = [];
  const room = new Room(simulation, {
    channel, side, map, id: `${side}-tab`,
    onStart: (opponent) => {
      simulation.setRace(side === 'blue' ? 'red' : 'blue', opponent);
      simulation.platoons.enabled = true;
    },
    onApplied: (order, result) => { if (!Array.isArray(result) && !result.accepted) refused.push(order.type); },
  });
  simulation.setRace(side, race);
  room.ready(race);
  return { side, simulation, room, refused };
}

type Player = ReturnType<typeof player>;

function orders({ side, simulation, room }: Player, frame: number): void {
  const base = simulation.entities.get(`${side}-base`)!;
  const unitIds = simulation.entities.all()
    .filter((e): e is UnitEntity => e.category === 'unit' && e.team === side).map((e) => e.id);
  if (frame % 200 === 10) room.queue({ type: 'produce', team: side, buildingId: base.id, unitKind: 'worker' });
  if (frame % 250 === 90) {
    room.queue({ type: 'group-move', team: side, unitIds, destination: [base.x + (side === 'blue' ? 20 : -20), base.y] });
  }
}

/** Runs both sides with uneven frames for `frames` frames of real time. */
function play(players: Player[], net: ReturnType<typeof wire>, frames: number, each: (frame: number) => void = () => {}) {
  let time = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    time += frame % 3 === 0 ? 50 : 17;
    net.deliver(time);
    each(frame);
    for (const p of players) p.room.pump(time);
  }
  return time;
}

describe('two-player room', () => {
  it('keeps both sides identical over a slow and uneven wire, with orders from both', () => {
    let n = 0;
    const net = wire(() => [20, 180, 60, 400][n++ % 4]);
    const players = [player('blue', 'raffitz', net.end(0)), player('red', 'tengui', net.end(1))];
    const time = play(players, net, 1500, (frame) => players.forEach((p) => orders(p, frame)));
    const [blue, red] = players;
    expect(blue.simulation.clock.ticks).toBeGreaterThan(600);
    expect([blue.room.status(time), red.room.status(time)]).toEqual(['playing', 'playing']);
    // Run whoever is behind up to the other, then compare.
    let at = time;
    while (blue.simulation.clock.ticks !== red.simulation.clock.ticks) {
      at += FIXED_STEP_MS;
      net.deliver(at);
      (blue.simulation.clock.ticks < red.simulation.clock.ticks ? blue : red).room.pump(at);
    }
    expect(stateHash(blue.simulation)).toBe(stateHash(red.simulation));
    expect(blue.simulation.entities.all().length).toBeGreaterThan(6);
    expect(blue.simulation.races).toEqual({ blue: 'raffitz', red: 'tengui' });
  });

  it('stops both sides when the copies stop agreeing', () => {
    const net = wire(() => 30);
    const players = [player('blue', 'raffitz', net.end(0)), player('red', 'tengui', net.end(1))];
    const time = play(players, net, 300, (frame) => {
      if (frame === 100) players[1].simulation.entities.get('blue-base')!.hp -= 1;
    });
    expect(players.map((p) => p.room.status(time))).toEqual(['desync', 'desync']);
  });

  it('waits for the other side and says so when it goes quiet', () => {
    const net = wire(() => 30);
    const players = [player('blue', 'raffitz', net.end(0)), player('red', 'tengui', net.end(1))];
    let time = play(players, net, 100);
    const stopped = players[0].simulation.clock.ticks;
    for (let i = 0; i < 100; i += 1) {
      time += 50;
      net.deliver(time);
      players[0].room.pump(time);
    }
    expect(players[0].room.status(time)).toBe('stalled');
    expect(players[0].simulation.clock.ticks - stopped).toBeLessThan(10);
  });

  it('refuses two players on one side or on different maps', () => {
    for (const [side, map, expected] of [['blue', 'seed-7', 'side-taken'], ['red', 'seed-8', 'other-map']] as const) {
      const net = wire(() => 30);
      const players = [player('blue', 'raffitz', net.end(0)), player(side, 'tengui', net.end(1), map)];
      const time = play(players, net, 60);
      expect(players[0].room.status(time)).toBe(expected);
      expect(players[0].simulation.clock.ticks).toBe(0);
    }
  });
});

/** The room server in memory: it says who is there, and drops what is said to someone who is not. */
function server() {
  type Side = { receive: (message: RoomMessage) => void; link: (up: boolean) => void };
  const sides: Partial<Record<Team, Side>> = {};
  const inbox: [Team, string][] = [];
  const other = (side: Team): Team => (side === 'blue' ? 'red' : 'blue');
  const tell = (side: Team, message: RoomMessage) => { if (sides[side]) inbox.push([side, JSON.stringify(message)]); };
  const connect = (side: Team) => {
    let receive: (message: RoomMessage) => void = () => {};
    let link: (up: boolean) => void = () => {};
    let joined: Side | null = null;
    const join = () => {
      joined = { receive: (message) => receive(message), link: (up) => link(up) };
      sides[side] = joined;
      tell(side, { type: 'peer', present: Boolean(sides[other(side)]) });
      tell(other(side), { type: 'peer', present: true });
    };
    const leave = () => {
      if (!joined || sides[side] !== joined) return;
      delete sides[side];
      joined = null;
      tell(other(side), { type: 'peer', present: false });
    };
    join();
    return {
      channel: {
        post: (message: RoomMessage) => { if (joined) tell(other(side), message); },
        listen: (handler: (message: RoomMessage) => void) => { receive = handler; },
        link: (handler: (up: boolean) => void) => { link = handler; },
        close: leave,
      },
      drop: () => { leave(); link(false); },
      restore: () => { link(true); join(); },
    };
  };
  const deliver = () => {
    for (const [side, text] of inbox.splice(0)) sides[side]?.receive(JSON.parse(text) as RoomMessage);
  };
  return { connect, deliver };
}

function match() {
  const net = server();
  let time = 0;
  let frame = 0;
  const lines = { blue: net.connect('blue'), red: net.connect('red') };
  const players: Player[] = [player('blue', 'raffitz', lines.blue.channel), player('red', 'tengui', lines.red.channel)];
  const run = (frames: number, ms = 40) => {
    for (let i = 0; i < frames; i += 1, frame += 1) {
      time += ms;
      net.deliver();
      for (const p of players) {
        orders(p, frame);
        p.room.pump(time);
      }
    }
  };
  const settle = () => {
    const [a, b] = players;
    for (let i = 0; i < 2000 && a.simulation.clock.ticks !== b.simulation.clock.ticks; i += 1) {
      time += FIXED_STEP_MS;
      net.deliver();
      (a.simulation.clock.ticks < b.simulation.clock.ticks ? a : b).room.pump(time);
    }
  };
  return { net, lines, players, run, settle, now: () => time };
}

describe('losing and finding the other side', () => {
  it('carries on after a dropped connection', () => {
    const { lines, players, run, settle, now } = match();
    run(300);
    lines.red.drop();
    run(100);
    expect(players[0].room.status(now())).toBe('away');
    expect(players[1].room.status(now())).toBe('reconnecting');
    const stopped = players[0].simulation.clock.ticks;
    lines.red.restore();
    run(300);
    settle();
    expect(players[0].simulation.clock.ticks).toBeGreaterThan(stopped + 200);
    expect(players.map((p) => p.room.status(now()))).toEqual(['playing', 'playing']);
    expect(stateHash(players[0].simulation)).toBe(stateHash(players[1].simulation));
  });

  it('gives a reloaded page the whole match back, either side', () => {
    for (const side of ['red', 'blue'] as const) {
      const { net, lines, players, run, settle, now } = match();
      run(500);
      const index = side === 'blue' ? 0 : 1;
      const before = players[index].simulation.clock.ticks;
      lines[side].drop();
      run(30);
      // A new page: an empty simulation that has not chosen a race.
      const simulation = new Simulation(7);
      let resumed = false;
      const room = new Room(simulation, {
        channel: net.connect(side).channel, side, map: 'seed-7', id: `${side}-again`,
        onStart: () => {},
        onResume: (own, theirs) => {
          resumed = true;
          simulation.setRace(side, own);
          simulation.setRace(side === 'blue' ? 'red' : 'blue', theirs);
          simulation.platoons.enabled = true;
        },
      });
      players[index] = { side, simulation, room, refused: [] };
      run(400);
      settle();
      expect(resumed).toBe(true);
      expect(simulation.clock.ticks).toBeGreaterThan(before + 100);
      expect(players.map((p) => p.room.status(now()))).toEqual(['playing', 'playing']);
      expect(stateHash(players[0].simulation)).toBe(stateHash(players[1].simulation));
      expect(simulation.races).toEqual({ blue: 'raffitz', red: 'tengui' });
    }
  });

  it('ends on both sides when one gives up', () => {
    const { players, run } = match();
    run(100);
    players[1].room.queue({ type: 'surrender', team: 'red' });
    run(50);
    expect(players.map((p) => p.simulation.result?.winner)).toEqual(['blue', 'blue']);
    expect(players[0].simulation.result?.reason).toBe('surrender');
  });

  it('lets the one who stayed claim the match after a minute', () => {
    const { lines, players, run, now } = match();
    run(100);
    lines.red.drop();
    run(10);
    players[0].room.claim(now());
    expect(players[0].simulation.result).toBeNull();
    run(61, 1000);
    expect(players[0].room.canClaim(now())).toBe(true);
    players[0].room.claim(now());
    expect(players[0].simulation.result).toMatchObject({ winner: 'blue', reason: 'abandon' });
  });
});

describe('taking a match up again after both closed the game', () => {
  const fresh = (net: ReturnType<typeof server>, side: Team, saved?: ReturnType<Room['snapshot']>) => {
    const simulation = new Simulation(7);
    const room = new Room(simulation, {
      channel: net.connect(side).channel, side, map: 'seed-7', id: `${side}-new`, saved: saved ?? undefined,
      onStart: () => {},
      onResume: (own, theirs) => {
        simulation.setRace(side, own);
        simulation.setRace(side === 'blue' ? 'red' : 'blue', theirs);
        simulation.platoons.enabled = true;
      },
    });
    return { side, simulation, room, refused: [] as string[] };
  };

  it('restores it from the longer save, or from the only one', () => {
    for (const keepers of [['blue', 'red'], ['red'], ['blue']] as const) {
      const { net, lines, players, run, settle, now } = match();
      run(200);
      const early = players[0].room.snapshot()!; // blue saved earlier than red
      run(200);
      const late = players[1].room.snapshot()!;
      const before = players[1].simulation.clock.ticks;
      lines.blue.drop();
      lines.red.drop();
      run(5);
      const saves = { blue: early, red: late };
      for (const [index, side] of (['blue', 'red'] as const).entries()) {
        players[index] = fresh(net, side, (keepers as readonly string[]).includes(side) ? saves[side] : undefined);
      }
      run(500);
      settle();
      expect(players.map((p) => p.room.status(now()))).toEqual(['playing', 'playing']);
      expect(stateHash(players[0].simulation)).toBe(stateHash(players[1].simulation));
      expect(players[0].simulation.clock.ticks).toBeGreaterThan((keepers as readonly string[]).includes('red') ? before : 150);
      expect(players[0].simulation.races).toEqual({ blue: 'raffitz', red: 'tengui' });
    }
  });

  it('skips an order the game cannot carry out instead of stopping for good', () => {
    const { players, run, now } = match();
    run(50);
    players[0].room.queue({ type: 'group-move', team: 'blue', unitIds: null as never, destination: [1, 1] });
    run(100);
    const ticks = players[0].simulation.clock.ticks;
    run(50);
    expect(players[0].simulation.clock.ticks).toBeGreaterThan(ticks);
    expect(players.map((p) => p.room.status(now()))).toEqual(['playing', 'playing']);
  });
});

describe('a page coming back while the other side kept running', () => {
  it('takes the live history, not its own older save', () => {
    const { net, lines, players, run, settle, now } = match();
    run(300);
    const stale = players[0].room.snapshot()!;
    run(300); // blue keeps playing after the save, then loses the page
    lines.blue.drop();
    run(20);
    const simulation = new Simulation(7);
    const room = new Room(simulation, {
      channel: net.connect('blue').channel, side: 'blue', map: 'seed-7', id: 'blue-again', saved: stale,
      onStart: () => {},
      onResume: (own, theirs) => {
        simulation.setRace('blue', own);
        simulation.setRace('red', theirs);
        simulation.platoons.enabled = true;
      },
    });
    players[0] = { side: 'blue', simulation, room, refused: [] };
    run(600);
    settle();
    expect(players.map((p) => p.room.status(now()))).toEqual(['playing', 'playing']);
    expect(stateHash(players[0].simulation)).toBe(stateHash(players[1].simulation));
  });
});
