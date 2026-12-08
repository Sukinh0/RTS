import { describe, expect, it } from 'vitest';
import type { Team } from '../../map/MapGrid';
import type { BuildingEntity, UnitEntity, UnitKind } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { choose, hold, seconds } from './testKit';

const VILLAGE = 'village-blue';

function match() {
  const simulation = new Simulation(1);
  simulation.setRace('blue', 'tengui');
  Object.assign(simulation.teams.blue, { coins: 5000, wood: 500, stone: 500 });
  return simulation;
}

function openGround(simulation: Simulation): [number, number] {
  for (let y = 5; y < 190; y++) {
    for (let x = 45; x < 150; x++) {
      if (simulation.entities.isAreaFreeForBuilding(x, y, 14, 7)) return [x + 1, y + 3];
    }
  }
  throw new Error('no open ground');
}

function put(simulation: Simulation, team: Team, kind: UnitKind, x: number, y: number): UnitEntity {
  const unit = simulation.entities.spawnUnit(team, kind, x, y);
  simulation.fog.update();
  return unit;
}

/** Room for fighters, since a hypnotized one needs a free place. */
function barracks(simulation: Simulation): void {
  const base = simulation.entities.get('blue-base')!;
  for (let dx = 6; dx < 20; dx++) {
    if (!simulation.entities.isAreaFreeForBuilding(base.x + dx, base.y, 3, 3)) continue;
    simulation.entities.createBuilding('blue', 'barracks', base.x + dx, base.y);
    return;
  }
  throw new Error('no room');
}

const hypnotize = (simulation: Simulation, hypnotist: UnitEntity, target: UnitEntity) =>
  simulation.issueCommand({ type: 'hypnotize', team: 'blue', unitId: hypnotist.id, targetId: target.id });

const works = (simulation: Simulation) => simulation.entities.all()
  .filter((e): e is BuildingEntity => e.category === 'building' && e.outpost === VILLAGE);

describe('a unit that is hypnotized in the middle of something', () => {
  it('is no longer hurt by the side that was attacking it', () => {
    const simulation = match();
    barracks(simulation);
    const [x, y] = openGround(simulation);
    const hypnotist = put(simulation, 'blue', 'hypnotist', x, y);
    const target = put(simulation, 'red', 'shieldbearer', x + 2, y);
    target.damage = 0;
    target.hp = target.maxHp = 500;
    const soldier = put(simulation, 'blue', 'soldier', x + 3, y);
    expect(simulation.issueCommand({ type: 'attack', team: 'blue', unitId: soldier.id, targetId: target.id }).accepted).toBe(true);
    expect(hypnotize(simulation, hypnotist, target).accepted).toBe(true);
    seconds(simulation, 2.1);
    expect(target.team).toBe('blue');
    const hp = target.hp;
    seconds(simulation, 8);
    expect(target.hp).toBe(hp);
    expect(simulation.combat.manualTargetFor(soldier.id)).toBeNull();
  });

  it('stops working for the side it left', () => {
    const simulation = match();
    const [x, y] = openGround(simulation);
    const hypnotist = put(simulation, 'blue', 'hypnotist', x, y);
    simulation.entities.map.setTerrain(x + 3, y, 'mine');
    const worker = put(simulation, 'red', 'worker', x + 2, y);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'mine', team: 'red', unitId: worker.id, target: [x + 3, y] })).toEqual({ accepted: true });
    const before = simulation.teams.red.coins;
    seconds(simulation, 31);
    expect(simulation.teams.red.coins).toBeGreaterThan(before);
    // Room for one more civilian.
    for (const unit of simulation.entities.all()) {
      if (unit.category === 'unit' && unit.team === 'blue' && unit.kind === 'worker') simulation.entities.remove(unit.id);
    }
    expect(hypnotize(simulation, hypnotist, worker).accepted).toBe(true);
    seconds(simulation, 2.1);
    expect(worker.team).toBe('blue');
    const stocks = { red: { ...simulation.teams.red }, blue: { ...simulation.teams.blue } };
    seconds(simulation, 65);
    // The old job is dropped: it pays neither side until a new order.
    expect(simulation.teams).toEqual(stocks);
  });

  it('goes to only one of two hypnotists', () => {
    const simulation = match();
    barracks(simulation);
    const [x, y] = openGround(simulation);
    const first = put(simulation, 'blue', 'hypnotist', x, y);
    const second = put(simulation, 'blue', 'hypnotist', x + 2, y + 1);
    const target = put(simulation, 'red', 'soldier', x + 2, y);
    target.damage = 0;
    expect(hypnotize(simulation, first, target).accepted).toBe(true);
    expect(hypnotize(simulation, second, target).accepted).toBe(true);
    seconds(simulation, 2.2);
    expect(target.team).toBe('blue');
    const recharges = [first, second]
      .map((h) => Math.round(simulation.abilities.rechargeSeconds(h.id, simulation.clock.ticks))).sort((a, b) => a - b);
    expect(recharges).toEqual([5, 12]);
  });

  it('never goes past the room for fighters with two hypnoses at once', () => {
    const simulation = match();
    barracks(simulation);
    const [x, y] = openGround(simulation);
    const room = simulation.production.getCapacity('blue').militaryCapacity;
    const hypnotists = [put(simulation, 'blue', 'hypnotist', x, y), put(simulation, 'blue', 'hypnotist', x, y + 2)];
    // The two hypnotists count too, so one place is left.
    for (let i = 0; i < room - 3; i++) put(simulation, 'blue', 'soldier', x + 6 + (i % 6), y - 3 + Math.floor(i / 6));
    const targets = [put(simulation, 'red', 'soldier', x + 2, y), put(simulation, 'red', 'soldier', x + 2, y + 2)];
    for (const target of targets) target.damage = 0;
    expect(hypnotize(simulation, hypnotists[0], targets[0]).accepted).toBe(true);
    expect(hypnotize(simulation, hypnotists[1], targets[1]).accepted).toBe(true);
    seconds(simulation, 2.2);
    expect(targets.filter((t) => t.team === 'blue')).toHaveLength(1);
    expect(simulation.production.getCapacity('blue').militaryUnits).toBe(room);
  });

  it('leaves no walk behind when the hypnotist dies on the way', () => {
    const simulation = match();
    barracks(simulation);
    const [x, y] = openGround(simulation);
    const hypnotist = put(simulation, 'blue', 'hypnotist', x, y);
    const target = put(simulation, 'red', 'soldier', x + 6, y);
    target.damage = 0;
    expect(hypnotize(simulation, hypnotist, target).accepted).toBe(true);
    simulation.entities.remove(hypnotist.id);
    seconds(simulation, 3);
    expect(simulation.abilities.pursuitOf(hypnotist.id)).toBeNull();
    expect(target.team).toBe('red');
  });
});

describe('village works when things go wrong', () => {
  function upgrading(waitSeconds: number) {
    const simulation = match();
    hold(simulation, 'blue', VILLAGE);
    choose(simulation, 'blue', VILLAGE, 'colonize');
    expect(simulation.issueCommand({ type: 'village-upgrade', team: 'blue', villageId: VILLAGE }).accepted).toBe(true);
    seconds(simulation, waitSeconds);
    return simulation;
  }

  it('finishes for whoever holds the village after it changes hands twice', () => {
    const simulation = upgrading(12);
    hold(simulation, 'red', VILLAGE);
    seconds(simulation, 2);
    hold(simulation, 'blue', VILLAGE);
    seconds(simulation, 12);
    expect(works(simulation)).toMatchObject([{ kind: 'tower', team: 'blue', underConstruction: false }]);
  });

  it('lets no builder take over the villagers\' work', () => {
    const simulation = upgrading(12);
    const [tower] = works(simulation);
    const builder = simulation.instantSpawn('blue', 'builder', tower.x - 1, tower.y)!;
    expect(simulation.issueCommand({ type: 'repair', team: 'blue', builderId: builder.id, buildingId: tower.id }))
      .toEqual({ accepted: false, reason: 'unsupported-building' });
  });

  it('can be ordered again when the foundation is destroyed, with the gold lost', () => {
    const simulation = upgrading(12);
    simulation.entities.remove(works(simulation)[0].id);
    seconds(simulation, 0.1);
    expect(simulation.upgrades.jobOf(VILLAGE)).toBeNull();
    expect(simulation.upgrades.nextKind(VILLAGE)).toBe('tower');
    const gold = simulation.teams.blue.coins;
    expect(simulation.issueCommand({ type: 'village-upgrade', team: 'blue', villageId: VILLAGE }).accepted).toBe(true);
    expect(simulation.teams.blue.coins).toBe(gold - 500);
  });

  it('drops what the village barracks was training when the village falls', () => {
    const simulation = match();
    hold(simulation, 'blue', VILLAGE);
    choose(simulation, 'blue', VILLAGE, 'colonize');
    for (let i = 0; i < 2; i++) {
      simulation.issueCommand({ type: 'village-upgrade', team: 'blue', villageId: VILLAGE });
      seconds(simulation, 23);
    }
    const barracksOfVillage = works(simulation).find((b) => b.kind === 'barracks')!;
    expect(simulation.issueCommand({
      type: 'produce', team: 'blue', buildingId: barracksOfVillage.id, unitKind: 'hypnotist',
    }).accepted).toBe(true);
    hold(simulation, 'red', VILLAGE);
    choose(simulation, 'red', VILLAGE, 'colonize');
    seconds(simulation, 12);
    expect(simulation.production.queueFor(barracksOfVillage.id)).toHaveLength(0);
    expect(simulation.entities.all().some((e) => e.kind === 'hypnotist')).toBe(false);
  });
});
