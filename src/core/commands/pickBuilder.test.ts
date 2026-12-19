import { describe, expect, it, vi } from 'vitest';
import { Simulation } from '../game/Simulation';
import { canBuildKind, pickBuilder } from './pickBuilder';

function ground() {
  const simulation = new Simulation(5);
  for (let y = 60; y < 90; y += 1) for (let x = 90; x < 130; x += 1) simulation.map.setTerrain(x, y, 'plain');
  // The worker now builds everything, so the base's own starting workers must not compete in these cases.
  for (const entity of simulation.entities.all()) if (entity.category === 'unit') simulation.entities.remove(entity.id);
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

  it('picks a worker for every building, tower and barricade included', () => {
    const s = ground();
    const worker = spawn(s, 'worker', 110);
    for (const kind of ['house', 'barracks', 'archery', 'stable', 'barricade', 'tower'] as const) {
      expect(canBuildKind(worker, kind)).toBe(true);
      expect(pickBuilder(s, 'blue', kind, [112, 70])?.id).toBe(worker.id);
    }
  });

  it('still accepts the legacy builder, and never a fighter', () => {
    const s = ground();
    expect(canBuildKind(spawn(s, 'builder', 100), 'tower')).toBe(true);
    const soldier = s.entities.spawnUnit('blue', 'soldier', 102, 70);
    expect(canBuildKind(soldier, 'house')).toBe(false);
  });

  it('never picks a unit of the other side', () => {
    const s = ground();
    const enemy = spawn(s, 'builder', 112, 'red');
    spawn(s, 'worker', 100);
    const picked = pickBuilder(s, 'blue', 'house', [112, 70]);
    expect(picked?.team).toBe('blue');
    expect(picked?.id).not.toBe(enemy.id);
  });

  describe('gold miners are the last resort', () => {
    // Builders and a tower, so the base's own idle workers never compete.
    const working = (s: Simulation, kinds: Record<string, 'mine' | 'gather'>) => {
      const real = s.economy.taskFor.bind(s.economy);
      vi.spyOn(s.economy, 'taskFor').mockImplementation((id: string) =>
        (kinds[id] ? ({ kind: kinds[id] } as ReturnType<typeof real>) : real(id)));
    };

    it('takes a wood or stone gatherer over a closer gold miner', () => {
      const s = ground();
      const miner = spawn(s, 'builder', 111);
      const gatherer = spawn(s, 'builder', 95);
      working(s, { [miner.id]: 'mine', [gatherer.id]: 'gather' });
      expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(gatherer.id);
    });

    it('takes the closest of the gatherers', () => {
      const s = ground();
      const far = spawn(s, 'builder', 95);
      const near = spawn(s, 'builder', 108);
      working(s, { [far.id]: 'gather', [near.id]: 'gather' });
      expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(near.id);
    });

    it('still takes a free unit before any gatherer', () => {
      const s = ground();
      const gatherer = spawn(s, 'builder', 110);
      const free = spawn(s, 'builder', 95);
      working(s, { [gatherer.id]: 'gather' });
      expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(free.id);
    });

    it('takes a ready gold miner over a gatherer on cooldown, which would refuse the order', () => {
      const s = ground();
      const miner = spawn(s, 'builder', 111);
      const gatherer = spawn(s, 'builder', 95);
      gatherer.cooldownUntilTick = s.clock.ticks + 50;
      working(s, { [miner.id]: 'mine', [gatherer.id]: 'gather' });
      expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(miner.id);
    });

    it('keeps gold miners last among those on cooldown too', () => {
      const s = ground();
      const miner = spawn(s, 'builder', 111);
      const gatherer = spawn(s, 'builder', 95);
      miner.cooldownUntilTick = s.clock.ticks + 50;
      gatherer.cooldownUntilTick = s.clock.ticks + 50;
      working(s, { [miner.id]: 'mine', [gatherer.id]: 'gather' });
      expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(gatherer.id);
    });

    it('uses a gold miner when nobody else can build, the closest one', () => {
      const s = ground();
      const far = spawn(s, 'builder', 95);
      const near = spawn(s, 'builder', 110);
      working(s, { [far.id]: 'mine', [near.id]: 'mine' });
      expect(pickBuilder(s, 'blue', 'tower', [112, 70])?.id).toBe(near.id);
    });
  });
});
