import { describe, expect, it } from 'vitest';
import type { GameEntity } from '../entities/EntityStore';
import { EnemyFortification, MAX_SHIELDBEARERS } from './fortification';

const tower = (id: string, x: number, manned: boolean) => ({ id, category: 'building', kind: 'tower', team: 'red', x, y: 10, garrison: manned ? { id: 'a', kind: 'archer' } : null }) as unknown as GameEntity;
const wall = (id: string, x: number) => ({ id, category: 'building', kind: 'barricade', team: 'red', x, y: 12 }) as unknown as GameEntity;
const unseen = () => false;
const seen = () => true;

describe('enemy fortification', () => {
  it('starts at nothing and asks for nothing', () => {
    const fort = new EnemyFortification(); fort.enabled = true;
    expect(fort.level()).toBe(0);
    expect(fort.shieldsWanted(12)).toBe(0);
    expect(fort.groupWanted(5, 0)).toBe(5);
  });

  it('counts a manned tower double and a wall by the handful', () => {
    const fort = new EnemyFortification(); fort.enabled = true;
    fort.update([tower('t1', 1, true)], unseen);
    expect(fort.level()).toBe(2);
    expect(fort.fortified()).toBe(true);
    fort.update(Array.from({ length: 12 }, (_, i) => wall(`w${i}`, i)), unseen);
    expect(fort.level()).toBe(4);
  });

  it('asks for shieldbearers once fortified, capped, and a bigger group after failures', () => {
    const fort = new EnemyFortification(); fort.enabled = true;
    fort.update([tower('t1', 1, true), tower('t2', 5, true)], unseen);
    expect(fort.shieldsWanted(10)).toBe(4);
    expect(fort.shieldsWanted(100)).toBe(MAX_SHIELDBEARERS);
    expect(fort.groupWanted(5, 0)).toBe(5 + 3 * fort.level());
    expect(fort.groupWanted(5, 2)).toBe(fort.groupWanted(5, 0) + 4);
    expect(fort.groupWanted(5, 99)).toBe(fort.groupWanted(5, 0) + 8);
  });

  it('remembers out of sight, forgets what is seen to be gone, and can be switched off', () => {
    const fort = new EnemyFortification(); fort.enabled = true;
    fort.update([tower('t1', 1, true)], unseen);
    fort.update([], unseen);
    expect(fort.level()).toBe(2);
    fort.update([], seen);
    expect(fort.level()).toBe(0);
    fort.update([tower('t1', 1, true)], unseen);
    fort.enabled = false;
    expect(fort.level()).toBe(0);
  });
});
