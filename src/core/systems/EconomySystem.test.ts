import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import { FIXED_STEP_MS, TICKS_PER_SECOND } from '../../config/runtime';
import { Simulation } from '../game/Simulation';

function advanceSeconds(simulation: Simulation, seconds: number): void {
  simulation.advance(FIXED_STEP_MS * TICKS_PER_SECOND * seconds);
}

describe('Fase 5 economy', () => {
  it('gives no gold to idle workers', () => {
    const simulation = new Simulation(1);
    advanceSeconds(simulation, 60);
    expect(simulation.teams.blue.coins).toBe(BALANCE.startingState.coins);
    expect(simulation.teams.red.coins).toBe(BALANCE.startingState.coins);
  });

  it('pays a mine cycle only after 30 complete seconds', () => {
    const simulation = new Simulation(1);
    expect(simulation.entities.moveUnit('blue-worker-1', 48, 92)).toBe(true);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'mine', team: 'blue', unitId: 'blue-worker-1', target: [48, 92] })).toEqual({ accepted: true });
    advanceSeconds(simulation, 29);
    expect(simulation.teams.blue.coins).toBe(BALANCE.startingState.coins);
    advanceSeconds(simulation, 1);
    expect(simulation.teams.blue.coins).toBe(BALANCE.startingState.coins + 80);
    expect(simulation.economy.taskFor('blue-worker-1')).toMatchObject({ kind: 'mine', phase: 'working', progressTicks: 0 });
  });

  it('loses incomplete mining progress when interrupted', () => {
    const simulation = new Simulation(1);
    simulation.entities.moveUnit('blue-worker-1', 48, 92);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'mine', team: 'blue', unitId: 'blue-worker-1', target: [48, 92] }).accepted).toBe(true);
    advanceSeconds(simulation, 15);
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: 'blue-worker-1', destination: [59, 62] }).accepted).toBe(true);
    expect(simulation.economy.taskFor('blue-worker-1')).toBeNull();
    advanceSeconds(simulation, 15);
    expect(simulation.teams.blue.coins).toBe(BALANCE.startingState.coins);
  });

  it('limits each mine to four workers', () => {
    const simulation = new Simulation(1);
    simulation.entities.moveUnit('blue-worker-1', 48, 92);
    simulation.entities.spawnUnit('blue', 'worker', 57, 61);
    simulation.entities.spawnUnit('blue', 'worker', 57, 62);
    simulation.entities.spawnUnit('blue', 'worker', 57, 63);
    simulation.fog.update();
    for (const id of ['blue-worker-1', 'blue-worker-2', 'blue-worker-3', 'blue-worker-4']) {
      expect(simulation.issueCommand({ type: 'mine', team: 'blue', unitId: id, target: [48, 92] }).accepted).toBe(true);
    }
    const fifth = simulation.entities.spawnUnit('blue', 'worker', 59, 63);
    expect(simulation.issueCommand({ type: 'mine', team: 'blue', unitId: fifth.id, target: [48, 92] }))
      .toEqual({ accepted: false, reason: 'mine-full' });
  });

  it('gathers to capacity, returns to base and deposits wood', () => {
    const simulation = new Simulation(1);
    expect(simulation.entities.moveUnit('blue-worker-1', 54, 84)).toBe(true);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: 'blue-worker-1', target: [54, 84] }).accepted).toBe(true);
    advanceSeconds(simulation, 10);
    expect(simulation.entities.get('blue-worker-1')).toMatchObject({ carriedWood: BALANCE.economy.wood.workerCapacity });
    expect(simulation.teams.blue.wood).toBe(BALANCE.startingState.wood);
    expect(simulation.teams.blue.coins).toBe(BALANCE.startingState.coins);
    advanceSeconds(simulation, 40);
    expect(simulation.teams.blue.wood).toBeGreaterThanOrEqual(BALANCE.startingState.wood + BALANCE.economy.wood.workerCapacity);
    expect(simulation.stats.snapshot().blue.woodCollected).toBe(simulation.teams.blue.wood - BALANCE.startingState.wood);
    expect(simulation.economy.taskFor('blue-worker-1')?.kind).toBe('gather');
    expect(simulation.map.cellAt(54, 84)?.terrain).toBe('plain');
  });

  it('depletes forest cell upon harvest and redirects worker to adjacent forest', () => {
    const simulation = new Simulation(1);
    expect(simulation.map.cellAt(54, 84)?.terrain).toBe('forest');
    simulation.entities.moveUnit('blue-worker-1', 54, 84);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: 'blue-worker-1', target: [54, 84] }).accepted).toBe(true);
    
    // Gathers for 10 seconds (20 wood = capacity)
    advanceSeconds(simulation, 10);
    const worker = simulation.entities.get('blue-worker-1');
    expect(worker?.category === 'unit' && worker.carriedWood).toBe(20);
    expect(simulation.map.cellAt(54, 84)?.terrain).toBe('plain');

    // Worker returns to base to deposit, then redirects to another forest cell
    advanceSeconds(simulation, 40);
    expect(simulation.teams.blue.wood).toBeGreaterThanOrEqual(BALANCE.startingState.wood + 20);
    expect((simulation.teams.blue.wood - BALANCE.startingState.wood) % 20).toBe(0);
    const task = simulation.economy.taskFor('blue-worker-1');
    expect(task?.kind).toBe('gather');
    expect(simulation.map.cellAt(task!.workCell[0], task!.workCell[1])?.terrain).toBe('forest');
    expect(task!.workCell).not.toEqual([54, 84]);

    // Redirection continues until a new command is issued
    advanceSeconds(simulation, 3);
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: 'blue-worker-1', destination: [25, 99] }).accepted).toBe(true);
    expect(simulation.economy.taskFor('blue-worker-1')).toBeNull();
  });

  it('rejects work orders for hidden or wrong terrain and nonworkers', () => {
    const simulation = new Simulation(1);
    simulation.map.setTerrain(100, 20, 'mine');
    expect(simulation.issueCommand({ type: 'mine', team: 'blue', unitId: 'blue-worker-1', target: [100, 20] }))
      .toEqual({ accepted: false, reason: 'invalid-destination' });
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: 'blue-worker-1', target: [25, 99] }))
      .toEqual({ accepted: false, reason: 'wrong-terrain' });
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 27, 99);
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: soldier.id, target: [25, 99] }))
      .toEqual({ accepted: false, reason: 'not-worker' });
  });

  it('gathers stone to capacity, returns to base and deposits stone', () => {
    const simulation = new Simulation(1);
    // (42, 70) is a stone deposit patch in map-test-01
    expect(simulation.map.cellAt(42, 70)?.terrain).toBe('stone');
    expect(simulation.entities.moveUnit('blue-worker-1', 42, 70)).toBe(true);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: 'blue-worker-1', target: [42, 70] }).accepted).toBe(true);
    
    // Gathers for 10 seconds (20 stone = capacity)
    advanceSeconds(simulation, 10);
    expect(simulation.entities.get('blue-worker-1')).toMatchObject({ carriedStone: BALANCE.economy.stone.workerCapacity });
    expect(simulation.teams.blue.stone).toBe(BALANCE.startingState.stone);
    expect(simulation.map.cellAt(42, 70)?.terrain).toBe('plain');

    // Worker returns to base to deposit, then redirects to another stone cell
    advanceSeconds(simulation, 40);
    expect(simulation.teams.blue.stone).toBeGreaterThanOrEqual(BALANCE.startingState.stone + BALANCE.economy.stone.workerCapacity);
    expect(simulation.stats.snapshot().blue.stoneCollected).toBe(simulation.teams.blue.stone - BALANCE.startingState.stone);
    const task = simulation.economy.taskFor('blue-worker-1');
    expect(task?.kind).toBe('gather');
    expect((task as { resourceKind?: string })?.resourceKind).toBe('stone');
  });

  it('depletes stone cell upon harvest and redirects worker to adjacent stone', () => {
    const simulation = new Simulation(1);
    expect(simulation.map.cellAt(27, 127)?.terrain).toBe('stone');
    simulation.entities.moveUnit('blue-worker-1', 27, 127);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: 'blue-worker-1', target: [27, 127] }).accepted).toBe(true);

    advanceSeconds(simulation, 10);
    const worker = simulation.entities.get('blue-worker-1');
    expect(worker?.category === 'unit' && worker.carriedStone).toBe(20);
    expect(simulation.map.cellAt(27, 127)?.terrain).toBe('plain');

    advanceSeconds(simulation, 40);
    expect(simulation.teams.blue.stone).toBeGreaterThanOrEqual(20);
    // Look at the moment it is heading to or working a cell, not hauling.
    for (let second = 0; second < 60 && simulation.economy.taskFor('blue-worker-1')?.kind === 'gather'
      && (simulation.economy.taskFor('blue-worker-1') as { phase: string }).phase === 'toBase'; second += 1) {
      advanceSeconds(simulation, 1);
    }
    const task = simulation.economy.taskFor('blue-worker-1');
    expect(task?.kind).toBe('gather');
    expect(simulation.map.cellAt(task!.workCell[0], task!.workCell[1])?.terrain).toBe('stone');
    expect(task!.workCell).not.toEqual([27, 127]);
  });

  it('garante que todos os recursos permanecem estritamente inteiros ao longo de avanços e coletas', () => {
    const simulation = new Simulation(1);
    for (let i = 0; i < 100; i += 1) {
      simulation.advance(FIXED_STEP_MS);
      expect(Number.isInteger(simulation.teams.blue.coins)).toBe(true);
      expect(Number.isInteger(simulation.teams.blue.wood)).toBe(true);
      expect(Number.isInteger(simulation.teams.blue.stone)).toBe(true);
      expect(Number.isInteger(simulation.teams.red.coins)).toBe(true);
      expect(Number.isInteger(simulation.teams.red.wood)).toBe(true);
      expect(Number.isInteger(simulation.teams.red.stone)).toBe(true);
    }
  });

  it('eats the ordered forest from the side nearest the base', () => {
    const simulation = new Simulation(1);
    const base = simulation.entities.get('blue-base')!;
    const reach = ([x, y]: readonly [number, number]) => Math.hypot(x - base.x, y - base.y);
    // A clean patch: a strip of forest running away from the base.
    const strip: (readonly [number, number])[] = [40, 41, 42, 43, 44, 45].map((x) => [x, 96]);
    for (let y = 80; y <= 112; y += 1) for (let x = 24; x <= 62; x += 1) simulation.map.setTerrain(x, y, 'plain');
    for (const [x, y] of strip) simulation.map.setTerrain(x, y, 'forest');
    expect(simulation.entities.moveUnit('blue-worker-1', 39, 96)).toBe(true);
    simulation.fog.update();
    // Ordered at the middle of the strip: that tree first, then back to the near edge.
    expect(simulation.issueCommand({ type: 'gather', team: 'blue', unitId: 'blue-worker-1', target: strip[2] }).accepted).toBe(true);
    const visited: (readonly [number, number])[] = [];
    for (let second = 0; second < 240; second += 1) {
      advanceSeconds(simulation, 1);
      const task = simulation.economy.taskFor('blue-worker-1');
      if (task && String(visited.at(-1)) !== String(task.workCell)) visited.push(task.workCell);
    }
    expect(visited[0]).toEqual(strip[2]);
    const later = visited.slice(1, 5).map(reach);
    expect(later.length).toBeGreaterThanOrEqual(3);
    expect(visited[1]).toEqual(strip[0]);
    expect(later).toEqual([...later].sort((a, b) => a - b));
  });
});
