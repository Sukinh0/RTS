import { TICKS_PER_SECOND } from '../../config/runtime';
import { findPath, terrainHeuristic } from '../../map/findPath';
import type { Point } from '../../map/MapGrid';
import type { MoveCommand, CommandResult } from '../commands/MoveCommand';
import { EntityStore, type UnitEntity } from '../entities/EntityStore';

export interface MovementEvent {
  unitId: string;
  path: Point[];
  /** How long the step takes, so the drawing can slide over the same time. */
  durationTicks: number;
}
export interface MovementFailureEvent {
  unitId: string;
  reason: 'no-path' | 'invalid-destination';
}

/** A unit held this long by an ally in its way may pass through it. */
const PASS_AFTER_TICKS = 2;
/** The farthest cell of the route a unit may reach when passing through allies. */
const PASS_REACH = 5;
/** Cells of a cached route checked ahead; anything farther is handled when approached. */
const ROUTE_LOOKAHEAD = 2;
/** A search that found no way is not repeated for this long; it is the costliest one. */
const NO_ROUTE_RETRY_TICKS = 15;
/** Length of a common step: the side that claims cells first changes this often. */
const TURN_TICKS = 6;

/** One unit of each side at a time, so neither claims a whole front before the other. */
function interleave(first: UnitEntity[], second: UnitEntity[]): UnitEntity[] {
  const units: UnitEntity[] = [];
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    if (first[i]) units.push(first[i]);
    if (second[i]) units.push(second[i]);
  }
  return units;
}

/**
 * Civilians keep one rule for being busy: a step also starts their action cooldown, and
 * they take no new march while it runs. The economy, building and the computer players count on it.
 */
const busyWhileWalking = (unit: UnitEntity) => unit.kind === 'worker' || unit.kind === 'builder';

/**
 * Walks units one cell at a time: `movement` cells per `movementCooldownSeconds`.
 * Steps have their own timer (`moveReadyTick`), so troops are not held by the attack cooldown.
 */
/** Groups at least this big, travelling farther than this, search with the terrain distance field. */
const GUIDE_MIN_UNITS = 16;
const GUIDE_MIN_DISTANCE = 16;

export class MovementSystem {
  private readonly events: MovementEvent[] = [];
  private readonly failures: MovementFailureEvent[] = [];
  private speedLimitProvider?: (unit: UnitEntity) => number;
  private marchBonusProvider?: (unit: UnitEntity) => number;
  private readonly routes = new WeakMap<UnitEntity, {
    goal: Point; path: Point[] | null; x: number; y: number; spatial: number; navigation: number; blockedSinceTick?: number;
    searchedAtTick: number;
  }>();
  private readonly blockedSince = new WeakMap<UnitEntity, number>();
  private sortedRevision = -1;
  private turnOrder: UnitEntity[] = [];
  private turnOrderKey = '';
  private sortedUnits: UnitEntity[] = [];

  constructor(private readonly entities: EntityStore) {}

  setSpeedLimitProvider(provider: (unit: UnitEntity) => number): void {
    this.speedLimitProvider = provider;
  }

  /** A multiplier of 1 or more on the step cadence, for the marching bonus of a complete platoon. */
  setMarchBonusProvider(provider: (unit: UnitEntity) => number): void {
    this.marchBonusProvider = provider;
  }

  issue(command: MoveCommand, currentTick: number): CommandResult {
    const entity = this.entities.get(command.unitId);
    if (!entity || entity.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (entity.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    // A unit already marching may change its destination. A troop is never refused for its cooldown.
    if (busyWhileWalking(entity) && currentTick < entity.cooldownUntilTick && !entity.moveTarget) {
      return { accepted: false, reason: 'cooldown' };
    }
    const [x, y] = command.destination;
    if (!this.entities.map.contains(x, y) || !this.entities.isFreeForUnit(x, y, entity.id)) {
      return { accepted: false, reason: 'invalid-destination' };
    }
    if (entity.x === x && entity.y === y) return { accepted: false, reason: 'already-there' };
    // Dynamic congestion is explicitly allowed by this command contract. Checking a
    // dynamic path first did the same expensive search again at the next action.
    if (!this.hasStaticPath(entity, command.destination)) {
      return { accepted: false, reason: 'no-path' };
    }
    entity.moveTarget = [x, y];
    if (command.attackMove) {
      entity.attackMoveTarget = [x, y];
    }
    return { accepted: true };
  }

  update(currentTick: number): number {
    let moved = 0;
    // Whoever moves first takes the better cells, so the turn changes with every step.
    const firstTeam = Math.floor(currentTick / TURN_TICKS) % 2 === 0 ? 'blue' : 'red';
    if (this.sortedRevision !== this.entities.revision) {
      this.sortedUnits = this.entities.all().filter((entity): entity is UnitEntity => entity.category === 'unit')
        .sort((a, b) => a.id.localeCompare(b.id));
      this.sortedRevision = this.entities.revision;
    }
    // The interleaved order only changes with the roster or the turn, so it is cached.
    const orderKey = `${this.sortedRevision}|${firstTeam}`;
    if (this.turnOrderKey !== orderKey) {
      this.turnOrder = interleave(this.sortedUnits.filter(u => u.team === firstTeam), this.sortedUnits.filter(u => u.team !== firstTeam));
      this.turnOrderKey = orderKey;
    }
    const units = this.turnOrder;
    for (const entity of units) {
      if (!entity.moveTarget || currentTick < entity.moveReadyTick) continue;

      const [destX, destY] = entity.moveTarget;
      if (entity.x === destX && entity.y === destY) {
        entity.moveTarget = null;
        if (entity.attackMoveTarget && entity.attackMoveTarget[0] === destX && entity.attackMoveTarget[1] === destY) {
          entity.attackMoveTarget = null;
        }
        continue;
      }

      // A unit standing on the destination, ally or enemy, makes the march end beside it.
      // Left pending next to an enemy, the order would also keep the unit from striking.
      let effectiveGoal: Point = [destX, destY];
      const occupier = this.entities.atCell(destX, destY);
      if (occupier && occupier.id !== entity.id) {
        if (occupier.category === 'unit') {
          const distToGoal = Math.max(Math.abs(entity.x - destX), Math.abs(entity.y - destY));
          if (distToGoal <= 1) {
            entity.moveTarget = null;
            if (entity.attackMoveTarget && entity.attackMoveTarget[0] === destX && entity.attackMoveTarget[1] === destY) {
              entity.attackMoveTarget = null;
            }
            continue;
          }
          const freeNeighbor = this.findNearestFreeNeighbor(destX, destY, entity.id);
          if (freeNeighbor) {
            effectiveGoal = freeNeighbor;
          }
        }
      }

      const path = this.pathFor(entity, effectiveGoal, currentTick);
      if (!path || path.length < 2) {
        if (this.hasStaticPath(entity, effectiveGoal)) {
          // Path exists on map terrain, but is temporarily congested by friendly units.
          // Wait 2 ticks instead of cancelling the movement order.
          this.hold(entity, currentTick);
          continue;
        }
        this.failures.push({ unitId: entity.id, reason: 'no-path' });
        entity.moveTarget = null;
        continue;
      }

      const speed = this.speedLimitProvider ? Math.min(entity.movement, this.speedLimitProvider(entity)) : entity.movement;
      if (speed <= 0) continue;
      const stepped = this.step(entity, path, currentTick);

      if (stepped >= 1) {
        // Passing through allies covers more cells and costs the time of all of them.
        // The cohesive march shortens the step, but never past the formation's own speed limit.
        const bonus = speed >= entity.movement && this.marchBonusProvider ? Math.max(1, this.marchBonusProvider(entity)) : 1;
        const ticks = stepped * Math.max(1, Math.round(entity.movementCooldownSeconds * TICKS_PER_SECOND / speed / bonus));
        this.events.push({ unitId: entity.id, path: path.slice(0, stepped + 1), durationTicks: ticks });
        moved += 1;
        entity.moveReadyTick = currentTick + ticks;
        if (busyWhileWalking(entity)) {
          entity.cooldownUntilTick = Math.max(entity.cooldownUntilTick,
            currentTick + Math.round(entity.movementCooldownSeconds * TICKS_PER_SECOND));
        }
        this.blockedSince.delete(entity);
        if (entity.x === entity.moveTarget[0] && entity.y === entity.moveTarget[1]) {
          entity.moveTarget = null;
          if (entity.attackMoveTarget && entity.x === entity.attackMoveTarget[0] && entity.y === entity.attackMoveTarget[1]) {
            entity.attackMoveTarget = null;
          }
        }
      } else {
        // The way is taken for now. Wait a moment for it to clear.
        this.hold(entity, currentTick);
      }
    }
    return moved;
  }

  private hold(unit: UnitEntity, currentTick: number): void {
    if (!this.blockedSince.has(unit)) this.blockedSince.set(unit, currentTick);
    unit.moveReadyTick = currentTick + 2;
  }

  /** Moves to the next cell of the route and returns how many cells were covered (0 if none). */
  private step(unit: UnitEntity, path: Point[], currentTick: number): number {
    const [x, y] = path[1];
    if (this.entities.moveUnit(unit.id, x, y)) return 1;
    // Allies face to face or crossing would wait for each other forever.
    const since = this.blockedSince.get(unit);
    if (since === undefined || currentTick - since < PASS_AFTER_TICKS) return 0;
    for (let s = 2; s <= Math.min(PASS_REACH, path.length - 1); s++) {
      const between = this.entities.atCell(path[s - 1][0], path[s - 1][1]);
      if (between && (between.category !== 'unit' || between.team !== unit.team)) return 0;
      if (this.entities.moveUnit(unit.id, path[s][0], path[s][1])) return s;
    }
    return 0;
  }

  drainEvents(): MovementEvent[] {
    return this.events.splice(0);
  }

  drainFailures(): MovementFailureEvent[] {
    return this.failures.splice(0);
  }

  cancel(unitId: string): void {
    const entity = this.entities.get(unitId);
    if (entity && entity.category === 'unit') {
      entity.moveTarget = null;
      this.routes.delete(entity);
    }
  }

  private pathFor(unit: UnitEntity, goal: Point, currentTick: number): Point[] | null {
    if (!this.entities.map.hasStaticConnection([unit.x, unit.y], goal)) return null;
    const cached = this.routes.get(unit);
    const navigation = this.entities.map.navigationRevision;
    const spatial = this.entities.spatialRevision;
    if (cached && cached.goal[0] === goal[0] && cached.goal[1] === goal[1] && cached.navigation === navigation) {
      if (cached.x === unit.x && cached.y === unit.y && cached.spatial === spatial) return cached.path;
      if (!cached.path && cached.x === unit.x && cached.y === unit.y
        && currentTick - cached.searchedAtTick < NO_ROUTE_RETRY_TICKS) return null;
      if (cached.path) {
        const start = cached.path.findIndex(p => p[0] === unit.x && p[1] === unit.y);
        if (start >= 0 && this.routeIsFree(unit, cached.path, start)) {
          cached.path = cached.path.slice(start);
          cached.x = unit.x; cached.y = unit.y; cached.spatial = spatial;
          cached.blockedSinceTick = undefined;
          return cached.path;
        }
        const blocker = start >= 0 ? this.allyInTheWay(unit, cached.path, start) : null;
        // A walking ally will be gone in a moment: keep the route and let the step wait for it.
        if (blocker?.moveTarget) {
          cached.path = cached.path.slice(start);
          cached.x = unit.x; cached.y = unit.y; cached.spatial = spatial;
          cached.blockedSinceTick = undefined;
          return cached.path;
        }
        if (blocker) {
          cached.blockedSinceTick ??= currentTick;
          if (currentTick - cached.blockedSinceTick < 8) {
            this.entities.map.diagnostics?.record('allyCongestionWaits', 0);
            return null;
          }
        }
      }
    }
    // The static distance field amortizes the many searches a group makes toward one region.
    const useGuide = this.sortedUnits.length >= GUIDE_MIN_UNITS && Math.max(Math.abs(goal[0] - unit.x), Math.abs(goal[1] - unit.y)) > GUIDE_MIN_DISTANCE
      && this.entities.map.isPassable(unit.x, unit.y);
    const canEnter = (x: number, y: number): boolean => {
      if (!this.entities.map.isPassable(x, y)) return false;
      const b = this.entities.atCell(x, y);
      if (b && b.category === 'building') return false;
      if (b && b.category === 'unit' && b.id !== unit.id) {
        if (x === goal[0] && y === goal[1]) return false;
        if (b.team !== unit.team) return false;
        if (!b.moveTarget) return false;
      }
      return true;
    };
    // A goal whose eight neighbours are all closed to this unit cannot be reached; searching
    // would only exhaust the expansion budget and return null, so answer null directly.
    const path = this.goalSealed(unit, goal, canEnter) ? null
      : findPath(this.entities.map, [unit.x, unit.y], goal, canEnter,
        useGuide ? terrainHeuristic(this.entities.map, goal) : undefined);
    this.routes.set(unit, { goal: [goal[0], goal[1]], path, x: unit.x, y: unit.y, spatial, navigation, searchedAtTick: currentTick });
    return path;
  }

  /** True when the search from the unit to `goal` provably has no route: same result as running A* to its limit. */
  private goalSealed(unit: UnitEntity, goal: Point, canEnter: (x: number, y: number) => boolean): boolean {
    if (Math.max(Math.abs(goal[0] - unit.x), Math.abs(goal[1] - unit.y)) <= 1) return false;
    if (!canEnter(goal[0], goal[1])) return false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx !== 0 || dy !== 0) && canEnter(goal[0] + dx, goal[1] + dy)) return false;
      }
    }
    return true;
  }

  private routeIsFree(unit: UnitEntity, path: Point[], start: number): boolean {
    // Only the next cells matter. A distant temporary occupier is handled when
    // approached instead of invalidating the entire formation's route now.
    const end = Math.min(path.length, start + ROUTE_LOOKAHEAD + 1);
    for (let i = start + 1; i < end; i++) {
      const [x, y] = path[i];
      const [px, py] = path[i - 1];
      if (!this.entities.isFreeForUnit(x, y, unit.id)) return false;
      if (x !== px && y !== py && (!this.entities.isFreeForUnit(x, py, unit.id) || !this.entities.isFreeForUnit(px, y, unit.id))) return false;
    }
    return true;
  }

  private allyInTheWay(unit: UnitEntity, path: Point[], start: number): UnitEntity | null {
    const end = Math.min(path.length, start + ROUTE_LOOKAHEAD + 1);
    for (let i = start + 1; i < end; i++) {
      const [x, y] = path[i];
      const [px, py] = path[i - 1];
      for (const [cx, cy] of x !== px && y !== py ? [[x, y], [x, py], [px, y]] : [[x, y]]) {
        if (this.entities.isFreeForUnit(cx, cy, unit.id)) continue;
        const occupant = this.entities.atCell(cx, cy);
        return occupant?.category === 'unit' && occupant.team === unit.team ? occupant : null;
      }
    }
    return null;
  }

  hasStaticPath(unit: UnitEntity, goal: Point): boolean {
    if (!this.entities.map.hasStaticConnection([unit.x, unit.y], goal)) return false;
    if (this.entities.map.isPassable(unit.x, unit.y)) return true;
    return findPath(this.entities.map, [unit.x, unit.y], goal, (x, y) => {
      if (!this.entities.map.isPassable(x, y)) return false;
      const b = this.entities.atCell(x, y);
      return !b || b.category !== 'building';
    }) !== null;
  }

  findNearestFreeNeighbor(targetX: number, targetY: number, unitId: string): Point | null {
    for (let r = 1; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = targetX + dx;
          const y = targetY + dy;
          if (this.entities.isFreeForUnit(x, y, unitId)) {
            return [x, y];
          }
        }
      }
    }
    return null;
  }
}
