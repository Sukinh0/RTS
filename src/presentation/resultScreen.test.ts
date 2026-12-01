import { describe, expect, it } from 'vitest';
import { MatchStats } from '../core/game/MatchStats';
import { duels, highlights, share } from './resultScreen';

function match() {
  const stats = new MatchStats();
  stats.killed('red', 'soldier');
  stats.killed('red', 'archer');
  stats.killed('blue', 'soldier');
  stats.produced('red', 'soldier');
  stats.collected('blue', 100, 40, 0);
  return stats.snapshot();
}

describe('result screen', () => {
  it('splits each bar by what both sides did, and in half when neither did anything', () => {
    const [kills, , , , stone] = duels(match());
    expect(share(kills!)).toBeCloseTo(2 / 3);
    expect(share(stone!)).toBe(0.5);
  });

  it('names who led in combat, army and economy', () => {
    expect(highlights(match()).map((item) => item.side)).toEqual(['you', 'enemy', 'you']);
    expect(highlights(new MatchStats().snapshot()).map((item) => item.side)).toEqual(['tie', 'tie', 'tie']);
  });
});
