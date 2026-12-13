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
