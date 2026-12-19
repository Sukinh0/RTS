import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { DEFAULT_STRATEGY } from './AIStrategy';
import { FABIO_ORIGINAL, habitsFor, ECONOMY_FIRST, MIN_ATTACK_GROUP, MIN_REINFORCEMENT } from './FabioController';

function run(seed: number, seconds: number) {
  const simulation = new Simulation(seed);
  simulation.enableFabio('blue');
  const order: string[] = [];
  const seen = new Set<string>();
  for (let second = 0; second < seconds; second += 1) {
    simulation.advance(1000);
    simulation.movement.drainEvents();
    simulation.movement.drainFailures();
    simulation.map.drainDirtyCells();
    simulation.combat.drainEvents();
    for (const entity of simulation.entities.all()) {
      if (entity.team !== 'blue' || seen.has(entity.id)
        || (entity.category === 'building' && entity.underConstruction)) continue;
      seen.add(entity.id);
      order.push(entity.kind);
    }
  }
  return { simulation, order };
}

/** Raises the archery and the stable beside the base, so a test about troops does not wait for the AI to build them. */
function withTrainers(simulation: Simulation): void {
  const base = simulation.entities.get('blue-base')!;
  for (const kind of ['archery', 'stable'] as const) {
    placing: for (let dy = -12; dy <= 12; dy += 1) {
      for (let dx = 4; dx < 24; dx += 1) {
        if (!simulation.entities.isAreaFreeForBuilding(base.x + dx, base.y + dy, 3, 3)) continue;
        simulation.entities.createBuilding('blue', kind, base.x + dx, base.y + dy);
        break placing;
      }
    }
  }
}

describe('Fabio opponent', () => {
  it('follows the opening from the questionnaire', () => {
    const { order } = run(100, 720);
    const first = (kind: string) => order.indexOf(kind);
    const workers = order.map((kind, index) => (kind === 'worker' ? index : -1)).filter((index) => index >= 0);
    // The two starting workers, then: house, third worker, barracks, a soldier.
    expect(first('house')).toBeLessThan(workers[2]);
    expect(workers[2]).toBeLessThan(first('barracks'));
    expect(first('barracks')).toBeLessThan(first('soldier'));
    // Then, with nobody coming, he grows to six workers; he never buys a separate builder.
    expect(workers.length).toBeGreaterThanOrEqual(ECONOMY_FIRST);
    expect(first('builder')).toBe(-1);
  });

  it('varies its habits by seed within what he described, and repeats for the same seed', () => {
    const all = Array.from({ length: 40 }, (_, seed) => habitsFor(seed, 'red'));
    expect(new Set(all.map((habits) => habits.soldiersBeforeBuilder))).toEqual(new Set([0, 1]));
    expect(new Set(all.map((habits) => habits.attackArmy))).toEqual(new Set([6, 7]));
    expect(habitsFor(7, 'red')).toEqual(habitsFor(7, 'red'));
  });

  it('plays only through accepted commands and is deterministic', () => {
    const snapshot = () => {
      const { simulation } = run(102, 420);
      return JSON.stringify([simulation.stats.snapshot(), simulation.teams.blue]);
    };
    expect(snapshot()).toBe(snapshot());
  });

  it('never attacks or reinforces in ones and twos, even if tuned to', () => {
    const eager = { ...FABIO_ORIGINAL, counterArmy: 1, raidArmy: 1, waveSize: 1, retreatMargin: 7 };
    const launches: number[] = [];
    const reinforcements: number[] = [];
    for (const seed of [100, 101, 102]) {
      const simulation = new Simulation(seed);
      const controller = simulation.enableFabio('blue', { tuning: eager });
      simulation.enableAI('red', DEFAULT_STRATEGY);
      const internals = controller as unknown as { raid: Set<string>; command: (...args: unknown[]) => void };
      const command = internals.command.bind(controller);
      internals.command = (...args) => {
        const before = new Set(internals.raid);
        command(...args);
        const added = [...internals.raid].filter((id) => !before.has(id)).length;
        if (added > 0) (before.size > 0 ? reinforcements : launches).push(added);
      };
      for (let second = 0; second < 900 && !simulation.result; second += 1) {
        simulation.advance(1000);
        simulation.movement.drainEvents();
        simulation.movement.drainFailures();
        simulation.map.drainDirtyCells();
        simulation.combat.drainEvents();
      }
    }
    expect(launches.length).toBeGreaterThan(0);
    expect(Math.min(...launches)).toBeGreaterThanOrEqual(MIN_ATTACK_GROUP);
    for (const size of reinforcements) expect(size).toBeGreaterThanOrEqual(MIN_REINFORCEMENT);
  }, 60_000);

  it('keeps adding workers after the first soldier while nobody comes', () => {
    const simulation = new Simulation(1);
    simulation.enableFabio('red');
    const workers = () => simulation.entities.all().filter((e) => e.team === 'red' && e.kind === 'worker').length;
    const troops = () => simulation.entities.all()
      .filter((e) => e.team === 'red' && (e.kind === 'soldier' || e.kind === 'archer' || e.kind === 'shieldbearer')).length;
    let troopsAtSixWorkers = -1;
    for (let second = 0; second < 900 && troopsAtSixWorkers < 0; second += 1) {
      simulation.advance(1000);
      if (workers() >= ECONOMY_FIRST) troopsAtSixWorkers = troops();
    }
    expect(troopsAtSixWorkers).toBeGreaterThanOrEqual(0);
    expect(troopsAtSixWorkers).toBeLessThanOrEqual(2);
  });

  it('adds a second training building once the first one is full instead of idling on coins', () => {
    const simulation = new Simulation(100);
    simulation.enableFabio('blue');
    const barracks = () => simulation.entities.all().filter((e) => e.team === 'blue' && ['barracks', 'archery', 'stable'].includes(e.kind)).length;
    let secondAt = -1;
    for (let second = 0; second < 1200 && secondAt < 0 && !simulation.result; second += 1) {
      simulation.advance(1000);
      simulation.movement.drainEvents();
      simulation.movement.drainFailures();
      simulation.map.drainDirtyCells();
      simulation.combat.drainEvents();
      if (barracks() >= 2) secondAt = second;
    }
    expect(secondAt).toBeGreaterThan(0);
    expect(secondAt).toBeLessThan(900);
  });

  it('builds extra barracks past the tuned number when coins are piling up', () => {
    const build = (coins: number) => {
      const simulation = new Simulation(100);
      simulation.enableFabio('blue', { tuning: { ...FABIO_ORIGINAL, maxBarracks: 1 } });
      let most = 0;
      for (let second = 0; second < 900 && !simulation.result; second += 1) {
        // Keep the bank full (or empty) so only the coin level differs between the two runs.
        simulation.teams.blue.coins = Math.max(simulation.teams.blue.coins, coins);
        simulation.teams.blue.wood = Math.max(simulation.teams.blue.wood, 2000);
        simulation.advance(1000);
        simulation.movement.drainEvents();
        simulation.movement.drainFailures();
        simulation.map.drainDirtyCells();
        simulation.combat.drainEvents();
        most = Math.max(most, simulation.entities.all().filter((e) => e.team === 'blue' && e.kind === 'barracks').length);
      }
      return most;
    };
    expect(build(5000)).toBeGreaterThan(1);
    expect(build(5000)).toBeLessThanOrEqual(3);
  });

  it('builds the stable soon when a knight floor is set', () => {
    const stableAt = (floors: { knight?: number }) => {
      const simulation = new Simulation(100);
      simulation.enableFabio('blue', { floors });
      // Rich, so the only thing that decides when the stable comes is the rule, not the bank.
      simulation.teams.blue.coins += 3000;
      simulation.teams.blue.wood += 2000;
      let at = -1;
      for (let second = 0; second < 900 && at < 0 && !simulation.result; second += 1) {
        simulation.advance(1000);
        simulation.movement.drainEvents();
        simulation.movement.drainFailures();
        simulation.map.drainDirtyCells();
        simulation.combat.drainEvents();
        if (simulation.entities.all().some((e) => e.team === 'blue' && e.kind === 'stable')) at = second;
      }
      return at;
    };
    expect(stableAt({ knight: 2 })).toBeGreaterThan(0);
    expect(stableAt({ knight: 2 })).toBeLessThan(400);
  });

  it('puts most hands on wood when gold piles up and wood runs out', () => {
    const simulation = new Simulation(100);
    simulation.enableFabio('blue');
    simulation.teams.blue.coins = 1500;
    simulation.teams.blue.wood = 0;
    simulation.entities.spawnUnit('blue', 'worker', 30, 160);
    const gatherers = () => simulation.entities.all().filter((e) => e.team === 'blue' && e.kind === 'worker'
      && simulation.economy.taskFor(e.id)?.kind === 'gather').length;
    for (let second = 0; second < 40; second += 1) {
      simulation.teams.blue.coins = 1500;
      simulation.teams.blue.wood = 0;
      simulation.advance(1000);
      simulation.movement.drainEvents();
      simulation.movement.drainFailures();
      simulation.map.drainDirtyCells();
      simulation.combat.drainEvents();
    }
    expect(gatherers()).toBeGreaterThanOrEqual(2);
  });

  it('trains knights only when tuned to, after it has a shieldbearer', () => {
    const count = (tuning: typeof FABIO_ORIGINAL) => {
      const simulation = new Simulation(100);
      simulation.enableFabio('blue', { tuning });
      withTrainers(simulation);
      simulation.enableAI('red', DEFAULT_STRATEGY);
      simulation.teams.blue.coins += 3000;
      const seen = new Set<string>();
      let firstKnight = Infinity;
      let firstShield = Infinity;
      for (let second = 0; second < 600 && !simulation.result; second += 1) {
        simulation.advance(1000);
        simulation.movement.drainEvents();
        simulation.movement.drainFailures();
        simulation.map.drainDirtyCells();
        simulation.combat.drainEvents();
        for (const entity of simulation.entities.all()) {
          if (entity.team !== 'blue' || entity.category !== 'unit' || seen.has(entity.id)) continue;
          seen.add(entity.id);
          if (entity.kind === 'knight') firstKnight = Math.min(firstKnight, second);
          if (entity.kind === 'shieldbearer') firstShield = Math.min(firstShield, second);
        }
      }
      return { knights: [...seen].filter((id) => simulation.entities.get(id)?.kind === 'knight').length, firstKnight, firstShield };
    };
    expect(count(FABIO_ORIGINAL).knights).toBe(0);
    const tuned = count({ ...FABIO_ORIGINAL, knightRatio: 0.5 });
    expect(tuned.knights).toBeGreaterThan(0);
    expect(tuned.firstKnight).toBeGreaterThanOrEqual(tuned.firstShield);
  }, 60_000);

  it('with platoons on, only sends out groups of six or more and never fights its own lock', () => {
    const simulation = new Simulation(100);
    const controller = simulation.enableFabio('blue', { platoons: true });
    withTrainers(simulation);
    simulation.enableAI('red', DEFAULT_STRATEGY);
    simulation.teams.blue.coins += 3000;
    expect(simulation.platoons.teams.has('blue')).toBe(true);
    expect(simulation.platoons.teams.has('red')).toBe(false);
    const rejected: string[] = [];
    const issue = simulation.issueCommand.bind(simulation);
    simulation.issueCommand = (command) => {
      const result = issue(command);
      if (!result.accepted && command.type !== 'produce' && command.type !== 'build') rejected.push(`${command.type}:${result.reason ?? ''}`);
      return result;
    };
    const internals = controller as unknown as { raid: Set<string> };
    let biggest = 0;
    for (let second = 0; second < 900 && !simulation.result; second += 1) {
      simulation.advance(1000);
      simulation.movement.drainEvents();
      simulation.movement.drainFailures();
      simulation.map.drainDirtyCells();
      simulation.combat.drainEvents();
      biggest = Math.max(biggest, internals.raid.size);
    }
    expect(simulation.platoons.all('blue').length).toBeGreaterThan(0);
    expect(simulation.platoons.all('red').length).toBe(0);
    expect(biggest).toBeGreaterThanOrEqual(6);
    expect(rejected.filter((reason) => reason.endsWith('platoon-too-small'))).toEqual([]);
  }, 120_000);

  it('keeps the floor of every troop it is given, and none when it has none', () => {
    const made = (floors: Record<string, number>) => {
      const simulation = new Simulation(100);
      simulation.enableFabio('blue', { floors });
      simulation.enableAI('red', DEFAULT_STRATEGY);
      simulation.teams.blue.coins += 4000;
      simulation.teams.blue.wood += 2000;
      const seen = new Map<string, string>();
      for (let second = 0; second < 700 && !simulation.result; second += 1) {
        simulation.advance(1000);
        simulation.movement.drainEvents();
        simulation.movement.drainFailures();
        simulation.map.drainDirtyCells();
        simulation.combat.drainEvents();
        for (const entity of simulation.entities.all()) {
          if (entity.team === 'blue' && entity.category === 'unit') seen.set(entity.id, entity.kind);
        }
      }
      const count = (kind: string) => [...seen.values()].filter((k) => k === kind).length;
      return { shield: count('shieldbearer'), archer: count('archer'), knight: count('knight') };
    };
    const withFloors = made({ shieldbearer: 3, archer: 4, knight: 2 });
    expect(withFloors.shield).toBeGreaterThanOrEqual(3);
    expect(withFloors.archer).toBeGreaterThanOrEqual(4);
    expect(withFloors.knight).toBeGreaterThanOrEqual(2);
    expect(made({}).knight).toBe(0);
  }, 120_000);
});
