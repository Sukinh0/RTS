import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { DEFAULT_STRATEGY } from './AIStrategy';
import { FABIO_ORIGINAL, habitsFor, MIN_ATTACK_GROUP, MIN_REINFORCEMENT } from './FabioController';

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

describe('Fabio opponent', () => {
  it('follows the opening from the questionnaire', () => {
    const { order } = run(100, 480);
    const first = (kind: string) => order.indexOf(kind);
    const workers = order.map((kind, index) => (kind === 'worker' ? index : -1)).filter((index) => index >= 0);
    // The two starting workers, then: house, third worker, barracks.
    expect(first('house')).toBeLessThan(workers[2]);
    expect(workers[2]).toBeLessThan(first('barracks'));
    expect(first('barracks')).toBeLessThan(first('builder'));
    expect(first('barracks')).toBeLessThan(first('soldier'));
    const secondHouse = order.indexOf('house', first('house') + 1);
    expect(order.slice(0, secondHouse).filter((kind) => kind === 'soldier')).toHaveLength(2);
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

  it('turns on a manned tower that is shooting at the attack', () => {
    const simulation = new Simulation(1);
    const controller = simulation.enableFabio('red');
    const tower = simulation.entities.createBuilding('blue', 'tower', 40, 98);
    const raiders = [0, 1, 2, 3, 4].map((i) => simulation.entities.spawnUnit('red', 'soldier', 45, 96 + i));
    const bystander = simulation.entities.spawnUnit('blue', 'soldier', 45, 91);
    tower.garrison = simulation.entities.spawnUnit('blue', 'archer', 30, 80);
    simulation.entities.remove(tower.garrison.id);
    simulation.fog.update();
    const internals = controller as unknown as {
      attack: (ids: string[], raiders: unknown[], enemies: unknown[], fighters: unknown[]) => void;
    };
    internals.attack(raiders.map((u) => u.id), raiders, [tower, bystander], [bystander]);
    const aimed = raiders.filter((u) => simulation.combat.manualTargetFor(u.id) === tower.id);
    expect(aimed.length).toBeGreaterThanOrEqual(3);
  });
});
