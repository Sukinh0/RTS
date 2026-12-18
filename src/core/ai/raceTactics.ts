import { euclid } from '../../map/euclid';
import type { Point, Team } from '../../map/MapGrid';
import { landNear } from '../commands/landNear';
import { dispatchGroupMove } from '../commands/dispatchGroupMove';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { SeededRng } from '../game/SeededRng';
import type { Simulation } from '../game/Simulation';
import { RACE_CONFIG, RACES, type Race } from '../races/races';
import { mapCenter } from './mapPoints';

/** The three unique units are never part of the attack groups: each has its own job. */
export const SUPPORT_KINDS: readonly UnitKind[] = ['ambusher', 'hypnotist', 'strategist'];
export const isSupportKind = (kind: UnitKind): boolean => SUPPORT_KINDS.includes(kind);

/** Raffitz keep up to two ambushers, Puggnas and Tengui one unique unit each. */
export const AMBUSHERS_WANTED = 2;
/** Fighters the army needs before its unique unit is worth the coins. */
export const AMBUSHER_AFTER = 4;
export const STRATEGIST_AFTER = 6;
export const HYPNOTIST_AFTER = 6;
export const HYPNOTIST_MIN_COINS = 400;
/** Coins kept in the bank after a village upgrade. */
export const UPGRADE_RESERVE = 200;
/** Cells behind the army's centre where the strategist stands. */
export const STRATEGIST_BEHIND = 3;
/** Wounded fighters (share of their health) go back to a sanctuary. */
export const WOUNDED_SHARE = 0.35;
/** How far from the hypnotist a target may be before the spell is tried. */
export const HYPNOSIS_REACH = 9;
/** What the hypnotist takes first: the unit that is worth most on his side. */
export const HYPNOSIS_PRIORITY: readonly UnitKind[] = ['knight', 'archer', 'shieldbearer', 'ambusher', 'soldier'];

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => euclid(a.x - b.x, a.y - b.y);

/**
 * The race each side plays in a match with races: drawn from the seed alone, not from the side, so
 * the same seed played with the sides swapped gives each Fabio both races.
 */
export function assignRaces(seed: number): Record<Team, Race> {
  const rng = new SeededRng((seed ^ 0x7ace5eed) >>> 0);
  const pick = () => RACES[Math.min(RACES.length - 1, Math.floor(rng.next() * RACES.length))];
  return { blue: pick(), red: pick() };
}

export function uniqueKindOf(race: Race | null): 'ambusher' | 'hypnotist' | 'strategist' | null {
  return race === 'raffitz' ? 'ambusher' : race === 'tengui' ? 'hypnotist' : race === 'puggnas' ? 'strategist' : null;
}

export interface UniqueContext {
  /** Fighters that are not unique units, and unique units alive or in production. */
  fighters: number;
  alive: number;
  coins: number;
}

/** The unique unit to train now, or null. Raffitz: 1–2 ambushers; Puggnas: 1 strategist; Tengui: 1 hypnotist. */
export function uniqueWanted(race: Race | null, { fighters, alive, coins }: UniqueContext): UnitKind | null {
  const kind = uniqueKindOf(race);
  if (!kind) return null;
  if (kind === 'ambusher') return alive < AMBUSHERS_WANTED && fighters >= AMBUSHER_AFTER ? kind : null;
  if (kind === 'strategist') return alive < 1 && fighters >= STRATEGIST_AFTER ? kind : null;
  return alive < 1 && fighters >= HYPNOTIST_AFTER && coins >= HYPNOTIST_MIN_COINS ? kind : null;
}

/** Where ambusher number `index` waits: ahead of the base, alternating sides of the line to the centre. */
export function ambushSlot(simulation: Simulation, home: Point, index: number): Point {
  const [cx, cy] = mapCenter(simulation);
  const length = euclid(cx - home[0], cy - home[1]) || 1;
  const dx = (cx - home[0]) / length;
  const dy = (cy - home[1]) / length;
  const side = index % 2 === 0 ? 1 : -1;
  const ahead = 16 + 6 * Math.floor(index / 2);
  const x = Math.round(home[0] + dx * ahead - dy * 9 * side);
  const y = Math.round(home[1] + dy * ahead + dx * 9 * side);
  const clamp = (value: number, max: number) => Math.max(1, Math.min(max - 2, value));
  return landNear(simulation, clamp(x, simulation.map.width), clamp(y, simulation.map.height));
}

/** Parks each ambusher on its slot (it holds position by itself) and leaves the ones already there alone. */
export function placeAmbushers(simulation: Simulation, team: Team, ambushers: UnitEntity[], home: Point): void {
  ambushers.forEach((unit, index) => {
    const slot = ambushSlot(simulation, home, index);
    if (distance(unit, { x: slot[0], y: slot[1] }) <= 3) return;
    dispatchGroupMove(simulation, team, [unit.id], slot);
  });
}

/** The point `behind` cells from the army's centre, towards home. */
export function followPoint(simulation: Simulation, army: UnitEntity[], home: Point, behind: number): Point | null {
  if (army.length === 0) return null;
  const x = army.reduce((sum, u) => sum + u.x, 0) / army.length;
  const y = army.reduce((sum, u) => sum + u.y, 0) / army.length;
  const length = euclid(home[0] - x, home[1] - y) || 1;
  return landNear(simulation, Math.round(x + (home[0] - x) / length * behind), Math.round(y + (home[1] - y) / length * behind));
}

/** Strategist and hypnotist walk with the army, a few cells behind it. */
export function followArmy(simulation: Simulation, team: Team, unit: UnitEntity, army: UnitEntity[], home: Point, behind: number): void {
  const spot = followPoint(simulation, army, home, behind);
  if (!spot || distance(unit, { x: spot[0], y: spot[1] }) <= 2) return;
  dispatchGroupMove(simulation, team, [unit.id], spot);
}

/** Tries the spell on the best target in reach; the first order the game accepts wins. */
export function castHypnosis(simulation: Simulation, team: Team, hypnotist: UnitEntity, enemies: UnitEntity[]): boolean {
  if (simulation.abilities.channelOf(hypnotist.id, simulation.clock.ticks)) return false;
  const immune = RACE_CONFIG.units.hypnotist.immuneKinds as string[];
  const rank = (kind: UnitKind) => { const at = HYPNOSIS_PRIORITY.indexOf(kind); return at < 0 ? HYPNOSIS_PRIORITY.length : at; };
  const candidates = enemies
    .filter((e) => e.hp > 0 && !immune.includes(e.kind) && e.kind !== 'worker' && e.kind !== 'builder'
      && distance(e, hypnotist) <= HYPNOSIS_REACH)
    .sort((a, b) => rank(a.kind) - rank(b.kind) || distance(a, hypnotist) - distance(b, hypnotist) || (a.id < b.id ? -1 : 1));
  for (const target of candidates.slice(0, 3)) {
    if (simulation.issueCommand({ type: 'hypnotize', team, unitId: hypnotist.id, targetId: target.id }).accepted) return true;
  }
  return false;
}

/** Tengui: the wounded step back into a sanctuary circle, where they heal. */
export function retreatWounded(simulation: Simulation, team: Team, fighters: UnitEntity[]): Set<string> {
  const moved = new Set<string>();
  const circles = simulation.sanctuaries.circles(team);
  if (circles.length === 0) return moved;
  for (const unit of fighters) {
    if (unit.hp > unit.maxHp * WOUNDED_SHARE) continue;
    const inside = circles.some((c) => euclid(unit.x - c.x, unit.y - c.y) <= c.radius * 0.8);
    if (inside) { moved.add(unit.id); continue; }
    const nearest = circles.reduce((best, c) => (distance(unit, { x: c.x, y: c.y }) < distance(unit, { x: best.x, y: best.y }) ? c : best));
    dispatchGroupMove(simulation, team, [unit.id], landNear(simulation, Math.round(nearest.x), Math.round(nearest.y)));
    moved.add(unit.id);
  }
  return moved;
}

/** Pays for the next work of a village once the army is calm and stable and the bank has a cushion. */
export function upgradeVillage(
  simulation: Simulation, team: Team, race: Race | null, stable: boolean,
): boolean {
  if (!race || !stable) return false;
  if (simulation.teams[team].coins < RACE_CONFIG.villageUpgrades.cost + UPGRADE_RESERVE) return false;
  const villages = simulation.villages.all()
    .filter((village) => village.team === team && simulation.villages.stateOf(village.id)?.choice)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const village of villages) {
    if (simulation.issueCommand({ type: 'village-upgrade', team, villageId: village.id }).accepted) return true;
  }
  return false;
}
