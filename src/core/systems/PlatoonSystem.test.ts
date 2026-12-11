import { describe, expect, it } from 'vitest';
import type { BuildingEntity } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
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
