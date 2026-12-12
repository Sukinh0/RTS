import { FABIO_ORIGINAL, type FabioTuning } from '../../core/ai/FabioController';

interface Gene { key: keyof FabioTuning; min: number; max: number; step: number; label: string }

/** Everything the training may change in Fabio, with its legal range. */
export const FABIO_GENES: readonly Gene[] = [
  { key: 'attackArmyShift', min: -3, max: 6, step: 1, label: 'Tropas a mais (ou a menos) para sair ao ataque' },
  { key: 'patienceShift', min: -360, max: 120, step: 30, label: 'Paciência antes de atacar (segundos a mais ou a menos)' },
  { key: 'counterArmy', min: 0, max: 10, step: 1, label: 'Contra-ataque após defender, com quantas tropas (0 = não)' },
  { key: 'raidArmy', min: 0, max: 10, step: 1, label: 'Ataque a operários expostos, com quantas tropas (0 = não)' },
  { key: 'attackRoute', min: 0, max: 3, step: 1, label: 'Caminho (0 centro, 1 norte, 2 sul, 3 alterna)' },
  { key: 'holdMiddle', min: 0, max: 1, step: 1, label: 'Deixa um soldado no meio do mapa' },
  { key: 'waveSize', min: 1, max: 8, step: 1, label: 'Tamanho dos reforços com boa economia' },
  { key: 'retreatMargin', min: 1, max: 7, step: 1, label: 'Inimigos a mais que fazem recuar' },
  { key: 'workersMid', min: 4, max: 10, step: 1, label: 'Operários no meio da partida' },
  { key: 'workersLate', min: 5, max: 12, step: 1, label: 'Operários no fim da partida' },
  { key: 'towers', min: 0, max: 3, step: 1, label: 'Torres' },
  { key: 'maxBarracks', min: 1, max: 4, step: 1, label: 'Máximo de quartéis' },
  { key: 'barricadeScreen', min: 0, max: 6, step: 1, label: 'Barricadas por frente' },
  { key: 'barricadeSpacing', min: 1, max: 6, step: 1, label: 'Espaço entre barricadas' },
  { key: 'shieldShift', min: -1, max: 3, step: 1, label: 'Escudeiros a mais (ou a menos)' },
  { key: 'archerRatio', min: 0, max: 1.5, step: 0.1, label: 'Arqueiros por soldado' },
  { key: 'knightRatio', min: 0, max: 1, step: 0.1, label: 'Cavaleiros por soldado (0 = não faz cavaleiros)' },
  { key: 'outposts', min: 0, max: 4, step: 1, label: 'Torres avançadas além das torres da base' },
  { key: 'wallRing', min: 0, max: 1, step: 1, label: 'Barricadas também nos lados das torres' },
  { key: 'builders', min: 1, max: 3, step: 1, label: 'Construtores' },
  { key: 'buildHands', min: 1, max: 4, step: 1, label: 'Operários em madeira e em pedra ao mesmo tempo' },
  { key: 'villageGuard', min: 0, max: 1, step: 1, label: 'Torre ao lado de cada vila conquistada' },
];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** Snaps to the gene's grid without leaving floating-point residue. */
const snap = (value: number, step: number) => Math.round(Math.round(value / step) * step * 100) / 100 + 0;

export function encodeFabio(tuning: Readonly<FabioTuning>): number[] {
  return FABIO_GENES.map((gene) => clamp((tuning[gene.key] - gene.min) / (gene.max - gene.min)));
}

export function decodeFabio(vector: readonly number[]): FabioTuning {
  const tuning: FabioTuning = { ...FABIO_ORIGINAL };
  FABIO_GENES.forEach((gene, i) => {
    tuning[gene.key] = snap(gene.min + clamp(vector[i]) * (gene.max - gene.min), gene.step);
  });
  return tuning;
}

/** Anything missing or out of range falls back to the original Fabio. */
export function sanitizeFabio(input: unknown): FabioTuning {
  const source = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const tuning: FabioTuning = { ...FABIO_ORIGINAL };
  for (const gene of FABIO_GENES) {
    const value = source[gene.key];
    if (typeof value === 'number' && value >= gene.min && value <= gene.max) tuning[gene.key] = snap(value, gene.step);
  }
  return tuning;
}
