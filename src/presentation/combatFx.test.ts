import { describe, expect, it } from 'vitest';
import { COMBAT_FX, particles, seedFor, shade, teamShardColor } from './combatFx';

describe('combat particles', () => {
  it('are deterministic for the same place and progress', () => {
    const seed = seedFor(120.5, 64.25);
    expect(particles('burst', seed, 0.4)).toEqual(particles('burst', seed, 0.4));
    expect(particles('burst', seed, 0.4)).not.toEqual(particles('burst', seedFor(10, 10), 0.4));
  });

  it('start at the point of impact and fly outwards, fading out', () => {
    const seed = seedFor(50, 50);
    const early = particles('burst', seed, 0.05);
    const late = particles('burst', seed, 0.95);
    const reach = (list: ReturnType<typeof particles>) => Math.max(...list.map((p) => Math.hypot(p.x, p.y)));
    expect(reach(early)).toBeLessThan(reach(late));
    expect(reach(late)).toBeLessThanOrEqual(COMBAT_FX.burstReach + 0.001);
    expect(Math.max(...late.map((p) => p.alpha))).toBeLessThan(0.2);
  });

  it('shards rise first and fall back with gravity', () => {
    const seed = seedFor(7, 9);
    const mid = particles('shards', seed, 0.3);
    const end = particles('shards', seed, 1);
    expect(mid).toHaveLength(COMBAT_FX.shardCount);
    expect(Math.min(...mid.map((p) => p.y))).toBeLessThan(0);
    expect(Math.max(...end.map((p) => p.y))).toBeGreaterThan(Math.max(...mid.map((p) => p.y)));
  });

  it('chunks stay small and never produce invisible particles', () => {
    for (const progress of [0, 0.5, 1]) {
      for (const p of particles('chunks', seedFor(3, 4), progress, 1.4)) {
        expect(p.size).toBeGreaterThanOrEqual(1);
        expect(p.alpha).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('keeps team colours distinct and shade darkens', () => {
    expect(teamShardColor('blue')).not.toBe(teamShardColor('red'));
    expect(shade(0xffffff, 0.5)).toBe(0x808080);
  });
});
