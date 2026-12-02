/** Limit situations of movement and combat. */
import { describe, expect, it } from 'vitest';
import { FIXED_STEP_MS, TICKS_PER_SECOND } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import { dispatchGroupAttack } from '../commands/dispatchGroupAttack';
import { dispatchGroupMove } from '../commands/dispatchGroupMove';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { SeededRng } from '../game/SeededRng';
import { Simulation } from '../game/Simulation';

const seconds = (simulation: Simulation, count: number) => {
  for (let i = 0; i < Math.round(count * TICKS_PER_SECOND); i += 1) simulation.advance(FIXED_STEP_MS);
};

function put(simulation: Simulation, team: Team, kind: UnitKind, x: number, y = 99): UnitEntity {
  const unit = simulation.entities.spawnUnit(team, kind, x, y);
  simulation.fog.update();
  return unit;
}

const march = (simulation: Simulation, unit: UnitEntity, x: number, y = 99) => simulation.issueCommand({
  type: 'move', team: unit.team as Team, unitId: unit.id, destination: [x, y],
});

describe('an enemy standing on the destination', () => {
  it.each([['soldier'], ['shieldbearer'], ['worker']] as const)('ends the march of a %s beside it', (kind) => {
    const simulation = new Simulation(1);
    const walker = put(simulation, 'blue', kind, 28);
    expect(march(simulation, walker, 36).accepted).toBe(true);
    const enemy = put(simulation, 'red', 'shieldbearer', 36);
    enemy.stance = 'hold';
    seconds(simulation, 5);
    expect(walker.moveTarget).toBeNull();
    expect(Math.max(Math.abs(walker.x - 36), Math.abs(walker.y - 99))).toBeLessThanOrEqual(1);
  });

  it('leaves the soldier free to strike it', () => {
    const simulation = new Simulation(1);
    const walker = put(simulation, 'blue', 'soldier', 28);
    march(simulation, walker, 36);
    const enemy = put(simulation, 'red', 'shieldbearer', 36);
    enemy.stance = 'hold';
    seconds(simulation, 5);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
  });
});

describe('a taunt met in the middle of a march', () => {
  it('lets a plain march go through, and holds an attack-move until the shieldbearer falls', () => {
    for (const attackMove of [false, true]) {
      const simulation = new Simulation(1);
      const walker = put(simulation, 'blue', 'soldier', 28);
      const shield = put(simulation, 'red', 'shieldbearer', 34, 101);
      shield.stance = 'hold';
      shield.hp = 4;
      if (attackMove) dispatchGroupMove(simulation, 'blue', [walker.id], [42, 99], true);
      else march(simulation, walker, 42);
      seconds(simulation, 12);
      expect(Boolean(simulation.entities.get(shield.id))).toBe(!attackMove);
      expect([walker.x, walker.y]).toEqual([42, 99]);
    }
  });
});

describe('a fight that ends in the middle of an action', () => {
  it('frees every attacker when the shared target dies during their strike pause', () => {
    const simulation = new Simulation(1);
    const squad = [98, 99, 100].map((y) => put(simulation, 'blue', 'soldier', 30, y));
    const enemy = put(simulation, 'red', 'shieldbearer', 31);
    enemy.stance = 'hold';
    enemy.hp = 1;
    simulation.advance(FIXED_STEP_MS);
    expect(simulation.entities.get(enemy.id)).toBeUndefined();
    expect(squad.every((unit) => unit.moveReadyTick > simulation.clock.ticks)).toBe(true);
    for (const unit of squad) expect(march(simulation, unit, 26, unit.y).accepted).toBe(true);
    seconds(simulation, 3);
    expect(squad.map((unit) => unit.x)).toEqual([26, 26, 26]);
  });
});

/** Large battles under random orders. Whatever happens in them, these rules hold at every tick. */
describe('large chaotic battles', () => {
  const KINDS: UnitKind[] = ['soldier', 'archer', 'shieldbearer', 'scout', 'ambusher', 'strategist', 'worker'];

  function battle(seed: number) {
    const simulation = new Simulation(seed);
    const rng = new SeededRng(seed * 77);
    const pick = (count: number) => Math.floor(rng.next() * count);
    const [ox, oy] = (() => {
      for (let y = 40; y < 170; y++) {
        for (let x = 45; x < 140; x++) {
          if (simulation.entities.isAreaFreeForBuilding(x, y, 10, 10)) return [x - 5, y - 5];
        }
      }
      throw new Error('no open ground');
    })();
    for (const team of ['blue', 'red'] as const) {
      for (let placed = 0; placed < 18;) {
        const x = ox + pick(8) + (team === 'blue' ? 0 : 12);
        const y = oy + pick(20);
        if (!simulation.map.contains(x, y) || !simulation.entities.isFreeForUnit(x, y, '')) continue;
        simulation.entities.spawnUnit(team, KINDS[pick(KINDS.length)], x, y);
        placed += 1;
      }
    }
    simulation.fog.update();
    const units = () => simulation.entities.all().filter((e): e is UnitEntity => e.category === 'unit');
    const broken: string[] = [];
    const walked = new Map<string, { x: number; y: number; steps: Array<[number, number]> }>();
    for (let tick = 1; tick <= 20 * TICKS_PER_SECOND; tick += 1) {
      if (tick % (2 * TICKS_PER_SECOND) === 1) {
        for (const team of ['blue', 'red'] as const) {
          const ids = units().filter((u) => u.team === team && u.kind !== 'worker' && rng.next() < 0.6).map((u) => u.id);
          const goal: [number, number] = [ox + pick(20), oy + pick(20)];
          const order = pick(4);
          const foe = units().find((u) => u.team !== team);
          if (order < 2) dispatchGroupMove(simulation, team, ids, goal, order === 1);
          else if (order === 2 && foe) dispatchGroupAttack(simulation, team, ids, foe.id);
          else for (const unitId of ids) {
            simulation.issueCommand({ type: 'set-stance', team, unitId, stance: (['alert', 'hold', 'passive'] as const)[pick(3)] });
          }
        }
      }
      simulation.advance(FIXED_STEP_MS);
      const taken = new Set<string>();
      for (const unit of units()) {
        const where = `seed ${seed}, tick ${tick}, ${unit.id}`;
        const cell = `${unit.x},${unit.y}`;
        if (taken.has(cell)) broken.push(`${where}: two units in a cell`);
        taken.add(cell);
        if (simulation.entities.atCell(unit.x, unit.y)?.id !== unit.id) broken.push(`${where}: grid out of step`);
        if (!simulation.map.isPassable(unit.x, unit.y)) broken.push(`${where}: on blocked terrain`);
        const last = walked.get(unit.id) ?? { x: unit.x, y: unit.y, steps: [] };
        walked.set(unit.id, last);
        const distance = Math.max(Math.abs(unit.x - last.x), Math.abs(unit.y - last.y));
        if (distance === 0) continue;
        last.x = unit.x;
        last.y = unit.y;
        last.steps = [...last.steps.filter(([at]) => at > tick - 3 * TICKS_PER_SECOND), [tick, distance]];
        // Three seconds of walking, plus the most one pass through allies can cover.
        if (last.steps.reduce((sum, [, cells]) => sum + cells, 0) > unit.movement * 3 + 5) broken.push(`${where}: too fast`);
      }
    }
    const outcome = units().map((u) => `${u.id}:${u.x},${u.y},${u.hp}`).join(';');
    return { broken, outcome };
  }

  it.each([1, 2, 3, 4, 5, 6])('keeps the board consistent (seed %i)', (seed) => {
    expect(battle(seed).broken.slice(0, 5)).toEqual([]);
  });

  it('plays the same way twice from the same seed', () => {
    expect(battle(3).outcome).toBe(battle(3).outcome);
  });
});
