/** Each troop is trained in its own building: barracks, archery and stable. */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import type { BuildingKind, UnitKind } from '../entities/EntityStore';
import { trainingBuildingFor } from '../entities/training';

const TROOPS: Array<[BuildingKind, UnitKind, boolean]> = [
  ['barracks', 'soldier', true], ['barracks', 'shieldbearer', true], ['barracks', 'archer', false],
  ['barracks', 'knight', false], ['barracks', 'scout', false],
  ['archery', 'archer', true], ['archery', 'soldier', false], ['archery', 'knight', false],
  ['stable', 'knight', true], ['stable', 'scout', true], ['stable', 'soldier', false], ['stable', 'archer', false],
];

describe('training buildings', () => {
  it.each(TROOPS)('%s and %s: accepted is %s', (building, unit, accepted) => {
    const simulation = new Simulation(1);
    const site = simulation.entities.createBuilding('blue', building, 60, 60);
    simulation.teams.blue.coins = 2000;
    const result = simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: site.id, unitKind: unit });
    expect(result.accepted).toBe(accepted);
    if (!result.accepted) expect(result.reason).toBe('invalid-unit-kind');
  });

  it('maps every military troop to one building', () => {
    expect(trainingBuildingFor('soldier')).toBe('barracks');
    expect(trainingBuildingFor('archer')).toBe('archery');
    expect(trainingBuildingFor('knight')).toBe('stable');
    expect(trainingBuildingFor('worker')).toBeNull();
    expect(trainingBuildingFor('ambusher', 'ambusher')).toBe('barracks');
  });

  it('each one adds the same military room as the barracks', () => {
    const simulation = new Simulation(1);
    const before = simulation.production.getCapacity('blue').militaryCapacity;
    simulation.entities.createBuilding('blue', 'archery', 60, 60);
    simulation.entities.createBuilding('blue', 'stable', 70, 60);
    expect(simulation.production.getCapacity('blue').militaryCapacity).toBe(before + 12);
  });

  it('a race\'s unique unit is trained at the barracks', () => {
    const simulation = new Simulation(1);
    simulation.setRace('blue', 'raffitz');
    simulation.teams.blue.coins = 2000;
    const barracks = simulation.entities.createBuilding('blue', 'barracks', 60, 60);
    const stable = simulation.entities.createBuilding('blue', 'stable', 70, 60);
    expect(simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks.id, unitKind: 'ambusher' }).accepted).toBe(true);
    expect(simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: stable.id, unitKind: 'ambusher' }).accepted).toBe(false);
  });
});
