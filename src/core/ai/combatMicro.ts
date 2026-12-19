import { BALANCE } from '../../config/balance';
import { euclid } from '../../map/euclid';
import type { Point, Team } from '../../map/MapGrid';
import { dispatchGroupAttack } from '../commands/dispatchGroupAttack';
import { landNear } from '../commands/landNear';
import { dispatchGroupMove } from '../commands/dispatchGroupMove';
import type { BuildingEntity, GameEntity, UnitEntity, UnitKind } from '../entities/EntityStore';
import type { Simulation } from '../game/Simulation';
import { isSupportKind } from './raceTactics';

/** The quick combat pass runs this often, only while a fighter of his is this close to a visible enemy. */
export const MICRO_INTERVAL_TICKS = 10;
export const MICRO_RANGE = 10;
/** Soldiers (range 2) and knights fight up close; archers (range 4) from behind. */
export const MELEE_RANGE = 2;
/** Most melee attackers on one 1×1 enemy; the rest take another target. */
export const MAX_MELEE_PER_TARGET = 3;
/** An archer on cooldown with a melee enemy this close steps back. */
export const KITE_TRIGGER = 2;
export const KITE_STEPS = 3;
/** Archers shoot first at what is worth most; the lower the rank, the sooner. */
export const FOCUS_PRIORITY: readonly UnitKind[] = ['hypnotist', 'strategist', 'archer', 'knight', 'soldier', 'ambusher', 'shieldbearer'];
/** A knight leaves a shieldbearer alone when one of these is within reach. */
export const SOFT_TARGETS: readonly UnitKind[] = ['archer', 'hypnotist', 'strategist', 'worker'];
/** Siege: at least this many of his fighters near the enemy base, against fewer defenders than half of them. */
export const SIEGE_GROUP = 6;
export const SIEGE_RADIUS = 18;
export const DEFENDER_RADIUS = 12;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => euclid(a.x - b.x, a.y - b.y);
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const isMelee = (unit: UnitEntity) => unit.range <= MELEE_RANGE && unit.damage > 0 && !isSupportKind(unit.kind);
const isArcher = (unit: UnitEntity) => unit.range > MELEE_RANGE && unit.damage > 0 && !isSupportKind(unit.kind);
const rank = (kind: UnitKind) => { const at = FOCUS_PRIORITY.indexOf(kind); return at < 0 ? FOCUS_PRIORITY.length : at; };

export const isMicroUnit = (unit: UnitEntity): boolean => isMelee(unit) || isArcher(unit);

/** True when some fighter of his is within the micro range of an enemy he can see. */
export function inContact(fighters: readonly UnitEntity[], enemies: readonly GameEntity[]): boolean {
  return fighters.some((u) => enemies.some((e) => dist(u, e) <= MICRO_RANGE));
}

/**
 * Spreads melee attackers over the enemy front line: each takes the closest enemy that has fewer than
 * `MAX_MELEE_PER_TARGET` attackers, and only when all are full does it join the least loaded one.
 * `load` holds the attackers each enemy has already (updated here). Returns attacker id → target id.
 */
export function splitTargets(
  melee: readonly UnitEntity[], enemies: readonly UnitEntity[], load: Map<string, number>,
  pickable: (attacker: UnitEntity, target: UnitEntity) => boolean = () => true,
): Map<string, string> {
  const orders = new Map<string, string>();
  for (const unit of [...melee].sort(byId)) {
    const options = enemies.filter((e) => e.hp > 0 && dist(unit, e) <= MICRO_RANGE && pickable(unit, e))
      .sort((a, b) => dist(unit, a) - dist(unit, b) || byId(a, b));
    if (options.length === 0) continue;
    const open = options.find((e) => (load.get(e.id) ?? 0) < MAX_MELEE_PER_TARGET);
    const least = options.reduce((best, e) => ((load.get(e.id) ?? 0) < (load.get(best.id) ?? 0) ? e : best));
    const target = open ?? least;
    load.set(target.id, (load.get(target.id) ?? 0) + 1);
    orders.set(unit.id, target.id);
  }
  return orders;
}

/** What a knight may attack: a shieldbearer only when no soft target is within reach outside a shieldbearer's taunt. */
export function knightMayHit(knight: UnitEntity, target: UnitEntity, enemies: readonly UnitEntity[]): boolean {
  if (target.kind !== 'shieldbearer') return true;
  const taunt = BALANCE.units.shieldbearer.tauntRadius;
  const shields = enemies.filter((e) => e.kind === 'shieldbearer' && e.hp > 0);
  const soft = enemies.some((e) => SOFT_TARGETS.includes(e.kind) && e.hp > 0 && dist(knight, e) <= MICRO_RANGE
    && !shields.some((s) => dist(s, e) <= taunt));
  return !soft;
}

/** The enemy all archers in range should shoot: highest value first, then the weakest, then the closest. */
export function focusTarget(archer: UnitEntity, enemies: readonly UnitEntity[]): UnitEntity | null {
  const inRange = enemies.filter((e) => e.hp > 0 && dist(archer, e) <= archer.range);
  if (inRange.length === 0) return null;
  return inRange.sort((a, b) => rank(a.kind) - rank(b.kind) || a.hp - b.hp || dist(archer, a) - dist(archer, b) || byId(a, b))[0];
}

/** Two or three cells straight away from the closest melee enemy, or null when nobody is that close. */
export function kiteSpot(simulation: Simulation, archer: UnitEntity, enemies: readonly UnitEntity[], tick: number): Point | null {
  if (tick >= archer.cooldownUntilTick) return null;
  const threats = enemies.filter((e) => e.hp > 0 && e.damage > 0 && e.range <= MELEE_RANGE && dist(archer, e) <= KITE_TRIGGER)
    .sort((a, b) => dist(archer, a) - dist(archer, b) || byId(a, b));
  if (threats.length === 0) return null;
  const near = threats[0];
  const length = dist(archer, near) || 1;
  const x = Math.round(archer.x + (archer.x - near.x) / length * KITE_STEPS);
  const y = Math.round(archer.y + (archer.y - near.y) / length * KITE_STEPS);
  return landNear(simulation, Math.max(1, Math.min(simulation.map.width - 2, x)), Math.max(1, Math.min(simulation.map.height - 2, y)));
}

/** Siege split: even positions go for the base, odd ones for the closest military building or worker near it. */
export function siegeOrders(
  group: readonly UnitEntity[], base: BuildingEntity, others: readonly GameEntity[],
): Map<string, string> {
  const orders = new Map<string, string>();
  const cutters = others.filter((e) => e.id !== base.id && e.hp > 0 && dist(e, base) <= SIEGE_RADIUS
    && (e.kind === 'worker' || e.kind === 'barracks' || e.kind === 'archery' || e.kind === 'stable'));
  [...group].sort(byId).forEach((unit, index) => {
    const aside = index % 2 === 1 ? cutters.slice().sort((a, b) => dist(unit, a) - dist(unit, b) || byId(a, b))[0] : undefined;
    orders.set(unit.id, (aside ?? base).id);
  });
  return orders;
}

/**
 * The fast combat pass. Melee fighters spread over the front line, archers focus one target and step back
 * from melee enemies while their weapon recovers, knights stay off shieldbearers when something softer is
 * in reach, and near the enemy base with few defenders the group splits to take the base and cut reinforcements.
 * `skip` holds the units that have another job (retreat, garrison, harass). Returns the orders given.
 */
export function combatMicro(
  simulation: Simulation, team: Team, tick: number, fighters: readonly UnitEntity[],
  visible: readonly GameEntity[], skip: ReadonlySet<string> = new Set(),
): number {
  const units = fighters.filter((u) => u.hp > 0 && isMicroUnit(u) && !skip.has(u.id));
  const enemyUnits = visible.filter((e): e is UnitEntity => e.category === 'unit' && e.team !== team && e.hp > 0);
  const enemyFighters = enemyUnits.filter((e) => e.damage > 0);
  if (!inContact(units, visible.filter((e) => e.team !== team))) return 0;
  let orders = 0;
  const attack = (unit: UnitEntity, targetId: string) => {
    if (simulation.combat.manualTargetFor(unit.id) === targetId) return;
    // Walks into range when it has to, which a bare attack order does not.
    if (dispatchGroupAttack(simulation, team, [unit.id], targetId).some((r) => r.result.accepted)) orders += 1;
  };

  const load = new Map<string, number>();
  const handled = new Set<string>();
  // Siege first: near his base the enemy has too few defenders for a fight, so the group splits.
  const base = visible.find((e): e is BuildingEntity => e.category === 'building' && e.team !== team && e.kind === 'base');
  if (base) {
    const group = units.filter((u) => dist(u, base) <= SIEGE_RADIUS);
    const defenders = enemyFighters.filter((e) => dist(e, base) <= DEFENDER_RADIUS).length;
    if (group.length >= SIEGE_GROUP && defenders * 2 < group.length) {
      for (const [id, targetId] of siegeOrders(group, base, visible.filter((e) => e.team !== team))) {
        const unit = group.find((u) => u.id === id)!;
        attack(unit, targetId);
        handled.add(id);
      }
    }
  }

  const melee = units.filter((u) => isMelee(u) && !handled.has(u.id));
  for (const unit of melee) {
    const current = simulation.combat.manualTargetFor(unit.id);
    if (current) load.set(current, (load.get(current) ?? 0) + 1);
  }
  const knights = melee.filter((u) => u.kind === 'knight');
  const others = melee.filter((u) => u.kind !== 'knight');
  const spread = splitTargets(others, enemyUnits, load);
  const knightOrders = splitTargets(knights, enemyUnits, load, (knight, target) => knightMayHit(knight, target, enemyUnits));
  for (const [id, targetId] of [...spread, ...knightOrders]) attack(melee.find((u) => u.id === id)!, targetId);

  for (const archer of units.filter((u) => isArcher(u) && !handled.has(u.id))) {
    // A taunted archer's blows land on the shieldbearer whatever it is told.
    if (simulation.combat.tauntFor(archer)) continue;
    const spot = kiteSpot(simulation, archer, enemyUnits, tick);
    if (spot) { dispatchGroupMove(simulation, team, [archer.id], spot); orders += 1; continue; }
    if (archer.moveTarget) continue;
    const target = focusTarget(archer, enemyUnits);
    if (target) attack(archer, target.id);
  }
  return orders;
}
