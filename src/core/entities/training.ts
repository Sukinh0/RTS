import type { BuildingKind, UnitKind } from './EntityStore';

/** The buildings that train fighters, each with the troops it is made for. */
export const TRAINING_BUILDINGS = ['barracks', 'archery', 'stable'] as const;
export type TrainingKind = (typeof TRAINING_BUILDINGS)[number];

const TRAINS: Record<TrainingKind, readonly UnitKind[]> = {
  barracks: ['soldier', 'shieldbearer', 'lancer'],
  archery: ['archer'],
  stable: ['knight', 'scout'],
};

export function isTrainingKind(kind: BuildingKind): kind is TrainingKind {
  return (TRAINING_BUILDINGS as readonly string[]).includes(kind);
}

/** Where a troop is trained. A race's unique unit is trained at the barracks. */
export function trainingBuildingFor(unit: UnitKind, unique: UnitKind | null = null): TrainingKind | null {
  if (unit === unique) return 'barracks';
  return TRAINING_BUILDINGS.find((kind) => TRAINS[kind].includes(unit)) ?? null;
}

export function buildingTrains(building: BuildingKind, unit: UnitKind, unique: UnitKind | null = null): boolean {
  return trainingBuildingFor(unit, unique) === building;
}
