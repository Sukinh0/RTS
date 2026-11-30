import { describe, expect, it } from 'vitest';
import { hudIconSources, occupiedRuns, opaqueBounds } from './hudArt';

describe('hudArt', () => {
  it('separa as peças de um painel pelos vãos transparentes', () => {
    expect(occupiedRuns([false, true, true, false, true, false, false, true])).toEqual([[1, 2], [4, 1], [7, 1]]);
  });

  it('recorta a margem vazia ao redor de uma figura', () => {
    const solid = new Set(['2,1', '3,4']);
    expect(opaqueBounds((x, y) => (solid.has(`${x},${y}`) ? 255 : 0), 6, 6)).toEqual({ x: 2, y: 1, width: 2, height: 4 });
    expect(opaqueBounds(() => 0, 3, 3)).toBeNull();
  });

  it('tem imagem para cada unidade e construção das duas equipes', () => {
    const sources = hudIconSources();
    for (const team of ['blue', 'red']) {
      for (const kind of ['worker', 'builder', 'soldier', 'shieldbearer', 'archer', 'scout', 'base', 'house', 'barracks', 'tower', 'barricade']) {
        expect(sources[`${team}-${kind}`], `${team}-${kind}`).toBeDefined();
      }
    }
    expect(sources['blue-soldier'].file).toContain('Yellow Units');
  });
});
