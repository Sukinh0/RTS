import { describe, expect, it } from 'vitest';
import { STEPS, completed, currentStep, shouldShow, type Progress } from './firstSteps';

const none: Progress = {
  everSelectedWorker: false, coinsCollected: 0, woodCollected: 0, ownBuildings: 0, troopsProduced: 0, troopsKilled: 0,
};

describe('primeiros passos', () => {
  it('começa no primeiro passo e avança conforme o jogador faz cada coisa', () => {
    expect(currentStep(completed(none))).toBe('select');
    expect(currentStep(completed({ ...none, everSelectedWorker: true }))).toBe('gather');
    expect(currentStep(completed({ ...none, everSelectedWorker: true, woodCollected: 10 }))).toBe('build');
    expect(currentStep(completed({ ...none, everSelectedWorker: true, coinsCollected: 5, ownBuildings: 1 }))).toBe('train');
  });

  it('cada passo se marca sozinho, mesmo fora de ordem, e o cartão termina quando todos estão feitos', () => {
    const all: Progress = { everSelectedWorker: true, coinsCollected: 1, woodCollected: 0, ownBuildings: 2, troopsProduced: 3, troopsKilled: 1 };
    expect(Object.values(completed(all)).every(Boolean)).toBe(true);
    expect(currentStep(completed(all))).toBeNull();
    expect(completed({ ...none, troopsKilled: 2 }).fight).toBe(true);
    expect(completed({ ...none, troopsKilled: 2 }).select).toBe(false);
  });

  it('todo passo tem título, dica e ícone', () => {
    expect(new Set(STEPS.map((step) => step.id)).size).toBe(STEPS.length);
    for (const step of STEPS) {
      expect(step.title.length).toBeGreaterThan(3);
      expect(step.hint.length).toBeGreaterThan(3);
      expect(step.icon.length).toBeGreaterThan(0);
    }
  });

  it('só aparece em partida comum, e some quando foi fechado', () => {
    expect(shouldShow('', false)).toBe(true);
    expect(shouldShow('?raca=tengui', false)).toBe(true);
    expect(shouldShow('?noai=1', false)).toBe(false);
    expect(shouldShow('?sandbox=1', false)).toBe(false);
    expect(shouldShow('?fxdebug=1', false)).toBe(false);
    expect(shouldShow('', true)).toBe(false);
    expect(shouldShow('?dicas=0', false)).toBe(false);
    expect(shouldShow('?noai=1&dicas=1', true)).toBe(true);
  });
});
