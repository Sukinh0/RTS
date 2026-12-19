/**
 * Three fixed opponents that play like people do: a rush, a raid and a boom. A champion has to beat
 * them as well as the original, so training cannot settle on a passive player, or one that a rush kills.
 */
import { FABIO_ORIGINAL, type FabioTuning } from '../../core/ai/FabioController';
import { sanitizeFabio } from './genome';

const from = (changes: Partial<FabioTuning>): FabioTuning => sanitizeFabio({ ...FABIO_ORIGINAL, ...changes });

/** Strikes early with what it has: few troops to leave, no patience, one wave after another. */
export const RUSHER_TUNING: Readonly<FabioTuning> = from({
  attackArmyShift: -2, patienceShift: -360, attackRoute: 0, holdMiddle: 0, waveSize: 3, retreatMargin: 5,
  workersMid: 5, workersLate: 6, towers: 0, maxBarracks: 4, barricadeScreen: 0, shieldShift: -1, archerRatio: 0.2,
});

/** Raids the workers with mobile units and flanks, and keeps few troops at home. */
export const RAIDER_TUNING: Readonly<FabioTuning> = from({
  attackArmyShift: 0, patienceShift: -210, counterArmy: 5, raidArmy: 8, attackRoute: 3, holdMiddle: 0,
  waveSize: 3, knightRatio: 0.9, archerRatio: 0.3, towers: 1, maxBarracks: 3, shieldShift: 0,
});

/** Builds up: many workers, towers and archers, attacks late with a big army. */
export const BOOM_VILLAGE_TUNING: Readonly<FabioTuning> = from({
  attackArmyShift: 4, patienceShift: 60, counterArmy: 6, raidArmy: 0, attackRoute: 0, waveSize: 6,
  workersMid: 9, workersLate: 12, towers: 3, outposts: 3, maxBarracks: 3, barricadeScreen: 4, barricadeSpacing: 3,
  archerRatio: 1.2, knightRatio: 0.2, villageGuard: 1, buildHands: 2,
});

export const SPARRING: readonly Readonly<FabioTuning>[] = [RUSHER_TUNING, RAIDER_TUNING, BOOM_VILLAGE_TUNING];
