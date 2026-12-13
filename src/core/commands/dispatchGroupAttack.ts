import { euclid } from '../../map/euclid';
import type { Team } from '../../map/MapGrid';
import type { Simulation } from '../game/Simulation';
import type { CommandResult } from './MoveCommand';
import type { GameEntity, UnitEntity } from '../entities/EntityStore';

export interface GroupAttackResult {
  unitId: string;
  result: CommandResult;
}

export function findReachableAttackCell(
  simulation: Simulation,
  unit: UnitEntity,
  target: GameEntity,
  reserved: Set<string>,
): [number, number] | null {
  const maxRange = Math.max(1, Math.floor(unit.range));
  const candidates: Array<{ cell: [number, number]; distToUnit: number }> = [];

  if (target.category === 'unit') {
    for (let dy = -maxRange; dy <= maxRange; dy += 1) {
      for (let dx = -maxRange; dx <= maxRange; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const x = target.x + dx;
        const y = target.y + dy;
        const key = `${x},${y}`;
        if (reserved.has(key) || !simulation.map.contains(x, y)) continue;
        if (!simulation.entities.isFreeForUnit(x, y, unit.id)) continue;
        if (simulation.combat.distance({ ...unit, x, y }, target) <= unit.range) {
          candidates.push({
            cell: [x, y],
            distToUnit: euclid(unit.x - x, unit.y - y),
          });
        }
      }
    }
  } else {
    for (let dy = target.y - maxRange; dy <= target.y + target.height - 1 + maxRange; dy += 1) {
      for (let dx = target.x - maxRange; dx <= target.x + target.width - 1 + maxRange; dx += 1) {
        if (dx >= target.x && dx < target.x + target.width && dy >= target.y && dy < target.y + target.height) {
          continue;
        }
        const key = `${dx},${dy}`;
        if (reserved.has(key) || !simulation.map.contains(dx, dy)) continue;
        if (!simulation.entities.isFreeForUnit(dx, dy, unit.id)) continue;
        if (simulation.combat.distance({ ...unit, x: dx, y: dy }, target) <= unit.range) {
          candidates.push({
            cell: [dx, dy],
            distToUnit: euclid(unit.x - dx, unit.y - dy),
          });
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.distToUnit - b.distToUnit);
  return candidates[0].cell;
}

/** Drops whatever the unit was doing before it takes a queued order. */
function interrupt(simulation: Simulation, unit: UnitEntity): void {
  unit.attackMoveTarget = null;
  simulation.formations.removeUnit(unit.id);
  simulation.garrisons.cancel(unit.id);
  simulation.engagements.cancel(unit.id);
  simulation.economy.cancel(unit.id);
  simulation.construction.cancel(unit.id);
}

/**
 * Assigns attack orders to a group: units in range attack, units out of range move into attack range.
 * With `queueOnCooldown` (player clicks) an order given during the cooldown is kept instead of
 * dropped; the blow itself still waits for the cooldown to end.
 */
export function dispatchGroupAttack(
  simulation: Simulation,
  team: Team,
  unitIds: readonly string[],
  targetId: string,
  { queueOnCooldown = false }: { queueOnCooldown?: boolean } = {},
): GroupAttackResult[] {
  const target = simulation.entities.get(targetId);
  if (!target) {
    return unitIds.map((unitId) => ({ unitId, result: { accepted: false, reason: 'target-not-found' } }));
  }
  if (target.team === team) {
    return unitIds.map((unitId) => ({ unitId, result: { accepted: false, reason: 'target-friendly' } }));
  }
  if (!simulation.fog.isEntityVisible(team, target)) {
    return unitIds.map((unitId) => ({ unitId, result: { accepted: false, reason: 'target-not-visible' } }));
  }

  const results: GroupAttackResult[] = [];
  const reserved = new Set<string>();

  for (const unitId of unitIds) {
    const unit = simulation.entities.get(unitId);
    if (!unit || unit.category !== 'unit') {
      results.push({ unitId, result: { accepted: false, reason: 'unknown-unit' } });
      continue;
    }
    if (unit.team !== team) {
      results.push({ unitId, result: { accepted: false, reason: 'wrong-owner' } });
      continue;
    }
    if (unit.damage <= 0) {
      results.push({ unitId, result: { accepted: false, reason: 'cannot-attack' } });
      continue;
    }

    // A taunted unit takes the order against the shieldbearer holding it.
    const goal = simulation.combat.tauntFor(unit) ?? target;
    const goalId = goal.id;
    const dist = simulation.combat.distance(unit, goal);
    if (dist <= unit.range) {
      let result = simulation.issueCommand({ type: 'attack', team, unitId, targetId: goalId });
      if (queueOnCooldown && !result.accepted && result.reason === 'cooldown') {
        interrupt(simulation, unit);
        simulation.movement.cancel(unitId);
        simulation.combat.setManualTarget(unitId, goalId);
        result = { accepted: true };
      }
      results.push({ unitId, result });
    } else {
      if (unit.moveTarget !== null && simulation.combat.manualTargetFor(unitId) === goalId) {
        results.push({ unitId, result: { accepted: true } });
        continue;
      }
      const targetCell = findReachableAttackCell(simulation, unit, goal, reserved);
      if (!targetCell) {
        results.push({ unitId, result: { accepted: false, reason: 'no-path' } });
        continue;
      }
      let moveRes = simulation.issueCommand({ type: 'move', team, unitId, destination: targetCell });
      if (queueOnCooldown && !moveRes.accepted && moveRes.reason === 'cooldown'
        && simulation.movement.hasStaticPath(unit, targetCell)) {
        // The same queued march a ground order gets during the cooldown.
        interrupt(simulation, unit);
        unit.moveTarget = targetCell;
        moveRes = { accepted: true };
      }
      if (moveRes.accepted) {
        reserved.add(`${targetCell[0]},${targetCell[1]}`);
        simulation.combat.setManualTarget(unitId, goalId);
      }
      results.push({ unitId, result: moveRes });
    }
  }

  return results;
}
