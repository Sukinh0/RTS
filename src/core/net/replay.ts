import { FIXED_STEP_MS } from '../../config/runtime';
import { applyOrder, type PlayerOrder } from '../commands/PlayerOrder';
import { Simulation } from '../game/Simulation';
import type { TeamRaces } from '../races/races';

/** What both sides have to agree on before the first tick. */
export interface MatchSetup {
  seed: number;
  races: TeamRaces;
}

export interface TimedOrder {
  /** The order runs after this many ticks, before the next one. */
  tick: number;
  order: PlayerOrder;
}

/** A match between two players, with the same rules for both and no AI. */
export function createVersusMatch({ seed, races }: MatchSetup): Simulation {
  const simulation = new Simulation(seed);
  simulation.setRace('blue', races.blue);
  simulation.setRace('red', races.red);
  simulation.forestCover.enabled = true;
  simulation.platoons.enabled = true;
  simulation.platoons.teams = new Set(['blue', 'red']);
  return simulation;
}

/** Advances exactly one tick, running first the orders due at the current one, in the given order. */
export function stepMatch(simulation: Simulation, orders: readonly PlayerOrder[]): void {
  for (const order of orders) applyOrder(simulation, order);
  simulation.advance(FIXED_STEP_MS);
}

/** Plays a match again from its setup and orders. `orders` must be sorted by tick. */
export function replayMatch(
  setup: MatchSetup, orders: readonly TimedOrder[], untilTick: number,
  onTick: (simulation: Simulation) => void = () => {},
): Simulation {
  const simulation = createVersusMatch(setup);
  let next = 0;
  while (simulation.clock.ticks < untilTick && !simulation.result) {
    const due: PlayerOrder[] = [];
    while (next < orders.length && orders[next].tick <= simulation.clock.ticks) due.push(orders[next++].order);
    stepMatch(simulation, due);
    onTick(simulation);
  }
  return simulation;
}
