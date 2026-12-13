import { describe, expect, it } from 'vitest';
import { applyOrder, type PlayerOrder } from '../commands/PlayerOrder';
import type { Simulation } from '../game/Simulation';
import type { UnitEntity } from '../entities/EntityStore';
import type { Team } from '../../map/MapGrid';
import { createVersusMatch, replayMatch, type MatchSetup, type TimedOrder } from './replay';
import { stateHash } from './stateHash';

const CHECK_EVERY = 90;

const units = (simulation: Simulation, team: Team) => simulation.entities.all()
  .filter((e): e is UnitEntity => e.category === 'unit' && e.team === team);

/** A scripted pair of players: economy, production and group orders for both sides. */
function scripted(simulation: Simulation, tick: number): PlayerOrder[] {
  const orders: PlayerOrder[] = [];
  for (const team of ['blue', 'red'] as const) {
    const base = simulation.entities.get(`${team}-base`)!;
    const ids = units(simulation, team).map((unit) => unit.id);
    const ahead = team === 'blue' ? 25 : -25;
    if (tick % 150 === 0) orders.push({ type: 'produce', team, buildingId: base.id, unitKind: 'worker' });
    if (tick % 210 === 30) {
      orders.push({ type: 'group-move', team, unitIds: ids, destination: [base.x + ahead, base.y], attackMove: tick % 420 === 30 });
    }
    if (tick % 330 === 100) orders.push({ type: 'release-formation', team, unitIds: ids });
    const enemy = units(simulation, team === 'blue' ? 'red' : 'blue')[0];
    if (tick % 270 === 60 && enemy) orders.push({ type: 'group-attack', team, unitIds: ids, targetId: enemy.id });
  }
  return orders;
}

/** Plays live with uneven frames, as a browser would, keeping the orders with their ticks. */
function playLive(setup: MatchSetup, ticks: number) {
  const simulation = createVersusMatch(setup);
  const log: TimedOrder[] = [];
  const hashes = new Map<number, string>();
  const frames = [16.7, 33.4, 8.3, 50, 16.6];
  let scriptedTick = -1;
  for (let frame = 0; simulation.clock.ticks < ticks && !simulation.result; frame += 1) {
    const tick = simulation.clock.ticks;
    if (tick !== scriptedTick) {
      scriptedTick = tick;
      if (tick % CHECK_EVERY === 0) hashes.set(tick, stateHash(simulation));
      for (const order of scripted(simulation, tick)) {
        applyOrder(simulation, order);
        log.push({ tick, order: JSON.parse(JSON.stringify(order)) as PlayerOrder });
      }
    }
    // Reading for the screen must not change the match.
    simulation.fog.stateAt('blue', frame % simulation.map.width, frame % simulation.map.height);
    simulation.platoons.all('blue');
    simulation.advance(frames[frame % frames.length], 1);
  }
  return { simulation, log, hashes };
}

describe('multiplayer determinism', () => {
  const setup: MatchSetup = { seed: 4242, races: { blue: 'raffitz', red: 'tengui' } };

  it('replays the same match from the orders alone', () => {
    const live = playLive(setup, 3600);
    const replayed = new Map<number, string>([[0, stateHash(createVersusMatch(setup))]]);
    const simulation = replayMatch(setup, live.log, live.simulation.clock.ticks, (match) => {
      if (match.clock.ticks % CHECK_EVERY === 0) replayed.set(match.clock.ticks, stateHash(match));
    });
    for (const [tick, hash] of live.hashes) expect(replayed.get(tick), `tick ${tick}`).toBe(hash);
    expect(stateHash(simulation)).toBe(stateHash(live.simulation));
  });

  it('keeps two copies running side by side equal through a long AI match', () => {
    const copies = [createVersusMatch(setup), createVersusMatch(setup)];
    for (const copy of copies) {
      copy.enableFabio('blue');
      copy.enableFabio('red');
    }
    for (let second = 1; second <= 600; second += 1) {
      for (const copy of copies) copy.advance(1000);
      if (second % 20 === 0) expect(stateHash(copies[1]), `second ${second}`).toBe(stateHash(copies[0]));
    }
  });

  it('notices a difference of a single point of life', () => {
    const [a, b] = [createVersusMatch(setup), createVersusMatch(setup)];
    b.entities.get('red-base')!.hp -= 1;
    expect(stateHash(a)).not.toBe(stateHash(b));
  });

  it('never lets an order move the other side', () => {
    const match = createVersusMatch(setup);
    const before = stateHash(match);
    const theirs = units(match, 'red').map((unit) => unit.id);
    expect(applyOrder(match, { type: 'group-move', team: 'blue', unitIds: theirs, destination: [10, 10] })).toEqual([]);
    expect(stateHash(match)).toBe(before);
  });
});
