import { euclid } from '../../map/euclid';
import type { GameEntity, UnitEntity, UnitKind } from '../entities/EntityStore';

/** Fighters that stay home while a harass group is out, and the earliest time it leaves (seconds). */
export const HARASS_HOME_GUARD = 4;
export const HARASS_AFTER_SECONDS = 120;
/** After a retreat the group waits this long before going again (seconds). */
export const HARASS_COOLDOWN_SECONDS = 90;
/** A harass trip longer than this ends at home, whatever it found (seconds). */
export const HARASS_MAX_SECONDS = 150;
/** Fast units first; the soldier fills in. */
export const HARASS_KINDS: readonly UnitKind[] = ['knight', 'ambusher', 'soldier'];

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => euclid(a.x - b.x, a.y - b.y);
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 2 raiders, or 3 once the army can spare them. */
export const harassSize = (available: number): number => (available >= HARASS_HOME_GUARD + 3 + 2 ? 3 : 2);

/** The units to send: knights, then ambushers, then soldiers; null when the home guard would be thinner than allowed. */
export function pickHarassers(free: readonly UnitEntity[]): UnitEntity[] | null {
  if (free.length < HARASS_HOME_GUARD + 2) return null;
  const size = harassSize(free.length);
  const ranked = free.filter((u) => HARASS_KINDS.includes(u.kind))
    .sort((a, b) => HARASS_KINDS.indexOf(a.kind) - HARASS_KINDS.indexOf(b.kind) || byId(a, b));
  return ranked.length >= size ? ranked.slice(0, size) : null;
}

/** The closest enemy worker that no garrisoned tower covers. */
export function harassTarget(
  from: { x: number; y: number }, enemies: readonly GameEntity[], covered: (e: { x: number; y: number }) => boolean,
): GameEntity | null {
  const workers = enemies.filter((e) => e.category === 'unit' && e.kind === 'worker' && e.hp > 0 && !covered(e));
  return workers.sort((a, b) => dist(from, a) - dist(from, b) || byId(a, b))[0] ?? null;
}

/** Falls back as soon as the defenders around the group outnumber it by one. */
export const harassShouldRetreat = (defendersNear: number, groupSize: number): boolean => defendersNear >= groupSize + 1;
