import { BALANCE } from '../config/balance';
import { TICKS_PER_SECOND } from '../config/runtime';
import type { BuildingEntity, UnitEntity, UnitKind } from '../core/entities/EntityStore';
import type { Simulation } from '../core/game/Simulation';
import type { TeamCapacity } from '../core/systems/ProductionSystem';
import type { Team } from '../map/MapGrid';

/**
 * Aids that watch the match for the player: idle workers, idle barracks, attacks and full
 * population. Everything here only reads the simulation (never sends a command), so the AI and the
 * training runs are untouched.
 */
export const HUD_ALERTS = {
  /** Hits this close (in tiles) and this soon after the last one are the same alert. */
  mergeRadius: 12,
  mergeSeconds: 10,
  /** An alert can still be jumped to for this long after its last hit. */
  keepSeconds: 60,
  /** How long the red banner stays after the last hit. */
  bannerSeconds: 6,
  maxAlerts: 8,
  /** A barracks must have stood with an empty queue this long before it is flagged. */
  idleBarracksSeconds: 10,
} as const;

export type AlertKind = 'base' | 'village' | 'building' | 'units';

export interface AlertHit {
  tick: number;
  x: number;
  y: number;
  targetId: string;
  targetCategory: 'unit' | 'building';
  targetKind: string;
}

export interface AttackAlert {
  id: number;
  x: number;
  y: number;
  kind: AlertKind;
  firstTick: number;
  lastTick: number;
}

const KIND_RANK: Record<AlertKind, number> = { base: 3, village: 2, building: 1, units: 0 };

export function alertKindOf(hit: AlertHit, side: Team): AlertKind {
  if (hit.targetId === `${side}-base`) return 'base';
  if (hit.targetCategory === 'building') return hit.targetKind === 'village' ? 'village' : 'building';
  return 'units';
}

/** Groups hits on the player's things into alerts, and walks the player through them. */
export class AttackAlerts {
  private alerts: AttackAlert[] = [];
  private nextId = 1;
  private cursor = -1;

  constructor(private readonly side: Team) {}

  /** Returns the alert the hit belongs to and whether it opened a new one. */
  record(hit: AlertHit): { alert: AttackAlert; isNew: boolean } {
    const kind = alertKindOf(hit, this.side);
    const within = HUD_ALERTS.mergeSeconds * TICKS_PER_SECOND;
    const near = this.alerts.find((alert) => hit.tick - alert.lastTick <= within
      && Math.hypot(hit.x - alert.x, hit.y - alert.y) <= HUD_ALERTS.mergeRadius);
    if (near) {
      near.lastTick = hit.tick;
      near.x = hit.x;
      near.y = hit.y;
      if (KIND_RANK[kind] > KIND_RANK[near.kind]) near.kind = kind;
      return { alert: near, isNew: false };
    }
    const alert: AttackAlert = { id: this.nextId, x: hit.x, y: hit.y, kind, firstTick: hit.tick, lastTick: hit.tick };
    this.nextId += 1;
    this.alerts.push(alert);
    if (this.alerts.length > HUD_ALERTS.maxAlerts) this.alerts.shift();
    this.cursor = -1;
    return { alert, isNew: true };
  }

  /** Alerts that can still be jumped to, newest first. */
  recent(tick: number): AttackAlert[] {
    const keep = HUD_ALERTS.keepSeconds * TICKS_PER_SECOND;
    return this.alerts.filter((alert) => tick - alert.lastTick <= keep).sort((a, b) => b.lastTick - a.lastTick);
  }

  /** The alert the red banner shows: the newest one still being hit. */
  banner(tick: number): AttackAlert | null {
    const limit = HUD_ALERTS.bannerSeconds * TICKS_PER_SECOND;
    return this.recent(tick).find((alert) => tick - alert.lastTick <= limit) ?? null;
  }

  /** First press: the newest alert. Each further press: the one before it, then around again. */
  jump(tick: number): AttackAlert | null {
    const live = this.recent(tick);
    if (live.length === 0) return null;
    this.cursor = (this.cursor + 1) % live.length;
    return live[this.cursor];
  }
}

export type Direction = 'center' | 'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest';
const RING: Direction[] = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** Where a point sits on the map, as seen from its centre. */
export function compass(x: number, y: number, width: number, height: number): Direction {
  const dx = x - width / 2;
  const dy = y - height / 2;
  if (Math.abs(dx) < width * 0.15 && Math.abs(dy) < height * 0.15) return 'center';
  const sector = Math.round(Math.atan2(dx, -dy) / (Math.PI / 4));
  return RING[(sector + 8) % 8];
}

/** Workers and builders with nothing to do: no task, no building, no walking. */
export function idleCivilians(simulation: Simulation, team: Team): UnitEntity[] {
  return simulation.entities.all().filter((entity): entity is UnitEntity =>
    entity.category === 'unit' && entity.team === team && (entity.kind === 'worker' || entity.kind === 'builder')
    && entity.hp > 0 && !entity.moveTarget && !entity.attackMoveTarget
    && simulation.economy.taskFor(entity.id) === null && simulation.construction.taskFor(entity.id) === null);
}

/** The next entry after `afterId`, going around; the first when `afterId` is not in the list. */
export function nextAfter<T extends { id: string }>(list: readonly T[], afterId: string | null): T | null {
  if (list.length === 0) return null;
  const index = afterId === null ? -1 : list.findIndex((item) => item.id === afterId);
  return list[(index + 1) % list.length];
}

const BARRACKS_UNITS: UnitKind[] = ['soldier', 'archer', 'shieldbearer', 'scout', 'knight', 'lancer'];

/**
 * Barracks standing idle: built, empty queue for a while, and a unit it could train right now (money
 * and room). One that waits for gold or for room is not "idle", the player already knows why.
 */
export class IdleBarracks {
  private readonly since = new Map<string, number>();

  list(simulation: Simulation, team: Team): BuildingEntity[] {
    const tick = simulation.clock.ticks;
    const seen = new Set<string>();
    const idle: BuildingEntity[] = [];
    for (const entity of simulation.entities.all()) {
      if (entity.category !== 'building' || entity.team !== team || entity.kind !== 'barracks') continue;
      seen.add(entity.id);
      if (!simulation.production.trains(entity) || simulation.production.queueFor(entity.id).length > 0) {
        this.since.delete(entity.id);
        continue;
      }
      if (!this.since.has(entity.id)) this.since.set(entity.id, tick);
      if (tick - (this.since.get(entity.id) ?? tick) >= HUD_ALERTS.idleBarracksSeconds * TICKS_PER_SECOND) idle.push(entity);
    }
    for (const id of Array.from(this.since.keys())) if (!seen.has(id)) this.since.delete(id);
    if (idle.length === 0 || !this.couldTrain(simulation, team)) return [];
    return idle;
  }

  private couldTrain(simulation: Simulation, team: Team): boolean {
    const cap = simulation.production.getCapacity(team);
    if (cap.militaryUnits + cap.militaryQueued >= cap.militaryCapacity) return false;
    if (cap.totalUnits + cap.totalQueued >= cap.maxTotalUnits) return false;
    const stock = simulation.teams[team];
    return BARRACKS_UNITS.some((kind) => BALANCE.units[kind].coins <= stock.coins && BALANCE.units[kind].wood <= stock.wood);
  }
}

export type PopulationBlock = 'civilian' | 'military' | 'total';

/** Which limits stop production right now (what a produce order would be refused for). */
export function populationBlocks(cap: TeamCapacity): PopulationBlock[] {
  const blocks: PopulationBlock[] = [];
  // The slots the player can fix by building come first; the overall limit last.
  if (cap.civilianCapacity > 0 && cap.civilianUnits + cap.civilianQueued >= cap.civilianCapacity) blocks.push('civilian');
  if (cap.militaryCapacity > 0 && cap.militaryUnits + cap.militaryQueued >= cap.militaryCapacity) blocks.push('military');
  if (cap.totalUnits + cap.totalQueued >= cap.maxTotalUnits) blocks.push('total');
  return blocks;
}

/** Reports a limit only the moment it is reached, so the notice does not repeat. */
export class PopulationWatcher {
  private previous: Set<PopulationBlock> | null = null;

  update(blocks: readonly PopulationBlock[]): PopulationBlock[] {
    const now = new Set(blocks);
    const fresh = this.previous === null ? [] : blocks.filter((block) => !this.previous?.has(block));
    this.previous = now;
    return fresh;
  }
}
