import { euclid } from '../../map/euclid';
import { BALANCE } from '../../config/balance';
import type { Point } from '../../map/MapGrid';
import { findReachableAttackCell } from '../commands/dispatchGroupAttack';
import type { CommandResult, SetStanceCommand } from '../commands/MoveCommand';
import type { UnitEntity } from '../entities/EntityStore';
import type { Simulation } from '../game/Simulation';

interface Reaction {
  /** Where the unit stood when it left to fight; it goes back there. */
  anchor: Point;
  targetId: string | null;
}

/** A diagonal neighbour is 1.41 away; the shieldbearer counts it as touching. */
const TOUCH_REACH = 1.5;

const adjacent = (a: UnitEntity, b: UnitEntity) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1;

/**
 * What a unit does on its own. Alert: leaves to meet an enemy, up to a leash from where it stood,
 * then goes back. Hold and passive never move by themselves (shooting is the CombatSystem's job).
 * It also walks a fighting unit into reach of a shieldbearer that taunts it. Orders come first:
 * every order drops the reaction through `cancel`.
 */
export class StanceSystem {
  private readonly reactions = new Map<string, Reaction>();

  constructor(private readonly simulation: Simulation) {}

  statusFor(unitId: string): Readonly<{ anchor: Point; targetId: string | null }> | null {
    const reaction = this.reactions.get(unitId);
    return reaction ? { anchor: [...reaction.anchor] as Point, targetId: reaction.targetId } : null;
  }

  cancel(unitId: string): void {
    this.reactions.delete(unitId);
  }

  issue(command: SetStanceCommand): CommandResult {
    const unit = this.simulation.entities.get(command.unitId);
    if (!unit || unit.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (unit.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (unit.stance === command.stance) return { accepted: true };
    unit.stance = command.stance;
    const { combat, engagements, movement, formations } = this.simulation;
    const fighting = this.reactions.has(unit.id) || engagements.isEngaged(unit.id)
      || unit.attackMoveTarget !== null || combat.manualTargetFor(unit.id) !== null;
    // Hold and passive stop a fight in progress; plain marches and work go on.
    if (command.stance !== 'alert' && fighting) {
      formations.removeUnit(unit.id);
      engagements.cancel(unit.id);
      movement.cancel(unit.id);
      combat.cancel(unit.id);
      unit.attackMoveTarget = null;
    }
    return { accepted: true };
  }

  update(currentTick: number): void {
    const units = this.simulation.entities.all()
      .filter((e): e is UnitEntity => e.category === 'unit' && e.hp > 0)
      .sort((a, b) => a.id.localeCompare(b.id));
    for (const unit of units) {
      if (this.simulation.engagements.isEngaged(unit.id)) continue;
      if (this.reactions.has(unit.id)) this.react(unit, currentTick);
      else if (this.followTauntOnOrder(unit, currentTick)) continue;
      else if (unit.stance === 'alert' && this.isFree(unit)) this.react(unit, currentTick);
    }
  }

  /** No order and no job of any kind. */
  private isFree(unit: UnitEntity): boolean {
    const { combat, economy, construction, garrisons, formations } = this.simulation;
    if (unit.moveTarget || unit.attackMoveTarget || combat.manualTargetFor(unit.id)) return false;
    if (economy.taskFor(unit.id) || construction.taskFor(unit.id) || garrisons.isHeadingTo(unit.id)) return false;
    // Between two waypoints of a formation march the unit is still on its order.
    const slot = formations.getFormationForUnit(unit.id)?.slots.get(unit.id);
    return !slot || slot.isStuck
      || Math.max(Math.abs(unit.x - slot.destination[0]), Math.abs(unit.y - slot.destination[1])) <= 2;
  }

  /** A unit under an attack order, taunted from just out of reach, goes for the shieldbearer. */
  private followTauntOnOrder(unit: UnitEntity, currentTick: number): boolean {
    if (unit.stance === 'hold') return false;
    const { combat, movement } = this.simulation;
    const orderedId = combat.manualTargetFor(unit.id);
    if (!orderedId) return false;
    const taunter = combat.tauntFor(unit);
    if (!taunter || orderedId === taunter.id || combat.distance(unit, taunter) <= unit.range) return false;
    const cell = findReachableAttackCell(this.simulation, unit, taunter, new Set());
    if (!cell || !movement.issue({ type: 'move', team: unit.team, unitId: unit.id, destination: cell }, currentTick).accepted) {
      return false;
    }
    combat.setManualTarget(unit.id, taunter.id);
    return true;
  }

  private react(unit: UnitEntity, currentTick: number): void {
    const { combat, movement } = this.simulation;
    const current = this.reactions.get(unit.id);
    const anchor: Point = current?.anchor ?? [unit.x, unit.y];
    const target = this.pickTarget(unit, anchor, current?.targetId ?? null);

    if (!target) {
      if (current) this.goBack(unit, current, currentTick);
      return;
    }
    const reaction: Reaction = { anchor, targetId: target.id };

    if (this.isInPlace(unit, target)) {
      // An enemy already in reach of an idle unit needs no state: nothing was left behind.
      if (!current) return;
      this.reactions.set(unit.id, reaction);
      movement.cancel(unit.id);
      if (unit.damage > 0) combat.setManualTarget(unit.id, target.id);
      return;
    }

    combat.cancel(unit.id);
    const reach = this.reachOf(unit);
    // Keep walking while the cell it is heading to still reaches the target.
    if (unit.moveTarget && current?.targetId === target.id
      && combat.distance({ ...unit, x: unit.moveTarget[0], y: unit.moveTarget[1] }, target) <= reach) return;
    const cell = findReachableAttackCell(this.simulation, { ...unit, range: reach }, target, new Set());
    if (!cell || !this.withinLeash(anchor, cell[0], cell[1]) || this.simulation.platoons.defenseBlocks(unit.id, cell[0], cell[1])) {
      if (current) this.goBack(unit, current, currentTick);
      return;
    }
    if (movement.issue({ type: 'move', team: unit.team, unitId: unit.id, destination: cell }, currentTick).accepted) {
      this.reactions.set(unit.id, reaction);
    }
  }

  private goBack(unit: UnitEntity, reaction: Reaction, currentTick: number): void {
    const { combat, movement, entities } = this.simulation;
    const [x, y] = reaction.anchor;
    if (reaction.targetId !== null) {
      reaction.targetId = null;
      combat.cancel(unit.id);
      movement.cancel(unit.id);
    }
    const distance = Math.max(Math.abs(unit.x - x), Math.abs(unit.y - y));
    const free = entities.isFreeForUnit(x, y, unit.id);
    if (distance === 0 || (distance <= 1 && !free)) {
      movement.cancel(unit.id);
      this.reactions.delete(unit.id);
      return;
    }
    if (unit.moveTarget) return;
    const destination = free ? reaction.anchor : movement.findNearestFreeNeighbor(x, y, unit.id);
    if (!destination) {
      this.reactions.delete(unit.id);
      return;
    }
    const result = movement.issue({ type: 'move', team: unit.team, unitId: unit.id, destination }, currentTick);
    if (!result.accepted && result.reason !== 'cooldown') this.reactions.delete(unit.id);
  }

  /** The shieldbearer has no blow: its place is touching the enemy. */
  private isInPlace(unit: UnitEntity, target: UnitEntity): boolean {
    return unit.kind === 'shieldbearer' ? adjacent(unit, target)
      : this.simulation.combat.distance(unit, target) <= unit.range;
  }

  private reachOf(unit: UnitEntity): number {
    return unit.kind === 'shieldbearer' ? TOUCH_REACH : unit.range;
  }

  private withinLeash(anchor: Point, x: number, y: number): boolean {
    return euclid(x - anchor[0], y - anchor[1]) <= BALANCE.stances.alertLeash;
  }

  /** A taunter first, then whoever can be met without a step, then the nearest inside the leash. */
  private pickTarget(unit: UnitEntity, anchor: Point, currentId: string | null): UnitEntity | null {
    const guards = unit.kind === 'shieldbearer';
    if (!guards && unit.damage <= 0) return null;
    const { combat, entities, fog } = this.simulation;
    const taunter = combat.tauntFor(unit);
    if (taunter) return taunter;
    const notice = Math.max(unit.range, guards ? BALANCE.stances.shieldbearerNoticeDistance : unit.vision);
    const leash = BALANCE.stances.alertLeash + Math.max(1, Math.floor(this.reachOf(unit)));
    const mayLeave = this.withinLeash(anchor, unit.x, unit.y);
    const rank = (enemy: UnitEntity) => {
      // The shieldbearer protects: it goes for those who can hurt the others.
      const harmless = guards && enemy.damage <= 0 ? 4 : 0;
      return harmless + (this.isInPlace(unit, enemy) ? 0 : enemy.id === currentId ? 1 : 2);
    };
    return entities.nearby(unit.x, unit.y, notice)
      .filter((enemy): enemy is UnitEntity => enemy.category === 'unit' && enemy.team !== unit.team && enemy.hp > 0
        && combat.distance(unit, enemy) <= notice && fog.isEntityVisible(unit.team, enemy)
        && (this.isInPlace(unit, enemy)
          || (mayLeave && euclid(enemy.x - anchor[0], enemy.y - anchor[1]) <= leash
            && !this.simulation.platoons.defenseBlocks(unit.id, enemy.x, enemy.y))))
      .sort((a, b) => rank(a) - rank(b) || combat.distance(unit, a) - combat.distance(unit, b)
        || a.hp - b.hp || a.id.localeCompare(b.id))[0] ?? null;
  }
}
