/**
 * The four starting points of the league. Each keeps a few signature values
 * inside limits during training, so they cannot all turn into the same player.
 */
import { FABIO_ORIGINAL, type FabioTuning } from '../../core/ai/FabioController';
import { sanitizeFabio } from './genome';
import { QUALITY_WEIGHTS, type Quality } from './score';

export type ProfileId = 'fabio' | 'economista' | 'muralha' | 'cacador';

export interface Profile {
  id: ProfileId;
  name: string;
  idea: string;
  /** What this profile cares about most in a match, as weights that sum to 1. */
  goal: Readonly<Quality>;
  start: Readonly<FabioTuning>;
  /** Inclusive limits training must respect for this profile. */
  limits: Partial<Record<keyof FabioTuning, readonly [number, number]>>;
}

const from = (changes: Partial<FabioTuning>): FabioTuning => ({ ...FABIO_ORIGINAL, ...changes });

export const PROFILES: readonly Profile[] = [
  {
    id: 'fabio', name: 'Fabio', idea: 'O jogo descrito no questionário.',
    goal: QUALITY_WEIGHTS,
    start: FABIO_ORIGINAL, limits: {},
  },
  {
    id: 'economista', name: 'Economista', idea: 'Mais operários e quartéis; ataca depois, com mais tropas e em ondas.',
    goal: { untouched: 0.205, losses: 0.082, economy: 0.287, buildings: 0.123, kills: 0.041, vision: 0.082, speed: 0.18 },
    start: from({ workersMid: 8, workersLate: 11, maxBarracks: 4, attackArmyShift: 2, waveSize: 5, counterArmy: 6, retreatMargin: 2 }),
    limits: { workersMid: [7, 10], workersLate: [10, 12], maxBarracks: [3, 4] },
  },
  {
    id: 'muralha', name: 'Muralha', idea: 'Defende com torres e barricadas espaçadas, usa arqueiros e contra-ataca; pode evoluir torres avançadas, anel de barricadas e torre nas vilas.',
    goal: { untouched: 0.287, losses: 0.205, economy: 0.082, buildings: 0.205, kills: 0.041, vision: 0.0, speed: 0.18 },
    start: from({ towers: 2, barricadeScreen: 5, barricadeSpacing: 4, archerRatio: 1, shieldShift: 1, counterArmy: 5, attackRoute: 3 }),
    limits: { towers: [2, 3], barricadeScreen: [3, 6], barricadeSpacing: [3, 6], archerRatio: [0.6, 1.5], counterArmy: [5, 8] },
  },
  {
    id: 'cacador', name: 'Caçador', idea: 'Age cedo, ataca pelos lados, caça operários expostos e pressiona após defender.',
    goal: { untouched: 0.164, losses: 0.123, economy: 0.123, buildings: 0.041, kills: 0.246, vision: 0.123, speed: 0.18 },
    start: from({ attackArmyShift: -1, patienceShift: -210, raidArmy: 5, counterArmy: 5, attackRoute: 3, waveSize: 3, holdMiddle: 0, towers: 1, barricadeSpacing: 4 }),
    limits: { attackRoute: [1, 3], raidArmy: [5, 7], counterArmy: [5, 7], patienceShift: [-360, -120], barricadeSpacing: [3, 6] },
  },
];

export function profileById(id: string): Profile | undefined {
  return PROFILES.find((profile) => profile.id === id);
}

export function withinProfile(profile: Profile, tuning: Readonly<FabioTuning>): FabioTuning {
  const result: FabioTuning = { ...sanitizeFabio(tuning) };
  for (const [key, [min, max]] of Object.entries(profile.limits) as [keyof FabioTuning, readonly [number, number]][]) {
    result[key] = Math.min(max, Math.max(min, result[key]));
  }
  return result;
}
