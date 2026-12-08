import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import type { BuildingEntity } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { hold, seconds } from './testKit';

const VILLAGE = 'village-center-1';

function match() {
  const simulation = new Simulation(1);
  Object.assign(simulation.teams.blue, { coins: 5000, wood: 5000, stone: 500 });
  return simulation;
}

/** A free spot for a 2x2 building at about `distance` from the village centre, beyond the base's reach. */
function spotBeyondBase(simulation: Simulation, villageId: string, distance: number): [number, number] {
  const village = simulation.entities.get(villageId) as BuildingEntity;
  const base = simulation.entities.get('blue-base') as BuildingEntity;
  for (let y = 1; y < 199; y++) {
    for (let x = 1; x < 199; x++) {
      const toVillage = Math.hypot(x + 0.5 - (village.x + (village.width - 1) / 2), y + 0.5 - (village.y + (village.height - 1) / 2));
      const toBase = Math.hypot(x + 0.5 - (base.x + 1.5), y + 0.5 - (base.y + 1.5));
      if (Math.abs(toVillage - distance) < 1.5 && toBase > BALANCE.construction.maxDistanceFromBase + 2
        && simulation.entities.isAreaFreeForBuilding(x, y, 2, 2)) return [x, y];
    }
  }
  throw new Error('no spot');
}

function builderAt(simulation: Simulation, spot: [number, number]) {
  const builder = simulation.instantSpawn('blue', 'builder', spot[0] - 1, spot[1])
    ?? simulation.instantSpawn('blue', 'builder', spot[0], spot[1] - 1);
  if (!builder) throw new Error('no builder');
  simulation.fog.update();
  return builder;
}

const buildHouse = (simulation: Simulation, spot: [number, number], builderId: string) =>
  simulation.issueCommand({ type: 'build', team: 'blue', builderId, buildingKind: 'house', position: spot });

describe('village build reach', () => {
  it('refuses a far spot until a village is taken, then accepts it', () => {
    const simulation = match();
    const spot = spotBeyondBase(simulation, VILLAGE, 20);
    const builder = builderAt(simulation, spot);
    expect(buildHouse(simulation, spot, builder.id)).toEqual({ accepted: false, reason: 'out-of-build-range' });
    hold(simulation, 'blue', VILLAGE);
    simulation.fog.update();
    expect(buildHouse(simulation, spot, builder.id).accepted).toBe(true);
  });

  it('keeps a spot past the village radius out of reach', () => {
    const simulation = match();
    hold(simulation, 'blue', VILLAGE);
    simulation.fog.update();
    const spot = spotBeyondBase(simulation, VILLAGE, BALANCE.construction.maxDistanceFromVillage + 8);
    const builder = builderAt(simulation, spot);
    expect(buildHouse(simulation, spot, builder.id)).toEqual({ accepted: false, reason: 'out-of-build-range' });
  });

  it('hands the buildings to whoever takes the village, finished or not', () => {
    const simulation = match();
    hold(simulation, 'blue', VILLAGE);
    simulation.fog.update();
    const spot = spotBeyondBase(simulation, VILLAGE, 20);
    const builder = builderAt(simulation, spot);
    expect(buildHouse(simulation, spot, builder.id).accepted).toBe(true);
    seconds(simulation, 60);
    const house = simulation.entities.all().find((e): e is BuildingEntity => e.category === 'building'
      && e.kind === 'house' && e.anchor === VILLAGE)!;
    expect(house.underConstruction).toBe(false);
    const second = spotBeyondBase(simulation, VILLAGE, 25);
    const other = builderAt(simulation, second);
    expect(buildHouse(simulation, second, other.id)).toEqual({ accepted: true });
    seconds(simulation, 1);
    hold(simulation, 'red', VILLAGE);
    expect(house.team).toBe('red');
    const unfinished = simulation.entities.all().find((e): e is BuildingEntity => e.category === 'building'
      && e.anchor === VILLAGE && e.underConstruction)!;
    expect(unfinished.team).toBe('red');
    expect(simulation.construction.taskFor(other.id)).toBeNull();
    // Taking it back brings both home.
    hold(simulation, 'blue', VILLAGE);
    expect([house.team, unfinished.team]).toEqual(['blue', 'blue']);
  });

  it('leaves buildings of the base to their owner when a village falls', () => {
    const simulation = match();
    hold(simulation, 'blue', VILLAGE);
    const near = simulation.entities.all().filter((e) => e.category === 'building' && e.team === 'blue' && e.kind !== 'village' && !e.anchor && !e.outpost);
    hold(simulation, 'red', VILLAGE);
    expect(near.every((b) => b.team === 'blue')).toBe(true);
  });
});
