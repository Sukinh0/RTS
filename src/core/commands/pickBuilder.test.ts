import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { canBuildKind, pickBuilder } from './pickBuilder';

function ground() {
  const simulation = new Simulation(5);
  for (let y = 60; y < 90; y += 1) for (let x = 90; x < 130; x += 1) simulation.map.setTerrain(x, y, 'plain');
  return simulation;
}
const spawn = (s: Simulation, kind: 'builder' | 'worker', x: number, team: 'blue' | 'red' = 'blue') =>
  s.entities.spawnUnit(team, kind, x, 70);

describe('picking who builds from the village centre', () => {
  it('takes the closest free unit', () => {
    const s = ground();
    const far = spawn(s, 'builder', 95);
    const near = spawn(s, 'builder', 110);
    expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(near.id);
    expect(far.id).not.toBe(near.id);
  });

  it('prefers a free unit over a closer one that is walking', () => {
    const s = ground();
    const busy = spawn(s, 'builder', 110);
    busy.moveTarget = [100, 70];
    const free = spawn(s, 'builder', 95);
    expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(free.id);
  });

  it('falls back to a busy unit when every one is busy', () => {
    const s = ground();
    const busy = spawn(s, 'builder', 110);
    busy.moveTarget = [100, 70];
    expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(busy.id);
  });

  it('prefers a unit that can act now over a closer one still on cooldown', () => {
    const s = ground();
    const tired = spawn(s, 'builder', 110);
    tired.cooldownUntilTick = s.clock.ticks + 50;
    const ready = spawn(s, 'builder', 95);
    expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(ready.id);
    expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).not.toBe(tired.id);
  });

  it('never picks a worker for a tower or barricade, but does for a house', () => {
    const s = ground();
    const worker = spawn(s, 'worker', 110);
    expect(canBuildKind(worker, 'tower')).toBe(false);
    expect(pickBuilder(s, 'blue', 'tower', [112, 70])).toBeNull();
    expect(pickBuilder(s, 'blue', 'house', [112, 70])?.id).toBe(worker.id);
  });

  it('never picks a unit of the other side', () => {
    const s = ground();
    const enemy = spawn(s, 'builder', 112, 'red');
    const picked = pickBuilder(s, 'blue', 'house', [112, 70]);
    expect(picked?.team).toBe('blue');
    expect(picked?.id).not.toBe(enemy.id);
  });
});
