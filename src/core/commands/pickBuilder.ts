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
 * The unit that should raise a building ordered from the village centre. Gold miners are the last
 * resort, since gold is the income that matters most. Among the rest: the closest one that is free,
 * then the closest one walking or gathering wood or stone. A unit that has just acted and would
 * refuse the order (cooldown) comes after the ones that can act now. A unit already building is left
 * alone, so a new order never pulls a builder off a site. Returns null when nobody can do the job.
 */
export function pickBuilder(
  simulation: Simulation, team: Team, kind: BuildableKind, at: readonly [number, number],
): UnitEntity | null {
  const candidates = simulation.entities.all().filter((entity): entity is UnitEntity =>
    entity.category === 'unit' && entity.team === team && canBuildKind(entity, kind)
    && simulation.construction.taskFor(entity.id) === null);
  const distance = (unit: UnitEntity) => euclid(unit.x - at[0], unit.y - at[1]);
  const mining = (unit: UnitEntity) => simulation.economy.taskFor(unit.id)?.kind === 'mine';
  const idle = (unit: UnitEntity) => simulation.economy.taskFor(unit.id) === null && !unit.moveTarget;
  const ready = (unit: UnitEntity) => simulation.clock.ticks >= unit.cooldownUntilTick;
  // Lower is better: gold last, then can act now, then free, then closest.
  const rank = (unit: UnitEntity): [number, number, number, number] =>
    [mining(unit) ? 1 : 0, ready(unit) ? 0 : 1, idle(unit) ? 0 : 1, distance(unit)];
  const better = (a: UnitEntity, b: UnitEntity) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i += 1) if (ra[i] !== rb[i]) return ra[i] < rb[i];
    return false;
  };
  return candidates.reduce<UnitEntity | null>((best, unit) => (best === null || better(unit, best) ? unit : best), null);
}
