import { describe, expect, it } from 'vitest';
import { MatchStats } from '../core/game/MatchStats';
import { otherSide, wantedSide } from './playerSide';
import { duels, highlights } from './resultScreen';

describe('player side', () => {
  it('is blue unless the address asks for red', () => {
    expect(wantedSide('')).toBe('blue');
    expect(wantedSide('?lado=azul')).toBe('blue');
    expect(wantedSide('?raca=tengui&lado=vermelho')).toBe('red');
    expect(otherSide('red')).toBe('blue');
  });

  it('counts "you" as the side that was played', () => {
    const stats = new MatchStats();
    stats.killed('blue', 'soldier');
    const kills = (side: 'blue' | 'red') => duels(stats.snapshot(), side)[0];
    expect([kills('red').you, kills('red').enemy]).toEqual([1, 0]);
    expect(highlights(stats.snapshot(), 'red')[0].side).toBe('you');
    expect(highlights(stats.snapshot(), 'blue')[0].side).toBe('enemy');
  });
});
