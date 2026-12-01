import { TICKS_PER_SECOND } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { CommandFailureReason, CommandResult, HypnotizeCommand } from '../commands/MoveCommand';
import type { EntityStore, UnitEntity } from '../entities/EntityStore';
import { RACE_CONFIG } from './races';

const ticks = (seconds: number) => Math.round(seconds * TICKS_PER_SECOND);

/** What the abilities need from the rest of the simulation. */
export interface AbilityHost {
  canSee(team: Team, unit: UnitEntity): boolean;
  /** Why `team` has no room to take this unit in, or `null` when it has. */
  roomFor(team: Team, unit: UnitEntity): CommandFailureReason | null;
  /** Sends the unit to a cell within `range` of the target; false when none can be reached. */
  approach(unit: UnitEntity, target: UnitEntity, range: number, tick: number): boolean;
  /** Drops the unit's current orders so it stands still. */
  halt(unit: UnitEntity): void;
  /** The unit changes sides for good. */
  convert(unit: UnitEntity, team: Team): void;
}

interface Channel { targetId: string; startTick: number; doneTick: number; x: number; y: number }

/** How often a walking hypnotist checks whether its way still leads to the target. */
const REPATH_TICKS = ticks(0.5);

/** The three unique units: the ambusher's hiding, the hypnotist's control and the strategist's aura. */
export class RaceAbilitySystem {
  private readonly lastCell = new Map<string, string>();
  private readonly channels = new Map<string, Channel>();
  private readonly readyAt = new Map<string, number>();
  private readonly pursuits = new Map<string, { targetId: string; nextPathTick: number }>();

  constructor(private readonly entities: EntityStore, private readonly host: AbilityHost) {}

  hypnotize(command: HypnotizeCommand, tick: number): CommandResult {
    const config = RACE_CONFIG.units.hypnotist;
    const hypnotist = this.entities.get(command.unitId);
    if (!hypnotist || hypnotist.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (hypnotist.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (hypnotist.kind !== 'hypnotist') return { accepted: false, reason: 'not-hypnotist' };
    if (this.channels.has(hypnotist.id) || tick < (this.readyAt.get(hypnotist.id) ?? 0)) {
      return { accepted: false, reason: 'cooldown' };
    }
    const target = this.entities.get(command.targetId);
    if (!target || target.category !== 'unit') return { accepted: false, reason: 'target-not-found' };
    if (target.team === command.team) return { accepted: false, reason: 'target-friendly' };
    if (!this.host.canSee(command.team, target)) return { accepted: false, reason: 'target-not-visible' };
    if ((config.immuneKinds as string[]).includes(target.kind)) return { accepted: false, reason: 'target-immune' };
    const noRoom = this.host.roomFor(command.team, target);
    if (noRoom) return { accepted: false, reason: noRoom };
    this.host.halt(hypnotist);
    this.pursuits.delete(hypnotist.id);
    if (this.inRange(hypnotist, target)) {
      this.startChannel(hypnotist, target, tick);
      return { accepted: true };
    }
    // Still recovering from its last step: it sets off as soon as it can.
    const resting = tick < hypnotist.cooldownUntilTick;
    if (!resting && !this.host.approach(hypnotist, target, config.range, tick)) return { accepted: false, reason: 'no-path' };
    this.pursuits.set(hypnotist.id, { targetId: target.id, nextPathTick: resting ? tick : tick + REPATH_TICKS });
    return { accepted: true };
  }

  /** The target a hypnotist is walking towards, if any. */
  pursuitOf(hypnotistId: string): string | null {
    return this.pursuits.get(hypnotistId)?.targetId ?? null;
  }

  /** Any other order to the unit calls off the walk to a target. */
  forget(unitId: string): void {
    this.pursuits.delete(unitId);
  }

  channelOf(hypnotistId: string, tick: number): { targetId: string; progress: number } | null {
    const channel = this.channels.get(hypnotistId);
    if (!channel) return null;
    return {
      targetId: channel.targetId,
      progress: Math.min(1, (tick - channel.startTick) / Math.max(1, channel.doneTick - channel.startTick)),
    };
  }

  rechargeSeconds(hypnotistId: string, tick: number): number {
    return Math.max(0, ((this.readyAt.get(hypnotistId) ?? 0) - tick) / TICKS_PER_SECOND);
  }

  /** How much faster this unit attacks: a strategist's aura, which does not stack. */
  attackSpeed(unit: UnitEntity): number {
    const config = RACE_CONFIG.units.strategist;
    const inspired = this.entities.nearby(unit.x, unit.y, config.auraRadius).some((other) => other.category === 'unit'
      && other.kind === 'strategist' && other.team === unit.team && other.id !== unit.id && other.hp > 0
      && Math.hypot(other.x - unit.x, other.y - unit.y) <= config.auraRadius);
    return inspired ? 1 + config.attackSpeedBonus : 1;
  }

  update(tick: number): void {
    this.updateHiding(tick);
    this.updatePursuits(tick);
    this.updateChannels(tick);
  }

  /** An ambusher that stands still long enough goes out of sight. */
  private updateHiding(tick: number): void {
    for (const unit of this.entities.all()) {
      if (unit.category !== 'unit' || unit.kind !== 'ambusher') continue;
      const cell = `${unit.x},${unit.y}`;
      // In a fight it cannot slip away: otherwise, with a blow as long as the wait, every one would be doubled.
      const fighting = !unit.hidden && this.enemyInReach(unit);
      if (fighting || unit.moveTarget || this.lastCell.get(unit.id) !== cell || unit.restingSince === undefined) {
        this.lastCell.set(unit.id, cell);
        unit.restingSince = tick;
        unit.hidden = false;
        continue;
      }
      unit.hidden = tick - unit.restingSince >= ticks(RACE_CONFIG.units.ambusher.hideSeconds);
    }
  }

  private enemyInReach(unit: UnitEntity): boolean {
    return this.entities.nearby(unit.x, unit.y, unit.range).some((other) => {
      if (other.team === unit.team || other.hp <= 0) return false;
      const x = other.category === 'building' ? Math.max(other.x, Math.min(unit.x, other.x + other.width - 1)) : other.x;
      const y = other.category === 'building' ? Math.max(other.y, Math.min(unit.y, other.y + other.height - 1)) : other.y;
      return Math.hypot(unit.x - x, unit.y - y) <= unit.range;
    });
  }

  private startChannel(hypnotist: UnitEntity, target: UnitEntity, tick: number): void {
    this.channels.set(hypnotist.id, {
      targetId: target.id, startTick: tick, doneTick: tick + ticks(RACE_CONFIG.units.hypnotist.channelSeconds),
      x: hypnotist.x, y: hypnotist.y,
    });
  }

  /**
   * Follows the target until it is in range. Giving up costs no recharge, since nothing was cast:
   * the target died, changed sides or went out of sight, the room ran out or there is no way there.
   */
  private updatePursuits(tick: number): void {
    const range = RACE_CONFIG.units.hypnotist.range;
    for (const [id, pursuit] of [...this.pursuits]) {
      const hypnotist = this.entities.get(id);
      const target = this.entities.get(pursuit.targetId);
      if (!hypnotist || hypnotist.category !== 'unit' || !target || target.category !== 'unit'
        || target.team === hypnotist.team || !this.host.canSee(hypnotist.team as Team, target)) {
        this.pursuits.delete(id);
        continue;
      }
      if (this.inRange(hypnotist, target)) {
        this.pursuits.delete(id);
        if (this.host.roomFor(hypnotist.team as Team, target)) continue;
        this.host.halt(hypnotist);
        this.startChannel(hypnotist, target, tick);
        continue;
      }
      const resting = !hypnotist.moveTarget && tick < hypnotist.cooldownUntilTick;
      if (resting || tick < pursuit.nextPathTick) continue;
      pursuit.nextPathTick = tick + REPATH_TICKS;
      const goal = hypnotist.moveTarget;
      if (goal && Math.hypot(target.x - goal[0], target.y - goal[1]) <= range) continue;
      if (!this.host.approach(hypnotist, target, range, tick) && !hypnotist.moveTarget) this.pursuits.delete(id);
    }
  }

  private updateChannels(tick: number): void {
    const config = RACE_CONFIG.units.hypnotist;
    for (const [id, channel] of [...this.channels]) {
      const hypnotist = this.entities.get(id);
      if (!hypnotist || hypnotist.category !== 'unit') {
        this.channels.delete(id);
        continue;
      }
      const target = this.entities.get(channel.targetId);
      const broken = !target || target.category !== 'unit' || target.team === hypnotist.team
        || hypnotist.moveTarget !== null || hypnotist.x !== channel.x || hypnotist.y !== channel.y
        || !this.inRange(hypnotist, target);
      if (!broken && tick < channel.doneTick) continue;
      this.channels.delete(id);
      const team = hypnotist.team;
      if (broken || this.host.roomFor(team, target as UnitEntity)) {
        this.readyAt.set(id, tick + ticks(config.failCooldownSeconds));
        continue;
      }
      this.host.convert(target as UnitEntity, team);
      this.readyAt.set(id, tick + ticks(config.cooldownSeconds));
    }
  }

  private inRange(hypnotist: UnitEntity, target: UnitEntity): boolean {
    return Math.hypot(target.x - hypnotist.x, target.y - hypnotist.y) <= RACE_CONFIG.units.hypnotist.range;
  }
}
