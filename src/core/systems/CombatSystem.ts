import { euclid } from '../../map/euclid';
import { TOWER_GARRISON } from './GarrisonSystem';
import { BALANCE } from '../../config/balance';
import { RACE_CONFIG } from '../races/races';
import { TICKS_PER_SECOND } from '../../config/runtime';
import type { AttackCommand, CommandResult } from '../commands/MoveCommand';
import { EntityStore, type BuildingKind, type GameEntity, type UnitEntity, type UnitKind, type BuildingEntity } from '../entities/EntityStore';
import { FogOfWar } from './FogOfWar';
import type { Owner, Team } from '../../map/MapGrid';

export interface CombatEvent {
  type: 'attack';
  tick: number;
  attackerId: string;
  attackerTeam: Owner;
  attackerKind: UnitKind;
  attackerX: number;
  attackerY: number;
  targetId: string;
  targetTeam: Owner;
  targetCategory: GameEntity['category'];
  targetKind: UnitKind | BuildingKind;
  targetX: number;
  targetY: number;
  damage: number;
  targetHpAfter: number;
  targetDied: boolean;
  reflectedDamage: number;
  attackerHpAfter: number;
  attackerDied: boolean;
}

/** How long a blow holds the attacker in place. */
export function strikePauseTicks(kind: UnitKind): number {
  const own = (BALANCE.units[kind] as { strikePauseSeconds?: number }).strikePauseSeconds;
  return Math.round((own ?? BALANCE.combat.strikePauseSeconds) * TICKS_PER_SECOND);
}

/** From the nearest cell of the tower to a unit. */
export function towerDistance(tower: BuildingEntity, unit: { x: number; y: number }): number {
  const x = Math.max(tower.x, Math.min(unit.x, tower.x + tower.width - 1));
  const y = Math.max(tower.y, Math.min(unit.y, tower.y + tower.height - 1));
  return euclid(unit.x - x, unit.y - y);
}

/** A building's shot: it leaves from its middle and is not an entity of the map. */
function standIn(
  building: BuildingEntity, team: Owner, shot: { damage: number; range: number; cooldownSeconds: number },
): UnitEntity {
  return {
    id: building.id, category: 'unit', kind: 'soldier', team: team as Team,
    x: building.x + (building.width - 1) / 2, y: building.y + (building.height - 1) / 2,
    hp: 1, maxHp: 1, vision: 0, movement: 0, movementCooldownSeconds: 1,
    cooldownSeconds: shot.cooldownSeconds, cooldownUntilTick: 0, moveReadyTick: 0, moveTarget: null, attackMoveTarget: null,
    carriedWood: 0, carriedStone: 0, damage: shot.damage, range: shot.range, stance: 'hold',
  };
}

/** Handles manual attack orders, auto-targeting, deterministic damage, range, and reflection. */
export class CombatSystem {
  private readonly events: CombatEvent[] = [];
  private readonly manualTargets = new Map<string, string>();
  private villages: Parameters<CombatSystem['setVillages']>[0] | null = null;
  private readonly villageCooldown = new Map<string, number>();
  private readonly lastHitBy = new Map<string, Owner>();

  constructor(
    private readonly entities: EntityStore,
    private readonly fog: FogOfWar,
    private readonly onEntityDeath?: (entity: GameEntity) => void,
    private readonly isGameOver?: () => boolean,
  ) {}

  manualTargetFor(unitId: string): string | null {
    return this.manualTargets.get(unitId) ?? null;
  }

  setManualTarget(unitId: string, targetId: string): void {
    this.manualTargets.set(unitId, targetId);
  }

  cancel(unitId: string): void {
    this.manualTargets.delete(unitId);
  }

  issue(command: AttackCommand, currentTick: number): CommandResult {
    const attacker = this.entities.get(command.unitId);
    if (!attacker || attacker.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (attacker.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (attacker.damage <= 0) return { accepted: false, reason: 'cannot-attack' };
    if (currentTick < attacker.cooldownUntilTick) return { accepted: false, reason: 'cooldown' };

    const target = this.entities.get(command.targetId);
    if (!target) return { accepted: false, reason: 'target-not-found' };
    if (target.team === command.team) return { accepted: false, reason: 'target-friendly' };
    if (!this.fog.isEntityVisible(command.team, target)) return { accepted: false, reason: 'target-not-visible' };

    const dist = this.distance(attacker, target);
    if (dist > attacker.range) return { accepted: false, reason: 'out-of-range' };

    this.manualTargets.set(attacker.id, target.id);
    // A taunted attacker keeps its order, but this blow lands on the shieldbearer.
    this.executeAttack(attacker, this.tauntInRange(attacker) ?? target, currentTick);
    return { accepted: true };
  }

  update(currentTick: number): number {
    if (this.isGameOver?.()) return 0;
    const planned: Array<{ attacker: UnitEntity; target: GameEntity }> = [];
    const attackers = this.entities.all()
      .filter((e): e is UnitEntity => e.category === 'unit' && e.damage > 0 && e.hp > 0)
      .sort((a, b) => a.id.localeCompare(b.id));

    for (const attacker of attackers) {
      if (currentTick < attacker.cooldownUntilTick) continue;
      if (attacker.moveTarget !== null) continue;

      const manualTargetId = this.manualTargets.get(attacker.id);
      // A passive unit only fights on an order, taunted or not.
      if (attacker.stance === 'passive' && !manualTargetId) continue;
      // The manual order is kept, so it resumes once the taunt ends.
      const taunter = this.tauntInRange(attacker);
      if (taunter) {
        planned.push({ attacker, target: taunter });
        continue;
      }

      if (manualTargetId) {
        const manualTarget = this.entities.get(manualTargetId);
        if (
          manualTarget &&
          manualTarget.team !== attacker.team &&
          manualTarget.hp > 0 &&
          this.fog.isEntityVisible(attacker.team, manualTarget) &&
          this.distance(attacker, manualTarget) <= attacker.range
        ) {
          planned.push({ attacker, target: manualTarget });
          continue;
        } else {
          this.manualTargets.delete(attacker.id);
          if (attacker.stance === 'passive') continue;
        }
      }

      const candidates = this.entities.nearby(attacker.x, attacker.y, attacker.range).filter((target) => {
        if (target.team === attacker.team || target.hp <= 0) return false;
        if (!this.fog.isEntityVisible(attacker.team, target)) return false;
        return this.distance(attacker, target) <= attacker.range;
      });

      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          const distA = this.distance(attacker, a);
          const distB = this.distance(attacker, b);
          if (Math.abs(distA - distB) > 1e-6) return distA - distB;
          if (a.hp !== b.hp) return a.hp - b.hp;
          return a.id.localeCompare(b.id);
        });
        const bestTarget = candidates[0];
        planned.push({ attacker, target: bestTarget });
      }
    }

    for (const shot of this.towerShots(currentTick)) planned.push(shot);
    for (const shot of this.villageShots(currentTick)) planned.push(shot);
    for (const shot of this.outpostShots(currentTick)) planned.push(shot);

    for (const { attacker, target } of planned) this.executeAttack(attacker, target, currentTick, true);
    for (const entity of this.entities.all()) {
      if (entity.hp <= 0) this.killEntity(entity);
    }
    return planned.length;
  }

  /**
   * The shieldbearer's passive: an enemy unit this close to it must pick it as its target.
   * One that can neither hit it from where it stands nor walk to it is not held.
   */
  tauntFor(attacker: UnitEntity): UnitEntity | null {
    if (attacker.damage <= 0) return null;
    const radius = BALANCE.units.shieldbearer.tauntRadius;
    let best: UnitEntity | null = null;
    let bestDistance = Infinity;
    for (const other of this.entities.nearby(attacker.x, attacker.y, radius)) {
      if (other.category !== 'unit' || other.kind !== 'shieldbearer' || other.team === attacker.team || other.hp <= 0) continue;
      const distance = this.distance(attacker, other);
      if (distance > radius || distance > bestDistance
        || (distance === bestDistance && best && other.id.localeCompare(best.id) > 0)) continue;
      if (!this.fog.isEntityVisible(attacker.team, other)) continue;
      if (distance > attacker.range
        && !this.entities.map.hasStaticConnection([attacker.x, attacker.y], [other.x, other.y])) continue;
      best = other;
      bestDistance = distance;
    }
    return best;
  }

  private tauntInRange(attacker: UnitEntity): UnitEntity | null {
    const taunter = this.tauntFor(attacker);
    return taunter && this.distance(attacker, taunter) <= attacker.range ? taunter : null;
  }

  /** Each garrisoned tower shoots the closest enemy unit in range, one at a time. */
  private towerShots(currentTick: number): Array<{ attacker: UnitEntity; target: GameEntity }> {
    const shots: Array<{ attacker: UnitEntity; target: GameEntity }> = [];
    for (const tower of this.entities.all()) {
      if (tower.category !== 'building' || !tower.garrison || tower.hp <= 0) continue;
      const archer = tower.garrison;
      if (currentTick < archer.cooldownUntilTick) continue;
      const target = this.entities.nearby(tower.x, tower.y, TOWER_GARRISON.range + Math.max(tower.width, tower.height))
        .filter((entity): entity is UnitEntity => entity.category === 'unit' && entity.team !== tower.team
          && entity.hp > 0 && towerDistance(tower, entity) <= TOWER_GARRISON.range
          && this.fog.isEntityVisible(tower.team as Team, entity))
        .sort((a, b) => towerDistance(tower, a) - towerDistance(tower, b) || a.hp - b.hp || a.id.localeCompare(b.id))[0];
      if (!target) continue;
      // The shot leaves the middle of the tower. The cooldown stays with the archer.
      shots.push({
        attacker: {
          ...archer, x: tower.x + (tower.width - 1) / 2, y: tower.y + (tower.height - 1) / 2,
          damage: TOWER_GARRISON.damage, range: TOWER_GARRISON.range,
        },
        target,
      });
      archer.cooldownUntilTick = currentTick + Math.round(archer.cooldownSeconds * TICKS_PER_SECOND);
    }
    return shots;
  }

  private attackSpeed: (attacker: UnitEntity) => number = () => 1;

  /** How much faster a unit attacks, such as under a strategist's aura. */
  setAttackSpeedRule(rule: (attacker: UnitEntity) => number): void {
    this.attackSpeed = rule;
  }

  /** Hooks the village rules in: who may be shot at, and what happens when the life bar is gone. */
  setVillages(villages: {
    shotOf: (village: BuildingEntity) => { damage: number; range: number; cooldownSeconds: number } | null;
    fall: (village: BuildingEntity, team: Team) => void;
  }): void {
    this.villages = villages;
  }

  /** Every village, neutral or owned, shoots the closest enemy unit in range. */
  private villageShots(currentTick: number): Array<{ attacker: UnitEntity; target: GameEntity }> {
    const shots: Array<{ attacker: UnitEntity; target: GameEntity }> = [];
    if (!this.villages) return shots;
    for (const village of this.entities.all()) {
      if (village.category !== 'building' || village.kind !== 'village' || village.hp <= 0) continue;
      const shot = this.villages.shotOf(village);
      if (!shot || currentTick < (this.villageCooldown.get(village.id) ?? 0)) continue;
      const owner = village.team;
      const target = this.entities.nearby(village.x, village.y, shot.range + Math.max(village.width, village.height))
        .filter((entity): entity is UnitEntity => entity.category === 'unit' && entity.team !== owner
          && entity.hp > 0 && towerDistance(village, entity) <= shot.range
          // A neutral village has no fog of its own, but a hidden ambusher still fools it from afar.
          && (!entity.hidden || towerDistance(village, entity) <= RACE_CONFIG.units.ambusher.revealDistance)
          && (owner === 'neutral' || this.fog.isEntityVisible(owner, entity)))
        .sort((a, b) => towerDistance(village, a) - towerDistance(village, b) || a.hp - b.hp || a.id.localeCompare(b.id))[0];
      if (!target) continue;
      this.villageCooldown.set(village.id, currentTick + Math.round(shot.cooldownSeconds * TICKS_PER_SECOND));
      // A stand-in attacker: it shoots from the middle of the village and is not an entity of the map.
      shots.push({ attacker: standIn(village, owner as Team, shot), target });
    }
    return shots;
  }

  /** A village's tower needs no archer: it shoots the closest enemy unit in range. */
  private outpostShots(currentTick: number): Array<{ attacker: UnitEntity; target: GameEntity }> {
    const shots: Array<{ attacker: UnitEntity; target: GameEntity }> = [];
    const config = RACE_CONFIG.villageUpgrades.tower;
    for (const tower of this.entities.all()) {
      if (tower.category !== 'building' || tower.kind !== 'tower' || !tower.outpost || tower.underConstruction
        || tower.hp <= 0 || tower.team === 'neutral') continue;
      if (currentTick < (this.villageCooldown.get(tower.id) ?? 0)) continue;
      const owner = tower.team;
      const target = this.entities.nearby(tower.x, tower.y, config.range + Math.max(tower.width, tower.height))
        .filter((entity): entity is UnitEntity => entity.category === 'unit' && entity.team !== owner
          && entity.hp > 0 && towerDistance(tower, entity) <= config.range && this.fog.isEntityVisible(owner, entity))
        .sort((a, b) => towerDistance(tower, a) - towerDistance(tower, b) || a.hp - b.hp || a.id.localeCompare(b.id))[0];
      if (!target) continue;
      this.villageCooldown.set(tower.id, currentTick + Math.round(config.cooldownSeconds * TICKS_PER_SECOND));
      shots.push({ attacker: standIn(tower, owner, config), target });
    }
    return shots;
  }

  distance(attacker: UnitEntity, target: GameEntity): number {
    if (target.category === 'unit') {
      return euclid(attacker.x - target.x, attacker.y - target.y);
    }
    const closestX = Math.max(target.x, Math.min(attacker.x, target.x + target.width - 1));
    const closestY = Math.max(target.y, Math.min(attacker.y, target.y + target.height - 1));
    return euclid(attacker.x - closestX, attacker.y - closestY);
  }

  drainEvents(): CombatEvent[] {
    return this.events.splice(0);
  }

  private executeAttack(attacker: UnitEntity, target: GameEntity, currentTick: number, deferDeath = false): void {
    let damage = attacker.hidden
      ? attacker.damage * RACE_CONFIG.units.ambusher.ambushDamageMultiplier : attacker.damage;
    // The lancer's spear is made for horses.
    if (attacker.kind === 'lancer' && target.category === 'unit' && target.kind === 'knight') {
      damage *= BALANCE.units.lancer.cavalryMultiplier;
    }
    // Striking gives the ambusher away, and it has to stand still again to hide.
    if (attacker.kind === 'ambusher') {
      attacker.hidden = false;
      attacker.restingSince = currentTick;
    }
    target.hp = Math.max(0, target.hp - damage);
    this.lastHitBy.set(target.id, attacker.team as Owner);
    // A village whose life bar runs out changes hands instead of dying.
    if (target.category === 'building' && target.kind === 'village' && target.hp <= 0 && this.villages
      && (attacker.team as Owner) !== 'neutral' && attacker.team !== target.team) {
      target.hp = 1;
      this.villages.fall(target, attacker.team);
    }
    attacker.cooldownUntilTick = currentTick
      + Math.round(attacker.cooldownSeconds * TICKS_PER_SECOND / this.attackSpeed(attacker));
    attacker.moveReadyTick = Math.max(attacker.moveReadyTick, currentTick + strikePauseTicks(attacker.kind));

    let reflectedDamage = 0;
    if (target.category === 'unit' && target.kind === 'shieldbearer') {
      const isAdjacent = Math.max(Math.abs(attacker.x - target.x), Math.abs(attacker.y - target.y))
        <= BALANCE.units.shieldbearer.reflectionMaxDistance;
      if (isAdjacent) {
        reflectedDamage = Math.floor(damage * (BALANCE.units.shieldbearer.reflectionPercent / 100));
        attacker.hp = Math.max(0, attacker.hp - reflectedDamage);
      }
    }

    const center = this.targetCenter(target);
    this.events.push({
      type: 'attack',
      tick: currentTick,
      attackerId: attacker.id,
      attackerTeam: attacker.team,
      attackerKind: attacker.kind,
      attackerX: attacker.x,
      attackerY: attacker.y,
      targetId: target.id,
      targetTeam: target.team,
      targetCategory: target.category,
      targetKind: target.kind,
      targetX: center.x,
      targetY: center.y,
      damage,
      targetHpAfter: target.hp,
      targetDied: target.hp <= 0,
      reflectedDamage,
      attackerHpAfter: attacker.hp,
      attackerDied: attacker.hp <= 0,
    });

    if (!deferDeath) {
      if (target.hp <= 0) this.killEntity(target);
      if (attacker.hp <= 0) this.killEntity(attacker);
    }
  }

  /** Who dealt the last hit on an entity; a neutral village does not count as a side's kill. */
  killerOf(id: string): Owner | undefined {
    return this.lastHitBy.get(id);
  }

  private killEntity(entity: GameEntity): void {
    this.entities.remove(entity.id);
    this.manualTargets.delete(entity.id);
    for (const [k, v] of this.manualTargets.entries()) {
      if (v === entity.id) this.manualTargets.delete(k);
    }
    this.onEntityDeath?.(entity);
    this.lastHitBy.delete(entity.id);
    this.fog.update();
  }

  private targetCenter(target: GameEntity): { x: number; y: number } {
    if (target.category === 'unit') {
      return { x: target.x, y: target.y };
    }
    return {
      x: target.x + (target.width - 1) / 2,
      y: target.y + (target.height - 1) / 2,
    };
  }
}
