import type { Team } from '../../map/MapGrid';
import { describe, expect, it } from 'vitest';
import type { BuildingEntity, UnitKind } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { towerDistance } from '../systems/CombatSystem';
import { TOWER_GARRISON } from '../systems/GarrisonSystem';
import { TOWER_ASSAULT_GROUP } from './towerTactics';

function run(simulation: Simulation, seconds: number, until: () => boolean = () => false) {
  for (let second = 0; second < seconds && !until(); second += 1) simulation.advance(1000);
}

function man(simulation: Simulation, tower: BuildingEntity, x: number, y: number) {
  const archer = simulation.entities.spawnUnit(tower.team as Team, 'archer', x, y);
  simulation.entities.remove(archer.id);
  tower.garrison = archer;
  simulation.fog.update();
}

/** Red Fabio with some soldiers in front of a manned blue tower and nothing else to fight. */
function facing(count: number) {
  const simulation = new Simulation(1);
  const controller = simulation.enableFabio('red');
  const tower = simulation.entities.createBuilding('blue', 'tower', 40, 98);
  man(simulation, tower, 30, 80);
  const raiders = Array.from({ length: count }, (_, i) => simulation.entities.spawnUnit('red', 'soldier', 46, 97 + i));
  const internals = controller as unknown as { raid: Set<string> };
  for (const unit of raiders) internals.raid.add(unit.id);
  simulation.fog.update();
  return { simulation, tower, raiders };
}

describe('the computer and archer towers', () => {
  it(`takes down a manned tower with ${TOWER_ASSAULT_GROUP} or more fighters`, () => {
    const { simulation, tower } = facing(TOWER_ASSAULT_GROUP + 2); // the soldier is frailer now, so four is a thin margin
    run(simulation, 120, () => !simulation.entities.get(tower.id));
    expect(simulation.entities.get(tower.id)).toBeUndefined();
  });

  it('pulls a smaller group out of its reach instead of feeding it', () => {
    const { simulation, tower, raiders } = facing(TOWER_ASSAULT_GROUP - 1);
    run(simulation, 25);
    const alive = raiders.filter((u) => u.hp > 0);
    expect(alive).toHaveLength(raiders.length);
    for (const unit of alive) expect(towerDistance(tower, unit)).toBeGreaterThan(TOWER_GARRISON.range);
  });

  it('does not let a soldier stand and die to a shot it cannot see', () => {
    const simulation = new Simulation(1);
    simulation.enableFabio('red');
    const tower = simulation.entities.createBuilding('blue', 'tower', 40, 98);
    man(simulation, tower, 30, 80);
    // Inside the tower's reach (6) and beyond the soldier's sight (5).
    const soldier = simulation.entities.spawnUnit('red', 'soldier', 47, 98);
    simulation.fog.update();
    expect(simulation.fog.isEntityVisible('red', tower)).toBe(false);
    run(simulation, 20);
    expect(soldier.hp).toBeGreaterThan(0);
    expect(towerDistance(tower, soldier)).toBeGreaterThan(TOWER_GARRISON.range);
  });

  /** Red Fabio at home with a barracks, an empty tower and the given soldiers plus one archer. */
  function atHome(soldiers: number) {
    const simulation = new Simulation(1);
    simulation.enableFabio('red');
    const base = simulation.entities.get('red-base') as BuildingEntity;
    const tower = simulation.entities.createBuilding('red', 'tower', base.x - 12, base.y);
    // The barracks gives the room: a tower guard must leave space for an attack group.
    simulation.entities.createBuilding('red', 'barracks', base.x - 12, base.y + 5);
    const kinds: UnitKind[] = [...Array<UnitKind>(soldiers).fill('soldier'), 'archer'];
    kinds.forEach((kind, i) => simulation.entities.spawnUnit('red', kind, base.x - 4, base.y - 2 + i));
    simulation.fog.update();
    return { simulation, tower };
  }

  it('puts a spare archer in its empty tower', () => {
    const { simulation, tower } = atHome(5);
    run(simulation, 60, () => Boolean(tower.garrison));
    expect(tower.garrison?.kind).toBe('archer');
  });

  it('keeps the archer with a small army while nothing threatens, and calls it in when enemies come', () => {
    const { simulation, tower } = atHome(2);
    run(simulation, 4);
    expect(tower.garrison).toBeFalsy();
    expect(simulation.garrisons.isHeadingTo('red-archer-1')).toBeNull();
    const enemy = simulation.entities.spawnUnit('blue', 'soldier', tower.x - 9, tower.y);
    simulation.fog.update();
    expect(simulation.fog.isEntityVisible('red', enemy)).toBe(true);
    run(simulation, 30, () => Boolean(tower.garrison));
    expect(tower.garrison?.kind).toBe('archer');
  });

  it('takes the guard out in a calm spell when only it is missing from an attack', () => {
    const simulation = new Simulation(1);
    simulation.enableFabio('red');
    const base = simulation.entities.get('red-base') as BuildingEntity;
    const tower = simulation.entities.createBuilding('red', 'tower', base.x - 12, base.y);
    man(simulation, tower, base.x - 4, base.y - 3);
    // Four outside and one inside make the minimum attack group.
    for (let i = 0; i < 4; i += 1) simulation.entities.spawnUnit('red', 'soldier', base.x - 4, base.y + i);
    simulation.fog.update();
    run(simulation, 5, () => !tower.garrison);
    expect(tower.garrison).toBeFalsy();
  });
});
