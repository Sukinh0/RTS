/** Each troop is trained in its own building: barracks, archery and stable. */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import type { BuildingKind, UnitKind } from '../entities/EntityStore';
import { BALANCE } from '../../config/balance';
import { RACE_CONFIG } from '../races/races';
import { requiredBuildingFor, trainingBuildingFor, troopsOf } from '../entities/training';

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

/** Edits one training building in the shared balance, then puts it back. */
function withConfig(building: 'barracks' | 'archery' | 'stable', patch: Record<string, unknown>, run: () => void): void {
  const config = BALANCE.buildings[building] as unknown as Record<string, unknown>;
  const before = { ...config };
  Object.assign(config, patch);
  try { run(); } finally { Object.assign(config, before); }
}

describe('training buildings are driven by balance.v1.json', () => {
  it('reads the shipped configuration: the barracks trains the lancer too', () => {
    expect(troopsOf('barracks')).toEqual(['soldier', 'shieldbearer', 'lancer']);
    expect(troopsOf('stable')).toEqual(['knight', 'scout']);
    expect(trainingBuildingFor('lancer')).toBe('barracks');
    expect(requiredBuildingFor('stable')).toBeNull();
  });

  it('moves a troop to another building by changing `trains` alone', () => {
    withConfig('archery', { trains: ['archer', 'scout'] }, () => {
      withConfig('stable', { trains: ['knight'] }, () => {
        const simulation = new Simulation(1);
        const archery = simulation.entities.createBuilding('blue', 'archery', 60, 60);
        simulation.teams.blue.coins = 2000;
        expect(trainingBuildingFor('scout')).toBe('archery');
        expect(simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: archery.id, unitKind: 'scout' }).accepted).toBe(true);
        const stable = simulation.entities.createBuilding('blue', 'stable', 70, 60);
        expect(simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: stable.id, unitKind: 'scout' }).accepted).toBe(false);
      });
    });
  });

  it('trains the unique unit where `trainsUnique` says, or where the race names `trainedAt`', () => {
    withConfig('barracks', { trainsUnique: false }, () => {
      withConfig('stable', { trainsUnique: true }, () => {
        expect(trainingBuildingFor('ambusher', 'ambusher')).toBe('stable');
        const units = RACE_CONFIG.units as Record<string, { trainedAt?: string }>;
        units.ambusher.trainedAt = 'archery';
        try {
          expect(trainingBuildingFor('ambusher', 'ambusher')).toBe('archery');
          expect(troopsOf('archery', 'ambusher')).toContain('ambusher');
          expect(troopsOf('stable', 'ambusher')).not.toContain('ambusher');
        } finally { delete units.ambusher.trainedAt; }
      });
    });
  });

  it('refuses a building whose `requiresBuilding` is not standing, until one is ready', () => {
    withConfig('stable', { requiresBuilding: 'archery' }, () => {
      const simulation = new Simulation(1);
      simulation.teams.blue.coins = 2000;
      simulation.teams.blue.wood = 2000;
      const order = () => simulation.issueCommand({
        type: 'build', team: 'blue', builderId: 'blue-worker-1', buildingKind: 'stable', position: [30, 90],
      });
      expect(requiredBuildingFor('stable')).toBe('archery');
      expect(order()).toEqual({ accepted: false, reason: 'missing-prerequisite-building' });
      const unfinished = simulation.entities.createBuilding('blue', 'archery', 60, 60, true);
      expect(order()).toEqual({ accepted: false, reason: 'missing-prerequisite-building' });
      unfinished.underConstruction = false;
      expect(order().accepted).toBe(true);
    });
  });
});
