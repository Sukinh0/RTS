import { describe, expect, it } from 'vitest';
import { hpTone, ratioOf, signature, stanceChip, stateChip, type SelectionView } from './selectionVisual';

describe('painel de seleção visual', () => {
  it('a cor da vida muda por faixa', () => {
    expect(hpTone(18, 18)).toBe('high');
    expect(hpTone(10, 22)).toBe('mid');
    expect(hpTone(4, 22)).toBe('low');
    expect(hpTone(0, 0)).toBe('low');
  });

  it('razão de progresso fica entre 0 e 1 e aguenta total zero', () => {
    expect(ratioOf(5, 10)).toBe(0.5);
    expect(ratioOf(50, 10)).toBe(1);
    expect(ratioOf(-3, 10)).toBe(0);
    expect(ratioOf(3, 0)).toBe(0);
  });

  it('cada estado tem texto e ícone, e a postura vira ficha só quando existe', () => {
    for (const key of ['idle', 'moving', 'combat', 'returning', 'taunted', 'tower', 'building', 'mine', 'wood', 'stone'] as const) {
      const chip = stateChip(key);
      expect(chip.label.length).toBeGreaterThan(3);
      expect(chip.glyph.length).toBeGreaterThan(0);
    }
    expect(stanceChip(undefined)).toBeNull();
    expect(stanceChip('Alerta')?.label).toBe('Alerta');
  });

  it('a assinatura só muda quando algo visível muda', () => {
    const base: SelectionView = { hp: { value: 10.2, max: 22 }, chips: [stateChip('idle')], bars: [], pieces: [] };
    expect(signature(base)).toBe(signature({ ...base, hp: { value: 10.4, max: 22 } }));
    expect(signature(base)).not.toBe(signature({ ...base, hp: { value: 9, max: 22 } }));
    expect(signature(base)).not.toBe(signature({ ...base, chips: [stateChip('combat')] }));
  });
});
