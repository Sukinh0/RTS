import { describe, expect, it } from 'vitest';
import { TICKS_PER_SECOND } from '../../config/runtime';
import { Simulation } from '../game/Simulation';
import type { Team } from '../../map/MapGrid';
import type { BuildingEntity } from '../entities/EntityStore';

const seconds = (simulation: Simulation, count: number) => {
  for (let tick = 0; tick < count * TICKS_PER_SECOND && !simulation.result; tick += 1) simulation.advance(1000 / TICKS_PER_SECOND);
};

/** A free cell at least `from` cells away from the village, on the west side. */
function cellAt(simulation: Simulation, villageId: string, from: number, skip = 0): [number, number] {
  const village = simulation.entities.get(villageId) as BuildingEntity;
  let seen = 0;
  for (let ring = from; ring < from + 12; ring += 1) {
    for (let dy = -ring; dy <= village.height + ring; dy += 1) {
      for (const x of [village.x - ring, village.x + village.width - 1 + ring]) {
        const y = village.y + dy;
        if (simulation.entities.isFreeForUnit(x, y, '') && seen++ >= skip) return [x, y];
      }
    }
  }
  throw new Error('no free cell');
}

/** Puts a strong group next to a village and lets it fight until the village falls. */
function conquer(simulation: Simulation, team: Team, villageId: string, soldiers = 10): void {
  for (let index = 0; index < soldiers; index += 1) {
    const [x, y] = cellAt(simulation, villageId, 2, index);
    const unit = simulation.entities.spawnUnit(team, 'soldier', x, y);
    unit.hp = unit.maxHp = 200;
    unit.damage = 20;
  }
  simulation.fog.update();
  for (let tick = 0; tick < 60 * TICKS_PER_SECOND && simulation.entities.get(villageId)!.team !== team; tick += 1) {
    simulation.advance(1000 / TICKS_PER_SECOND);
  }
}

describe('villages', () => {
  it('start neutral, with a life bar from the map', () => {
    const simulation = new Simulation(1);
    const villages = simulation.villages.all();
    expect(villages.map((v) => v.id).sort()).toEqual(['village-blue', 'village-center-1', 'village-center-2', 'village-red']);
    expect(villages.every((v) => v.team === 'neutral')).toBe(true);
    expect(simulation.entities.get('village-center-1')!.maxHp).toBeGreaterThan(simulation.entities.get('village-blue')!.maxHp);
  });

  it('shoot whoever comes close, and nobody else', () => {
    const simulation = new Simulation(1);
    const [nx, ny] = cellAt(simulation, 'village-blue', 2);
    const [fx, fy] = cellAt(simulation, 'village-blue', 30);
    const near = simulation.entities.spawnUnit('blue', 'soldier', nx, ny);
    const far = simulation.entities.spawnUnit('red', 'soldier', fx, fy);
    simulation.fog.update();
    seconds(simulation, 6);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.hp).toBe(far.maxHp);
  });

  it('change hands instead of dying when the life bar runs out', () => {
    const simulation = new Simulation(1);
    conquer(simulation, 'blue', 'village-blue');
    const village = simulation.entities.get('village-blue');
    expect(village).toBeDefined();
    expect(village!.team).toBe('blue');
    expect(village!.hp).toBeGreaterThan(0);
    expect(simulation.villages.stateOf('village-blue')!.pending).toBe('blue');
  });

  it('only the winner can choose, and only once it has won', () => {
    const simulation = new Simulation(1);
    expect(simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: 'village-blue', choice: 'ally' }).accepted).toBe(false);
    conquer(simulation, 'blue', 'village-blue');
    expect(simulation.issueCommand({ type: 'village-choice', team: 'red', villageId: 'village-blue', choice: 'ally' }).accepted).toBe(false);
    expect(simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: 'village-blue', choice: 'colonize' }).accepted).toBe(true);
    expect(simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: 'village-blue', choice: 'ally' }).accepted).toBe(false);
  });

  it('colonized, they pay coins, wood and stone', () => {
    const simulation = new Simulation(1);
    conquer(simulation, 'blue', 'village-blue');
    simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: 'village-blue', choice: 'colonize' });
    const before = { ...simulation.teams.blue };
    seconds(simulation, 35);
    expect(simulation.teams.blue.coins).toBeGreaterThan(before.coins + 40);
    expect(simulation.teams.blue.wood).toBeGreaterThan(before.wood);
    expect(simulation.teams.blue.stone).toBeGreaterThan(before.stone);
  });

  it('allied, they hand over fighters outside the barracks limit and make new ones as they fall', () => {
    const simulation = new Simulation(1);
    conquer(simulation, 'blue', 'village-blue');
    const capacityBefore = simulation.production.getCapacity('blue').militaryUnits;
    simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: 'village-blue', choice: 'ally' });
    seconds(simulation, 100);
    const levy = simulation.villages.stateOf('village-blue')!.levy;
    expect(levy.size).toBe(4);
    // The ten soldiers that took the village count; the village's own fighters do not.
    expect(simulation.production.getCapacity('blue').militaryUnits).toBe(capacityBefore);
    const lost = [...levy][0];
    simulation.entities.remove(lost);
    seconds(simulation, 30);
    expect(simulation.villages.stateOf('village-blue')!.levy.size).toBe(4);
    expect(simulation.villages.stateOf('village-blue')!.levy.has(lost)).toBe(false);
  });

  it('keep the first choice of a side when it takes the village back', () => {
    const simulation = new Simulation(1);
    conquer(simulation, 'blue', 'village-blue');
    simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: 'village-blue', choice: 'ally' });
    for (const unit of simulation.entities.all()) if (unit.category === 'unit' && unit.team === 'blue') simulation.entities.remove(unit.id);
    conquer(simulation, 'red', 'village-blue');
    expect(simulation.entities.get('village-blue')!.team).toBe('red');
    expect(simulation.villages.stateOf('village-blue')!.pending).toBe('red');
    simulation.issueCommand({ type: 'village-choice', team: 'red', villageId: 'village-blue', choice: 'colonize' });
    for (const unit of simulation.entities.all()) if (unit.category === 'unit' && unit.team === 'red') simulation.entities.remove(unit.id);
    conquer(simulation, 'blue', 'village-blue');
    const state = simulation.villages.stateOf('village-blue')!;
    expect(state.pending).toBeNull();
    expect(state.choice).toBe('ally');
  });

  it('do not count the fighters they shoot down as the other side\'s kills', () => {
    const simulation = new Simulation(1);
    const [x, y] = cellAt(simulation, 'village-blue', 2);
    const unit = simulation.entities.spawnUnit('blue', 'soldier', x, y);
    unit.hp = 1;
    simulation.fog.update();
    seconds(simulation, 8);
    expect(simulation.entities.get(unit.id)).toBeUndefined();
    expect(simulation.stats.snapshot().red.troopsKilled).toBe(0);
  });
});
