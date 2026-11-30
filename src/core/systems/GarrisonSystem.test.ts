import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import { Simulation } from '../game/Simulation';
import type { BuildingEntity } from '../entities/EntityStore';
import { TOWER_GARRISON } from './GarrisonSystem';

function setup() {
  const simulation = new Simulation(1);
  const tower = simulation.entities.createBuilding('blue', 'tower', 40, 98);
  const archer = simulation.entities.spawnUnit('blue', 'archer', 34, 98);
  simulation.fog.update();
  const seconds = (value: number) => { for (let i = 0; i < value; i += 1) simulation.advance(1000); };
  const enter = () => simulation.issueCommand({ type: 'garrison', team: 'blue', unitId: archer.id, buildingId: tower.id });
  const leave = () => simulation.issueCommand({ type: 'ungarrison', team: 'blue', buildingId: tower.id });
  return { simulation, tower, archer, seconds, enter, leave };
}

describe('archer tower', () => {
  it('has the agreed numbers: longer reach than the archer on foot, two less damage', () => {
    expect(TOWER_GARRISON.range).toBeGreaterThan(BALANCE.units.archer.range);
    expect(TOWER_GARRISON.damage).toBe(BALANCE.units.archer.damage - 2);
  });

  it('takes the archer in after it walks there, still counting as a soldier, and lets it out', () => {
    const { simulation, tower, archer, seconds, enter, leave } = setup();
    const military = simulation.production.getCapacity('blue').militaryUnits;
    expect(enter()).toEqual({ accepted: true });
    expect(tower.garrison).toBeFalsy();
    seconds(10);
    expect(tower.garrison?.id).toBe(archer.id);
    expect(simulation.entities.get(archer.id)).toBeUndefined();
    expect(simulation.production.getCapacity('blue').militaryUnits).toBe(military);
    expect(leave()).toEqual({ accepted: true });
    expect(tower.garrison).toBeNull();
    expect(simulation.entities.get(archer.id)).toBe(archer);
    expect(Math.max(Math.abs(archer.x - 40.5), Math.abs(archer.y - 98.5))).toBeLessThanOrEqual(1.5);
    expect(leave()).toEqual({ accepted: false, reason: 'tower-empty' });
  });

  it('refuses other units, a second archer and unfinished or enemy towers', () => {
    const { simulation, tower, seconds, enter } = setup();
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 36, 100);
    const order = (unitId: string) => simulation.issueCommand({ type: 'garrison', team: 'blue', unitId, buildingId: tower.id });
    expect(order(soldier.id)).toEqual({ accepted: false, reason: 'not-archer' });
    tower.underConstruction = true;
    expect(enter()).toEqual({ accepted: false, reason: 'under-construction' });
    tower.underConstruction = false;
    enter();
    seconds(10);
    const other = simulation.entities.spawnUnit('blue', 'archer', 36, 96);
    expect(order(other.id)).toEqual({ accepted: false, reason: 'tower-occupied' });
    const theirs = simulation.entities.createBuilding('red', 'tower', 50, 90);
    expect(simulation.issueCommand({ type: 'garrison', team: 'blue', unitId: other.id, buildingId: theirs.id }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
  });

  it('gives up the walk when the archer gets another order', () => {
    for (const type of ['move', 'attack-move'] as const) {
      const { simulation, tower, archer, seconds, enter } = setup();
      enter();
      simulation.issueCommand({ type, team: 'blue', unitId: archer.id, destination: [30, 98] });
      expect(simulation.garrisons.isHeadingTo(archer.id)).toBeNull();
      seconds(15);
      expect(tower.garrison).toBeFalsy();
    }
  });

  it('shoots one enemy at a time within reach, every archer cooldown', () => {
    const { simulation, seconds, enter } = setup();
    enter();
    seconds(10);
    const near = simulation.entities.spawnUnit('red', 'soldier', 41 + TOWER_GARRISON.range, 98);
    const far = simulation.entities.spawnUnit('red', 'soldier', 41 + TOWER_GARRISON.range, 100);
    simulation.fog.update();
    seconds(1);
    expect(near.hp).toBe(near.maxHp - TOWER_GARRISON.damage);
    expect(far.hp).toBe(far.maxHp);
    seconds(BALANCE.units.archer.cooldownSeconds - 2);
    expect(near.hp).toBe(near.maxHp - TOWER_GARRISON.damage);
  });

  it('does nothing while empty, and going out and in does not reload it', () => {
    const { simulation, tower, seconds, enter, leave } = setup();
    const enemy = simulation.entities.spawnUnit('red', 'shieldbearer', 46, 98);
    simulation.fog.update();
    seconds(8);
    expect(enemy.hp).toBe(enemy.maxHp);
    enter();
    for (let i = 0; i < 300 && enemy.hp === enemy.maxHp; i += 1) simulation.advance(100);
    const hp = enemy.hp;
    leave();
    simulation.issueCommand({ type: 'garrison', team: 'blue', unitId: 'blue-archer-1', buildingId: tower.id });
    seconds(1);
    expect(enemy.hp).toBe(hp);
  });

  it('loses the archer when the tower falls', () => {
    const { simulation, tower, archer, seconds, enter } = setup();
    enter();
    seconds(10);
    tower.hp = 1;
    simulation.entities.spawnUnit('red', 'soldier', 42, 100);
    simulation.entities.spawnUnit('red', 'soldier', 39, 100);
    simulation.fog.update();
    // Soldiers hit the only thing around once the tower is all that is left.
    for (const enemy of simulation.entities.all()) {
      if (enemy.team === 'red' && enemy.category === 'unit' && enemy.kind === 'soldier') {
        simulation.issueCommand({ type: 'attack', team: 'red', unitId: enemy.id, targetId: tower.id });
      }
    }
    seconds(5);
    expect(simulation.entities.get(tower.id)).toBeUndefined();
    expect(simulation.entities.get(archer.id)).toBeUndefined();
    expect(simulation.production.getCapacity('blue').militaryUnits).toBe(0);
  });

  it('is answered by troops on the march that it can reach', () => {
    const { simulation, tower, seconds, enter } = setup();
    enter();
    seconds(10);
    const enemy = simulation.entities.spawnUnit('red', 'soldier', 52, 98);
    simulation.fog.update();
    simulation.issueCommand({ type: 'attack-move', team: 'red', unitId: enemy.id, destination: [30, 98] });
    seconds(15);
    const current = simulation.entities.get(tower.id) as BuildingEntity | undefined;
    expect(current === undefined || current.hp < current.maxHp).toBe(true);
  });
});
