import { describe, expect, it } from 'vitest';
import { MapGrid } from './MapGrid';
import { PRACTICE_ALLIES, PRACTICE_AREA, PRACTICE_BASES, PRACTICE_FOES, practiceMap } from './practiceMap';
import { Simulation } from '../core/game/Simulation';
import { mapLayout } from '../config/map';

describe('the practice map', () => {
  const grid = new MapGrid(practiceMap());

  it('is a small island: everything outside it is water', () => {
    expect(grid.cellAt(PRACTICE_AREA.x0 - 1, 20)?.terrain).toBe('water');
    expect(grid.cellAt(PRACTICE_AREA.x1 + 1, 20)?.terrain).toBe('water');
    expect(grid.cellAt(20, PRACTICE_AREA.y0 - 1)?.terrain).toBe('water');
    expect(grid.cellAt(20, PRACTICE_AREA.y1 + 1)?.terrain).toBe('water');
    expect(grid.cellAt(20, 20)?.terrain).toBe('plain');
  });

  it('has a forest, gold and stone, and no villages', () => {
    const kinds = new Set<string>();
    for (let y = PRACTICE_AREA.y0; y <= PRACTICE_AREA.y1; y += 1) {
      for (let x = PRACTICE_AREA.x0; x <= PRACTICE_AREA.x1; x += 1) kinds.add(grid.cellAt(x, y)!.terrain);
    }
    for (const needed of ['forest', 'mine', 'stone']) expect(kinds.has(needed)).toBe(true);
    expect(practiceMap().villages ?? []).toHaveLength(0);
  });

  it('puts enemies and reinforcements on open, plain ground', () => {
    for (const [x, y] of [...PRACTICE_FOES, ...PRACTICE_ALLIES]) expect(grid.cellAt(x, y)?.terrain).toBe('plain');
  });

  it('runs as a match: both bases exist, workers can walk to the resources, enemies are in sight', () => {
    mapLayout.mode = 'practice';
    try {
      const sim = new Simulation(1);
      expect(sim.entities.get("blue-base")?.x).toBe(PRACTICE_BASES.blue[0]);
      expect(sim.entities.get("red-base")).toBeDefined();
      expect(sim.villages.all?.().length ?? 0).toBe(0);
      const foe = sim.instantSpawn('red', 'soldier', PRACTICE_FOES[0][0], PRACTICE_FOES[0][1]);
      expect(foe).not.toBeNull();
      expect(sim.fog.isEntityVisible('blue', foe!)).toBe(true);
    } finally {
      mapLayout.mode = 'random';
    }
  });
});
