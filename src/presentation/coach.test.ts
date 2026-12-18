import { describe, expect, it } from 'vitest';
import { COACH_STEPS, closingShortcuts, coachDone, currentCoachStep, type CoachProgress } from './coach';

const start: CoachProgress = {
  selectedWorker: false, woodCollected: 0, coinsCollected: 0,
  barracksReady: false, barracksPlaced: false, troopsProduced: 0, enemyFound: false, enemyBaseDown: false,
};

describe('the practice coach', () => {
  it('starts by asking to select a worker', () => {
    expect(currentCoachStep(start)).toBe('select');
  });

  it('goes through select, wood, gold, build, train, explore and attack in that order', () => {
    const order: string[] = [];
    let progress = { ...start };
    const advance: Partial<CoachProgress>[] = [
      { selectedWorker: true }, { woodCollected: 5 }, { coinsCollected: 5 },
      { barracksPlaced: true }, { troopsProduced: 1 }, { enemyFound: true }, { enemyBaseDown: true },
    ];
    for (const change of advance) {
      order.push(currentCoachStep(progress));
      progress = { ...progress, ...change };
    }
    order.push(currentCoachStep(progress));
    expect(order).toEqual(['select', 'wood', 'gold', 'build', 'train', 'explore', 'attack', 'done']);
  });

  it('waits on the first open step even if a later one is already done', () => {
    expect(currentCoachStep({ ...start, coinsCollected: 9 })).toBe('select');
    expect(coachDone({ ...start, coinsCollected: 9 }).gold).toBe(true);
  });

  it('gives every step a short title, a reason and pictures for both devices', () => {
    for (const step of COACH_STEPS) {
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.text.length).toBeLessThanOrEqual(120);
      expect(step.hint(false).length).toBeGreaterThan(0);
      expect(step.hint(true).length).toBeGreaterThan(0);
    }
  });

  it('shows shortcuts only where there is a keyboard', () => {
    expect(closingShortcuts(false).length).toBeGreaterThan(0);
    expect(closingShortcuts(true)).toEqual([]);
  });
});
