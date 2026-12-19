import { describe, expect, it } from 'vitest';
import type { BuildingEntity } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import type { VillageChoice } from '../commands/MoveCommand';
import type { Race } from './races';
import { choose, hold, seconds } from './testKit';

const VILLAGE = 'village-blue';

function match(choice: VillageChoice = 'colonize', race: Race | null = 'puggnas') {
  const simulation = new Simulation(1);
  simulation.setRace('blue', race);
  hold(simulation, 'blue', VILLAGE);
  choose(simulation, 'blue', VILLAGE, choice);
  simulation.teams.blue.coins = 2000;
  return simulation;
}

const order = (simulation: Simulation, team: 'blue' | 'red' = 'blue') =>
  simulation.issueCommand({ type: 'village-upgrade', team, villageId: VILLAGE });

/** Orders the next work and waits for delivery and building. */
function raise(simulation: Simulation, count = 1): void {
  for (let i = 0; i < count; i++) {
    expect(order(simulation)).toEqual({ accepted: true });
    seconds(simulation, 23);
  }
}

const outposts = (simulation: Simulation) => simulation.entities.all()
  .filter((e): e is BuildingEntity => e.category === 'building' && e.outpost === VILLAGE);

describe('village upgrades', () => {
  it('charges 500 gold at once, waits for delivery and then builds', () => {
    const simulation = match();
    const before = simulation.teams.blue.coins;
    expect(order(simulation).accepted).toBe(true);
    expect(simulation.teams.blue.coins).toBe(before - 500);
    seconds(simulation, 9);
    expect(outposts(simulation)).toHaveLength(0);
    seconds(simulation, 2);
    expect(outposts(simulation)).toMatchObject([{ kind: 'tower', underConstruction: true }]);
    seconds(simulation, 10);
    expect(outposts(simulation)).toMatchObject([{ kind: 'tower', underConstruction: false, hp: 100 }]);
  });

  it('is only for a side with a race, one work at a time and with gold enough', () => {
    expect(order(match('colonize', null))).toEqual({ accepted: false, reason: 'upgrade-unavailable' });
    const simulation = match();
    expect(order(simulation, 'red')).toEqual({ accepted: false, reason: 'wrong-owner' });
    simulation.teams.blue.coins = 499;
    expect(order(simulation)).toEqual({ accepted: false, reason: 'insufficient-coins' });
    simulation.teams.blue.coins = 2000;
    expect(order(simulation).accepted).toBe(true);
    expect(order(simulation)).toEqual({ accepted: false, reason: 'upgrade-in-progress' });
  });

  it('follows the order tower, barracks, mine and then ends', () => {
    const simulation = match();
    raise(simulation, 3);
    expect(outposts(simulation).map((b) => b.kind)).toEqual(['tower', 'barracks', 'goldmine']);
    expect(order(simulation)).toEqual({ accepted: false, reason: 'upgrade-unavailable' });
  });

  it('lets the player pick any work still missing; omitting the kind keeps the default order', () => {
    const simulation = match();
    expect(simulation.upgrades.availableKinds(VILLAGE)).toEqual(['tower', 'barracks', 'goldmine']);
    expect(simulation.issueCommand({ type: 'village-upgrade', team: 'blue', villageId: VILLAGE, upgradeKind: 'goldmine' }))
      .toEqual({ accepted: true });
    seconds(simulation, 23);
    expect(outposts(simulation).map((b) => b.kind)).toEqual(['goldmine']);
    expect(simulation.upgrades.availableKinds(VILLAGE)).toEqual(['tower', 'barracks']);
    // Already standing: refused. Otherwise the default order picks the first missing one.
    expect(simulation.issueCommand({ type: 'village-upgrade', team: 'blue', villageId: VILLAGE, upgradeKind: 'goldmine' }))
      .toEqual({ accepted: false, reason: 'upgrade-unavailable' });
    expect(order(simulation)).toEqual({ accepted: true });
    seconds(simulation, 23);
    expect(outposts(simulation).map((b) => b.kind).sort()).toEqual(['goldmine', 'tower']);
  });

  it('rebuilds a destroyed work before going further', () => {
    const simulation = match();
    raise(simulation, 2);
    simulation.entities.remove(outposts(simulation)[0].id);
    expect(simulation.upgrades.nextKind(VILLAGE)).toBe('tower');
  });

  it('has a tower that shoots with nobody inside and takes no archer in', () => {
    const simulation = match();
    raise(simulation);
    const [tower] = outposts(simulation);
    let enemy = null;
    for (let dx = 1; dx < 5 && !enemy; dx++) {
      if (simulation.entities.isFreeForUnit(tower.x - dx, tower.y, '')) enemy = simulation.entities.spawnUnit('red', 'worker', tower.x - dx, tower.y);
    }
    simulation.fog.update();
    seconds(simulation, 1);
    expect(enemy!.hp).toBeLessThan(enemy!.maxHp);
    const archer = simulation.instantSpawn('blue', 'archer', tower.x, tower.y + 3)!;
    expect(simulation.issueCommand({ type: 'garrison', team: 'blue', unitId: archer.id, buildingId: tower.id }).accepted).toBe(false);
  });

  it('gives a colonized village a barracks that adds room and trains', () => {
    const simulation = match();
    const room = simulation.production.getCapacity('blue').militaryCapacity;
    raise(simulation, 2);
    const barracks = outposts(simulation).find((b) => b.kind === 'barracks')!;
    expect(simulation.production.getCapacity('blue').militaryCapacity).toBe(room + 6);
    expect(simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks.id, unitKind: 'soldier' }).accepted).toBe(true);
  });

  it('lets an allied village keep more fighters instead of giving room', () => {
    const simulation = match('ally');
    const room = simulation.production.getCapacity('blue').militaryCapacity;
    raise(simulation, 2);
    const barracks = outposts(simulation).find((b) => b.kind === 'barracks')!;
    expect(simulation.production.getCapacity('blue').militaryCapacity).toBe(room);
    expect(simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks.id, unitKind: 'soldier' }).accepted).toBe(false);
    expect(simulation.villages.offerFor(VILLAGE, 'blue').levy.count).toBe(4 + 3);
    seconds(simulation, 200);
    expect(simulation.villages.stateOf(VILLAGE)!.levy.size).toBe(7);
  });

  it('pays 20 gold every 10 seconds from the mine, even in a sanctuary', () => {
    const simulation = match('colonize', 'tengui');
    raise(simulation, 3);
    for (const unit of simulation.entities.all()) if (unit.category === 'unit') simulation.entities.remove(unit.id);
    const gold = simulation.teams.blue.coins;
    const counted = simulation.stats.snapshot().blue;
    seconds(simulation, 50);
    expect(simulation.teams.blue.coins - gold).toBe(100);
    expect(JSON.stringify(simulation.stats.snapshot().blue)).not.toBe(JSON.stringify(counted));
  });

  it('hands the works to whoever takes the village, working under the new choice', () => {
    const simulation = match();
    raise(simulation, 3);
    const redRoom = simulation.production.getCapacity('red').militaryCapacity;
    hold(simulation, 'red', VILLAGE);
    expect(outposts(simulation).map((b) => b.team)).toEqual(['red', 'red', 'red']);
    expect(outposts(simulation).every((b) => simulation.map.cellAt(b.x, b.y)!.structureTeam === 'red')).toBe(true);
    // Nothing until the new owner chooses.
    expect(simulation.production.getCapacity('red').militaryCapacity).toBe(redRoom);
    choose(simulation, 'red', VILLAGE, 'colonize');
    expect(simulation.production.getCapacity('red').militaryCapacity).toBe(redRoom + 6);
  });

  it.each([['while the gold is on the way', 3], ['while it is going up', 14]] as const)(
    'finishes the work for the new owner when the village falls %s', (_label, wait) => {
      const simulation = match();
      order(simulation);
      seconds(simulation, wait);
      hold(simulation, 'red', VILLAGE);
      const gold = simulation.teams.blue.coins;
      seconds(simulation, 25 - wait);
      expect(outposts(simulation)).toMatchObject([{ kind: 'tower', team: 'red', underConstruction: false }]);
      expect(simulation.teams.blue.coins).toBeLessThan(gold + 100);
    });
});
