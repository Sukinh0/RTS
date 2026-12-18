import type { CompositionFloors, FabioTuning } from './FabioController';

/**
 * The best IA 0.2 champion known so far (training ia-06, generation 19). The game uses it when
 * `public/ia-02.json` is missing, as on a clean deploy where no training has ever run.
 */
export const DEFAULT_CHAMPION_TUNING: Readonly<FabioTuning> = {
  attackArmyShift: 3,
  patienceShift: -360,
  counterArmy: 0,
  raidArmy: 10,
  attackRoute: 3,
  holdMiddle: 0,
  waveSize: 8,
  retreatMargin: 3,
  workersMid: 5,
  workersLate: 9,
  towers: 1,
  maxBarracks: 3,
  barricadeScreen: 6,
  barricadeSpacing: 2,
  shieldShift: -1,
  archerRatio: 0.6,
  knightRatio: 0.5,
  outposts: 4,
  wallRing: 0,
  builders: 1,
  villageGuard: 0,
  buildHands: 1,
};

/** The troop minimums the IA 0.2 trainings use (shieldbearers, archers, knights). */
export const IA02_FLOORS: Readonly<CompositionFloors> = { shieldbearer: 3, archer: 4, knight: 2 };
