import { BALANCE } from '../../config/balance';
import { RACE_CONFIG } from '../races/races';
import type { BuildingKind, UnitKind } from './EntityStore';

/** The buildings that train fighters; what each trains lives in `config/balance.v1.json`. */
export const TRAINING_BUILDINGS = ['barracks', 'archery', 'stable'] as const;
export type TrainingKind = (typeof TRAINING_BUILDINGS)[number];

/** What the designer sets per training building in balance.v1.json. */
export interface TrainingConfig {
  /** The common troops it trains. */
  trains: readonly UnitKind[];
  /** Whether a race's unique unit is trained here (unless the race config names another `trainedAt`). */
  trainsUnique: boolean;
  /** A building kind the team must already have ready before this one can be raised; null for none. */
  requiresBuilding: BuildingKind | null;
}

export function trainingConfig(kind: TrainingKind): TrainingConfig {
  return BALANCE.buildings[kind] as unknown as TrainingConfig;
}

export function isTrainingKind(kind: BuildingKind): kind is TrainingKind {
  return (TRAINING_BUILDINGS as readonly string[]).includes(kind);
}

/** The building a race's unique unit is trained at: its own `trainedAt`, else the building marked `trainsUnique`. */
function uniqueTrainer(unit: UnitKind): TrainingKind | null {
  const declared = (RACE_CONFIG.units as Record<string, { trainedAt?: string }>)[unit]?.trainedAt;
  if (declared && isTrainingKind(declared as BuildingKind)) return declared as TrainingKind;
  return TRAINING_BUILDINGS.find((kind) => trainingConfig(kind).trainsUnique) ?? null;
}

/** Where a troop is trained, read from the configuration. */
export function trainingBuildingFor(unit: UnitKind, unique: UnitKind | null = null): TrainingKind | null {
  if (unit === unique) return uniqueTrainer(unit);
  return TRAINING_BUILDINGS.find((kind) => trainingConfig(kind).trains.includes(unit)) ?? null;
}

export function buildingTrains(building: BuildingKind, unit: UnitKind, unique: UnitKind | null = null): boolean {
  return trainingBuildingFor(unit, unique) === building;
}

/** Every troop a building trains, the race's unique one included when it is made there. */
export function troopsOf(building: TrainingKind, unique: UnitKind | null = null): UnitKind[] {
  const troops = [...trainingConfig(building).trains];
  if (unique && uniqueTrainer(unique) === building && !troops.includes(unique)) troops.push(unique);
  return troops;
}

/** The building that must stand ready before this one may be raised, or null. */
export function requiredBuildingFor(kind: BuildingKind): BuildingKind | null {
  return isTrainingKind(kind) ? trainingConfig(kind).requiresBuilding ?? null : null;
}

/** Every troop any training building makes: what a village's barracks trains. */
export function allTrainableTroops(unique: UnitKind | null = null): UnitKind[] {
  const troops = TRAINING_BUILDINGS.flatMap((kind) => troopsOf(kind, unique));
  return [...new Set(troops)];
}
