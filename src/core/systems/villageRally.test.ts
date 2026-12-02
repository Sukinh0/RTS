import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';

function alliedVillage() {
  const simulation = new Simulation(1);
  const village = simulation.entities.all().find((e) => e.category === 'building' && e.kind === 'village')!;
  return { simulation, village };
}

describe('village rally point', () => {
  it('is accepted for a village and refused for the other side', () => {
    const { simulation, village } = alliedVillage();
    village.team = 'blue';
    expect(simulation.issueCommand({ type: 'set-rally-point', team: 'blue', buildingId: village.id, point: [50, 90] }).accepted).toBe(true);
    expect(simulation.production.getRallyPoint(village.id)).toEqual([50, 90]);
    expect(simulation.issueCommand({ type: 'set-rally-point', team: 'red', buildingId: village.id, point: [50, 90] }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
  });

  it('is dropped when the village changes hands', () => {
    const { simulation, village } = alliedVillage();
    village.team = 'blue';
    simulation.issueCommand({ type: 'set-rally-point', team: 'blue', buildingId: village.id, point: [50, 90] });
    simulation.villages.fall(village as never, 'red', 0);
    expect(simulation.production.getRallyPoint(village.id)).toBeNull();
  });
});

describe('village troops', () => {
  it('head for the village rally point instead of the base', () => {
    const { simulation, village } = alliedVillage();
    simulation.villages.fall(village as never, 'blue', 0);
    expect(simulation.issueCommand({ type: 'village-choice', team: 'blue', villageId: village.id, choice: 'ally' }).accepted).toBe(true);
    simulation.issueCommand({ type: 'set-rally-point', team: 'blue', buildingId: village.id, point: [village.x + 8, village.y] });
    simulation.advance(3000);
    const troops = simulation.entities.all().filter((e) => e.category === 'unit' && e.team === 'blue'
      && Math.abs(e.x - village.x) < 20 && Math.abs(e.y - village.y) < 20);
    expect(troops.length).toBeGreaterThan(0);
    simulation.advance(20000);
    for (const t of troops) expect(Math.abs(t.x - (village.x + 8)) + Math.abs(t.y - village.y)).toBeLessThanOrEqual(8);
  });
});
