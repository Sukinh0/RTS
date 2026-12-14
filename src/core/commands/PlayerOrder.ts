import type { Point, Team } from '../../map/MapGrid';
import type { FormationType } from '../formations/FormationGeometry';
import type { Simulation } from '../game/Simulation';
import { dispatchGroupAttack, type GroupAttackResult } from './dispatchGroupAttack';
import { dispatchGroupMove, type GroupMoveResult } from './dispatchGroupMove';
import type { CommandResult, GameCommand } from './MoveCommand';

export interface GroupMoveOrder {
  type: 'group-move';
  team: Team;
  unitIds: string[];
  destination: Point;
  attackMove?: boolean;
  formation?: FormationType | null;
  /** The cell the player clicked, when the order was moved to the closest ground. Only recorded. */
  requested?: Point | null;
}

export interface GroupAttackOrder {
  type: 'group-attack';
  team: Team;
  unitIds: string[];
  targetId: string;
}

/** Takes the units out of their formations. */
export interface ReleaseFormationOrder {
  type: 'release-formation';
  team: Team;
  unitIds: string[];
}

/** Tries the commands one by one until one is accepted: "whoever of these can, does it". */
export interface FirstAcceptedOrder {
  type: 'first-accepted';
  team: Team;
  orders: GameCommand[];
}

export interface SurrenderOrder {
  type: 'surrender';
  team: Team;
}

export type GroupOrder = GroupMoveOrder | GroupAttackOrder | ReleaseFormationOrder;

/**
 * Everything a player can ask of the match, as plain data: what a multiplayer game sends over
 * the wire and what a replay is made of.
 */
export type PlayerOrder = GameCommand | GroupOrder | FirstAcceptedOrder | SurrenderOrder;

export type GroupResult = GroupMoveResult | GroupAttackResult;

export function applyOrder(simulation: Simulation, order: GameCommand | FirstAcceptedOrder | SurrenderOrder): CommandResult;
export function applyOrder(simulation: Simulation, order: GroupOrder): GroupResult[];
export function applyOrder(simulation: Simulation, order: PlayerOrder): CommandResult | GroupResult[];
export function applyOrder(simulation: Simulation, order: PlayerOrder): CommandResult | GroupResult[] {
  if (order.type === 'first-accepted') {
    let result: CommandResult = { accepted: false, reason: 'cooldown' };
    for (const command of order.orders) {
      if (command.team !== order.team) continue;
      result = simulation.issueCommand(command);
      if (result.accepted) break;
    }
    return result;
  }
  if (order.type === 'surrender') {
    if (simulation.result) return { accepted: false, reason: 'game-over' };
    simulation.surrender(order.team);
    return { accepted: true };
  }
  if (order.type !== 'group-move' && order.type !== 'group-attack' && order.type !== 'release-formation') {
    return simulation.issueCommand(order);
  }
  if (simulation.result) {
    return order.unitIds.map((unitId) => ({ unitId, result: { accepted: false, reason: 'game-over' } }));
  }
  // An order may come from the other machine: it only ever touches its own side's units.
  const own = order.unitIds.filter((id) => simulation.entities.get(id)?.team === order.team);
  if (order.type === 'release-formation') {
    for (const id of own) simulation.formations.removeUnit(id);
    return own.map((unitId) => ({ unitId, result: { accepted: true } }));
  }
  if (order.type === 'group-attack') {
    return dispatchGroupAttack(simulation, order.team, own, order.targetId, { queueOnCooldown: true });
  }
  return dispatchGroupMove(simulation, order.team, own, order.destination,
    order.attackMove ?? false, order.formation, order.requested);
}
