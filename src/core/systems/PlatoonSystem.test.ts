import { describe, expect, it } from 'vitest';
import type { BuildingEntity } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { BALANCE } from '../../config/balance';
import { PLATOON, canJoinPlatoon } from './PlatoonSystem';

function game(enabled = true) {
  const simulation = new Simulation(5);
  simulation.platoons.enabled = enabled;
  const base = simulation.entities.get('blue-base') as BuildingEntity;
  let placed = 0;
  const make = (kind: 'soldier' | 'archer' | 'shieldbearer' | 'scout' | 'worker' = 'soldier') => {
    const x = base.x + (placed % 12);
    const y = base.y + base.height + 2 + Math.floor(placed / 12);
    placed += 1;
    simulation.map.setTerrain(x, y, 'plain');
    const unit = simulation.entities.spawnUnit('blue', kind, x, y);
    simulation.platoons.onProduced(unit);
    return unit;
  };
  return { simulation, platoons: simulation.platoons, base, make };
}

describe('forming platoons', () => {
  it('makes the first unit a commander and puts the next ones in its platoon', () => {
    const { platoons, make } = game();
    const first = make();
    const second = make('archer');
    const third = make('shieldbearer');
    const platoon = platoons.platoonOf(first.id)!;
    expect(platoon.commanderId).toBe(first.id);
    expect(platoon.memberIds).toEqual([first.id, second.id, third.id]);
    expect(platoons.all('blue')).toHaveLength(1);
  });

  it('leaves the scout, workers and builders out', () => {
    const { platoons, make } = game();
    make('scout');
    make('worker');
    expect(platoons.all()).toHaveLength(0);
    expect(canJoinPlatoon('builder')).toBe(false);
    expect(canJoinPlatoon('hypnotist')).toBe(true);
  });

  it('opens a new platoon for the 13th unit', () => {
    const { platoons, make } = game();
    const units = Array.from({ length: PLATOON.max + 1 }, () => make());
    expect(platoons.platoonOf(units[0].id)!.memberIds).toHaveLength(PLATOON.max);
    const last = platoons.platoonOf(units[PLATOON.max].id)!;
    expect(last.commanderId).toBe(units[PLATOON.max].id);
    expect(platoons.all('blue')).toHaveLength(2);
  });

  it('does nothing while off', () => {
    const { platoons, make } = game(false);
    make();
    expect(platoons.all()).toHaveLength(0);
  });
});

describe('which sides use platoons', () => {
  it('can be limited to one side', () => {
    const { simulation, platoons } = game();
    platoons.teams = new Set(['blue']);
    const red = simulation.entities.spawnUnit('red', 'soldier', 100, 70);
    platoons.onProduced(red);
    expect(platoons.all('red')).toHaveLength(0);
  });
});

describe('commanders', () => {
  it('opens a new platoon around the chosen unit, which then takes the new units', () => {
    const { simulation, platoons, make } = game();
    const a = make();
    const b = make();
    expect(simulation.issueCommand({ type: 'set-commander', team: 'blue', unitId: b.id })).toEqual({ accepted: true });
    const c = make();
    expect(platoons.platoonOf(b.id)!.memberIds).toEqual([b.id, c.id]);
    expect(platoons.platoonOf(a.id)!.memberIds).toEqual([a.id]);
  });

  it('hands the command to the oldest member when the commander dies', () => {
    const { simulation, platoons, make } = game();
    const a = make();
    const b = make();
    const c = make();
    a.hp = 0;
    simulation.advance(100);
    const platoon = platoons.platoonOf(b.id)!;
    expect(platoon.commanderId).toBe(b.id);
    expect(platoon.memberIds).toEqual([b.id, c.id]);
  });

  it('takes no new units while the platoon is away from the base, and a new one opens', () => {
    const { platoons, base, make } = game();
    const a = make();
    a.x = base.x + 60;
    a.y = base.y + 60;
    const b = make();
    expect(platoons.platoonOf(b.id)!.id).not.toBe(platoons.platoonOf(a.id)!.id);
    a.x = base.x + 2;
    a.y = base.y + base.height + 1;
    expect(platoons.isAtBase(platoons.platoonOf(a.id)!)).toBe(true);
    const c = make();
    expect(platoons.platoonOf(c.id)!.id).toBe(platoons.platoonOf(b.id)!.id);
  });

  it('forms a platoon by hand, up to 12 units, and refuses scouts and the other side', () => {
    const { simulation, platoons, make } = game();
    const a = make();
    const b = make();
    const scout = make('scout');
    expect(simulation.issueCommand({ type: 'form-platoon', team: 'blue', unitIds: [b.id, a.id] })).toEqual({ accepted: true });
    expect(platoons.platoonOf(a.id)!.commanderId).toBe(b.id);
    expect(simulation.issueCommand({ type: 'form-platoon', team: 'blue', unitIds: [scout.id] }))
      .toEqual({ accepted: false, reason: 'not-platoon-unit' });
    expect(simulation.issueCommand({ type: 'form-platoon', team: 'red', unitIds: [a.id] }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
  });
});

describe('leaving the base needs no minimum', () => {
  const tooSmall = { accepted: false, reason: 'platoon-too-small' };

  function outside(base: { x: number; y: number }): [number, number] {
    return [base.x + 60, base.y];
  }

  it.each([1, 2, 3, PLATOON.max])('lets a platoon of %i leave the base freely', (count) => {
    const { simulation, base, make } = game();
    const units = Array.from({ length: count }, () => make());
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: units[0].id, destination: outside(base) })).not.toEqual(tooSmall);
    expect(simulation.issueCommand({ type: 'attack-move', team: 'blue', unitId: units[count - 1].id, destination: outside(base) }).accepted).toBe(true);
  });

  it('lets even a lone unit attack a target outside the base', () => {
    const { simulation, base, make } = game();
    const unit = make();
    const [x, y] = outside(base);
    const enemy = simulation.entities.spawnUnit('red', 'soldier', x, y);
    simulation.fog.update();
    expect(simulation.issueCommand({ type: 'attack', team: 'blue', unitId: unit.id, targetId: enemy.id })).not.toEqual(tooSmall);
  });
});

describe('the cohesive march of a complete platoon', () => {
  const min = BALANCE.platoons.cohesionMinUnits;

  it('gives no bonus below the minimum and the configured one at or above it', () => {
    const { platoons, make } = game();
    const units = Array.from({ length: min - 1 }, () => make());
    expect(units.every((unit) => platoons.marchMultiplier(unit) === 1)).toBe(true);
    const sixth = make();
    expect(platoons.isComplete(platoons.platoonOf(sixth.id)!)).toBe(true);
    expect(units.every((unit) => platoons.marchMultiplier(unit) === BALANCE.platoons.marchSpeedMultiplier)).toBe(true);
  });

  it('is lost far from the commander and in immediate contact with the enemy', () => {
    const { simulation, platoons, make } = game();
    const units = Array.from({ length: min }, () => make());
    const straggler = units[min - 1];
    straggler.x += BALANCE.platoons.cohesionRadius + 4;
    expect(platoons.marchMultiplier(straggler)).toBe(1);
    expect(platoons.marchMultiplier(units[1])).toBe(BALANCE.platoons.marchSpeedMultiplier);
    simulation.entities.spawnUnit('red', 'soldier', units[1].x, units[1].y + 2);
    expect(platoons.marchMultiplier(units[1])).toBe(1);
  });

  it('shortens the step of a complete platoon, and only theirs', () => {
    const firstStep = (count: number) => {
      const { simulation, base, make } = game();
      const units = Array.from({ length: count }, () => make());
      const walker = units[1];
      for (let x = walker.x - 2; x <= walker.x + 12; x += 1) simulation.map.setTerrain(x, walker.y, 'plain');
      expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: walker.id, destination: [walker.x + 10, walker.y] }).accepted).toBe(true);
      simulation.advance(100);
      void base;
      return walker.moveReadyTick - simulation.clock.ticks;
    };
    expect(firstStep(min)).toBeLessThan(firstStep(min - 1));
  });
});

describe('a platoon on defence', () => {
  const defending = { accepted: false, reason: 'platoon-defending' };

  function defended(count = 6) {
    const ctx = game();
    const units = Array.from({ length: count }, () => ctx.make());
    const platoon = ctx.platoons.platoonOf(units[0].id)!;
    const set = (mode: 'attack' | 'defense') =>
      ctx.simulation.issueCommand({ type: 'set-platoon-mode', team: 'blue', platoonId: platoon.id, mode });
    return { ...ctx, units, platoon, set };
  }

  it('refuses orders to leave the defended ground, even with a full platoon', () => {
    const { simulation, base, units, set } = defended();
    expect(set('defense')).toEqual({ accepted: true });
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: units[0].id, destination: [base.x + 40, base.y] })).toEqual(defending);
    expect(simulation.issueCommand({ type: 'attack-move', team: 'blue', unitId: units[1].id, destination: [base.x + 40, base.y] })).toEqual(defending);
  });

  it('lets it move inside the defended ground, and attack again once taken off defence', () => {
    const { simulation, base, units, set } = defended();
    set('defense');
    const inside: [number, number] = [base.x + 3, base.y + base.height + 5];
    simulation.map.setTerrain(inside[0], inside[1], 'plain');
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: units[0].id, destination: inside })).not.toEqual(defending);
    set('attack');
    expect(simulation.issueCommand({ type: 'move', team: 'blue', unitId: units[0].id, destination: [base.x + 40, base.y] })).not.toEqual(defending);
  });

  it('sends the members that are outside the defended ground back to the base', () => {
    const { simulation, base, units, set } = defended();
    const row = base.y + base.height + 2;
    for (let x = base.x; x <= base.x + 26; x += 1) {
      simulation.map.setTerrain(x, row, 'plain');
      simulation.map.setTerrain(x, base.y + base.height + 1, 'plain');
    }
    units[2].x = base.x + 25;
    units[2].y = row;
    expect(set('defense')).toEqual({ accepted: true });
    expect(units[2].moveTarget).not.toBeNull();
  });

  it('refuses an unknown platoon and one of the other side', () => {
    const { simulation, platoon } = defended();
    expect(simulation.issueCommand({ type: 'set-platoon-mode', team: 'blue', platoonId: 999, mode: 'defense' }))
      .toEqual({ accepted: false, reason: 'unknown-platoon' });
    expect(simulation.issueCommand({ type: 'set-platoon-mode', team: 'red', platoonId: platoon.id, mode: 'defense' }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
  });

  it('does not chase an enemy out of the defended ground, but does when on attack', () => {
    const { simulation, base, units, set } = defended();
    const guard = units[0];
    const row = base.y + base.height + 2;
    for (let x = base.x; x <= base.x + 30; x += 1) simulation.map.setTerrain(x, row, 'plain');
    guard.stance = 'alert';
    guard.x = base.x + 9;
    guard.y = row;
    const enemy = simulation.entities.spawnUnit('red', 'soldier', base.x + 14, row);
    enemy.stance = 'passive';
    set('defense');
    simulation.fog.update();
    for (let i = 0; i < 20; i += 1) simulation.advance(100);
    expect(guard.x).toBeLessThanOrEqual(base.x + 9);
    set('attack');
    for (let i = 0; i < 20; i += 1) simulation.advance(100);
    expect(guard.x).toBeGreaterThan(base.x + 9);
  });
});

describe('retreating', () => {
  it('sends the members home and, once the commander is back, the platoon takes new units again', () => {
    const { simulation, platoons, base, make } = game();
    const row = base.y + base.height + 2;
    for (let x = base.x; x <= base.x + 60; x += 1) {
      simulation.map.setTerrain(x, row, 'plain');
      simulation.map.setTerrain(x, base.y + base.height + 1, 'plain');
    }
    const a = make();
    const first = platoons.platoonOf(a.id)!;
    a.x = base.x + 50;
    a.y = row;
    const b = make();
    const second = platoons.platoonOf(b.id)!;
    expect(second.id).not.toBe(first.id);
    expect(simulation.issueCommand({ type: 'retreat-platoon', team: 'blue', platoonId: first.id })).toEqual({ accepted: true });
    expect(a.moveTarget).not.toBeNull();
    // Still away: the second platoon keeps taking units.
    const extra = (dx: number) => {
      const unit = simulation.entities.spawnUnit('blue', 'soldier', base.x + dx, base.y + base.height + 6);
      platoons.onProduced(unit);
      return unit;
    };
    for (let dx = 8; dx < 12; dx += 1) simulation.map.setTerrain(base.x + dx, base.y + base.height + 6, 'plain');
    expect(platoons.platoonOf(extra(8).id)!.id).toBe(second.id);
    // Back inside the base area.
    a.x = base.x + 4;
    a.y = base.y + base.height + 3;
    simulation.advance(100);
    expect(platoons.platoonOf(extra(9).id)!.id).toBe(first.id);
  });

  it('refuses an unknown platoon and one of the other side', () => {
    const { simulation, platoons, make } = game();
    const a = make();
    const platoon = platoons.platoonOf(a.id)!;
    expect(simulation.issueCommand({ type: 'retreat-platoon', team: 'blue', platoonId: 999 }))
      .toEqual({ accepted: false, reason: 'unknown-platoon' });
    expect(simulation.issueCommand({ type: 'retreat-platoon', team: 'red', platoonId: platoon.id }))
      .toEqual({ accepted: false, reason: 'wrong-owner' });
  });
});

describe('merging small platoons for the computer', () => {
  function fragmented() {
    const g = game();
    const a = [g.make(), g.make()];
    // Each of these opens a platoon of its own, as happens when the receiving platoon was out or retreating.
    const b = g.make();
    g.platoons.form({ type: 'form-platoon', team: 'blue', unitIds: [b.id] });
    const c = [g.make(), g.make(), g.make()];
    g.platoons.form({ type: 'form-platoon', team: 'blue', unitIds: c.map((u) => u.id) });
    return { ...g, a, b, c };
  }

  it('keeps platoons as they are when merging is not asked for (the player)', () => {
    const { platoons, simulation } = fragmented();
    simulation.advance(100);
    expect(platoons.all('blue').length).toBeGreaterThan(1);
  });

  it('folds the small platoons at the base into one that can leave', () => {
    const { platoons, simulation, a, b, c } = fragmented();
    platoons.mergeSmallFor('blue');
    simulation.advance(100);
    const all = platoons.all('blue');
    expect(all).toHaveLength(1);
    expect(all[0].memberIds.length).toBe(a.length + 1 + c.length);
    expect(all[0].memberIds.length).toBeGreaterThanOrEqual(BALANCE.platoons.cohesionMinUnits);
    expect(platoons.platoonOf(b.id)).toBe(all[0]);
  });

  it('never grows a platoon past the maximum', () => {
    const { platoons, simulation } = game();
    for (let i = 0; i < 4; i += 1) {
      const ids = [simulation.entities.spawnUnit('blue', 'soldier', 40 + i, 60), simulation.entities.spawnUnit('blue', 'soldier', 40 + i, 61)].map((u) => u.id);
      platoons.form({ type: 'form-platoon', team: 'blue', unitIds: ids });
    }
    platoons.mergeSmallFor('blue');
    simulation.advance(100);
    for (const platoon of platoons.all('blue')) expect(platoon.memberIds.length).toBeLessThanOrEqual(PLATOON.max);
  });
});
