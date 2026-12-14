import { euclid } from '../../map/euclid';
import type { Team } from '../../map/MapGrid';
import type { BuildingKind, UnitEntity } from '../entities/EntityStore';
import type { Simulation } from '../game/Simulation';

type BuildableKind = Extract<BuildingKind, 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower'>;

/** Barricades and towers are builder-only; houses and barracks also go to workers. */
export function canBuildKind(unit: UnitEntity, kind: BuildableKind): boolean {
  if (unit.kind === 'builder') return true;
  return unit.kind === 'worker' && (kind === 'house' || kind === 'barracks' || kind === 'archery' || kind === 'stable');
}

/**
 * The unit that should raise a building ordered from the village centre: the closest one that is
 * free, or else the closest one that is only walking or gathering. A unit that has just acted and
 * would refuse the order (cooldown) comes last. A unit already building is left
 * alone, so a new order never pulls a builder off a site. Returns null when nobody can do the job.
 */
export function pickBuilder(
  simulation: Simulation, team: Team, kind: BuildableKind, at: readonly [number, number],
): UnitEntity | null {
  const candidates = simulation.entities.all().filter((entity): entity is UnitEntity =>
    entity.category === 'unit' && entity.team === team && canBuildKind(entity, kind)
    && simulation.construction.taskFor(entity.id) === null);
  const distance = (unit: UnitEntity) => euclid(unit.x - at[0], unit.y - at[1]);
  const idle = (unit: UnitEntity) => simulation.economy.taskFor(unit.id) === null && !unit.moveTarget;
  const closest = (list: UnitEntity[]) => list.reduce<UnitEntity | null>(
    (best, unit) => (best === null || distance(unit) < distance(best) ? unit : best), null);
  const ready = (unit: UnitEntity) => simulation.clock.ticks >= unit.cooldownUntilTick;
  return closest(candidates.filter((unit) => idle(unit) && ready(unit)))
    ?? closest(candidates.filter(ready))
    ?? closest(candidates.filter(idle))
    ?? closest(candidates);
}
