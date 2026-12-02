import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';

function setup() {
  const simulation = new Simulation(1);
  const worker = simulation.entities.spawnUnit('blue', 'worker', 40, 100);
  const builder = simulation.entities.spawnUnit('blue', 'builder', 42, 100);
  const soldier = simulation.entities.spawnUnit('blue', 'soldier', 44, 100);
  simulation.fog.update();
  return { simulation, worker, builder, soldier };
}

describe('safe point', () => {
  it('is kept per unit', () => {
    const { simulation, worker, builder } = setup();
    expect(simulation.issueCommand({ type: 'set-safe-point', team: 'blue', unitId: worker.id, point: [30, 100] }).accepted).toBe(true);
    expect(worker.safePoint).toEqual([30, 100]);
    expect(builder.safePoint ?? null).toBeNull();
  });

  it('is only for workers and builders', () => {
    const { simulation, soldier } = setup();
    expect(simulation.issueCommand({ type: 'set-safe-point', team: 'blue', unitId: soldier.id, point: [30, 100] }))
      .toEqual({ accepted: false, reason: 'not-civilian' });
  });

  it('cannot be set on an enemy unit', () => {
    const { simulation } = setup();
    const enemy = simulation.entities.spawnUnit('red', 'worker', 60, 100);
    expect(simulation.issueCommand({ type: 'set-safe-point', team: 'blue', unitId: enemy.id, point: [30, 100] }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
  });

  it('retreat is refused until a point is set', () => {
    const { simulation, worker } = setup();
    expect(simulation.issueCommand({ type: 'retreat-to-safe-point', team: 'blue', unitId: worker.id }))
      .toEqual({ accepted: false, reason: 'no-safe-point' });
  });

  it('sends the unit to its own safe point', () => {
    const { simulation, worker } = setup();
    simulation.issueCommand({ type: 'set-safe-point', team: 'blue', unitId: worker.id, point: [36, 100] });
    expect(simulation.issueCommand({ type: 'retreat-to-safe-point', team: 'blue', unitId: worker.id }).accepted).toBe(true);
    simulation.advance(10000);
    expect([worker.x, worker.y]).toEqual([36, 100]);
  });

  it('clears the point with null', () => {
    const { simulation, worker } = setup();
    simulation.issueCommand({ type: 'set-safe-point', team: 'blue', unitId: worker.id, point: [36, 100] });
    simulation.issueCommand({ type: 'set-safe-point', team: 'blue', unitId: worker.id, point: null });
    expect(worker.safePoint).toBeNull();
  });
});
