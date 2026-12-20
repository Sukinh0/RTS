import { TICKS_PER_SECOND } from '../../config/runtime';
import type { Point, Team } from '../../map/MapGrid';
import type { CommandResult, VillageUpgradeCommand } from '../commands/MoveCommand';
import type { BuildingEntity, EntityStore } from '../entities/EntityStore';
import type { TeamStock } from '../systems/EconomySystem';
import type { VillageSystem } from '../systems/VillageSystem';
import { RACE_CONFIG, type TeamRaces } from './races';

const CONFIG = RACE_CONFIG.villageUpgrades;
export type UpgradeKind = 'tower' | 'barracks' | 'goldmine';
export const UPGRADE_ORDER = CONFIG.order as UpgradeKind[];

/** How far from the village its works may go. */
const SEARCH_RINGS = 8;

interface Job {
  kind: UpgradeKind;
  /** When the gold arrives and the villagers start. */
  startTick: number;
  buildingId: string | null;
}

interface Works {
  built: Partial<Record<UpgradeKind, string>>;
  job: Job | null;
  nextMineTick: number;
}

/**
 * A side with a race pays gold and the village raises its next work: watch tower, then barracks,
 * then gold mine. The works go to whoever holds the village and can be destroyed one by one.
 */
export class VillageUpgradeSystem {
  private readonly works = new Map<string, Works>();
  private onBuilt: () => void = () => {};

  constructor(
    private readonly entities: EntityStore,
    private readonly villages: VillageSystem,
    private readonly stocks: TeamStock,
    private readonly races: TeamRaces,
  ) {}

  setOnBuilt(listener: () => void): void {
    this.onBuilt = listener;
  }

  private worksOf(villageId: string): Works {
    let works = this.works.get(villageId);
    if (!works) this.works.set(villageId, works = { built: {}, job: null, nextMineTick: 0 });
    return works;
  }

  private building(id: string | null | undefined): BuildingEntity | null {
    const entity = id ? this.entities.get(id) : undefined;
    return entity && entity.category === 'building' && entity.hp > 0 ? entity : null;
  }

  /** The finished work of this kind that still stands. */
  standing(villageId: string, kind: UpgradeKind): BuildingEntity | null {
    const building = this.building(this.works.get(villageId)?.built[kind]);
    return building && !building.underConstruction ? building : null;
  }

  /** The first work in order that is missing, so a destroyed one is rebuilt before anything new. */
  nextKind(villageId: string): UpgradeKind | null {
    return UPGRADE_ORDER.find((kind) => !this.standing(villageId, kind)) ?? null;
  }

  /** Every work the village still lacks, in the default order: the choices the player has. */
  availableKinds(villageId: string): UpgradeKind[] {
    return UPGRADE_ORDER.filter((kind) => !this.standing(villageId, kind));
  }

  jobOf(villageId: string): { kind: UpgradeKind; delivering: boolean } | null {
    const job = this.works.get(villageId)?.job;
    return job ? { kind: job.kind, delivering: job.buildingId === null } : null;
  }

  order(command: VillageUpgradeCommand, tick: number): CommandResult {
    const village = this.entities.get(command.villageId);
    const state = this.villages.stateOf(command.villageId);
    if (!village || village.category !== 'building' || !state) return { accepted: false, reason: 'not-a-village' };
    if (village.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (!this.races[command.team] || !state.choice) return { accepted: false, reason: 'upgrade-unavailable' };
    const works = this.worksOf(village.id);
    if (works.job) return { accepted: false, reason: 'upgrade-in-progress' };
    const kind = command.upgradeKind ?? this.nextKind(village.id);
    if (!kind || !UPGRADE_ORDER.includes(kind) || this.standing(village.id, kind)) {
      return { accepted: false, reason: 'upgrade-unavailable' };
    }
    if (!this.findSpot(village, kind)) return { accepted: false, reason: 'blocked' };
    const stock = this.stocks[command.team];
    if (stock.coins < CONFIG.cost) return { accepted: false, reason: 'insufficient-coins' };
    stock.coins -= CONFIG.cost;
    works.job = { kind, startTick: tick + Math.round(CONFIG.deliverySeconds * TICKS_PER_SECOND), buildingId: null };
    return { accepted: true };
  }

  /** The village fell: what stands or is going up changes sides with it. Returns those buildings. */
  handOver(villageId: string, team: Team): BuildingEntity[] {
    const works = this.works.get(villageId);
    if (!works) return [];
    const ids = [...Object.values(works.built), works.job?.buildingId];
    const buildings = [...new Set(ids)].flatMap((id) => this.building(id) ?? []);
    for (const building of buildings) this.entities.changeBuildingOwner(building, team);
    return buildings;
  }

  /** A village's barracks serves its owner only when the village is colonized. */
  isIdle(building: BuildingEntity): boolean {
    return building.kind === 'barracks' && building.outpost !== undefined
      && this.villages.stateOf(building.outpost)?.choice !== 'colonize';
  }

  /** More allied fighters while the village's barracks stands. */
  levyBonus(villageId: string): number {
    const state = this.villages.stateOf(villageId);
    return state && this.standing(villageId, 'barracks') ? CONFIG.barracks.levyBonus[state.tier] : 0;
  }

  update(tick: number): void {
    for (const [villageId, works] of this.works) {
      const village = this.entities.get(villageId);
      if (!village || village.category !== 'building' || village.team === 'neutral') continue;
      this.advance(village, works, tick);
      this.payMine(village.team, villageId, works, tick);
    }
  }

  private advance(village: BuildingEntity, works: Works, tick: number): void {
    const job = works.job;
    if (!job || tick < job.startTick) return;
    if (job.buildingId === null) {
      // Someone may be standing on the ground: the villagers wait for room.
      const spot = this.findSpot(village, job.kind);
      if (!spot) return;
      job.buildingId = this.layFoundation(village, job.kind, spot).id;
      return;
    }
    const building = this.building(job.buildingId);
    if (!building) {
      works.job = null; // destroyed while going up
      return;
    }
    building.buildProgressTicks += 1;
    // Added bit by bit, so damage taken while going up stays.
    building.hp = Math.min(building.maxHp, building.hp + (building.maxHp - 1) / building.buildTotalTicks);
    if (building.buildProgressTicks < building.buildTotalTicks) return;
    building.underConstruction = false;
    building.hp = Math.round(building.hp);
    works.built[job.kind] = building.id;
    works.job = null;
    if (job.kind === 'goldmine') works.nextMineTick = tick + this.mineInterval();
    this.onBuilt();
  }

  private mineInterval(): number {
    return Math.round(CONFIG.goldmine.everySeconds * TICKS_PER_SECOND);
  }

  private payMine(team: Team, villageId: string, works: Works, tick: number): void {
    if (!this.standing(villageId, 'goldmine') || tick < works.nextMineTick) return;
    // Nothing is paid while the new owner has yet to choose.
    if (!this.villages.stateOf(villageId)?.choice) return;
    works.nextMineTick = tick + this.mineInterval();
    this.stocks[team].coins += CONFIG.goldmine.coins;
  }

  private layFoundation(village: BuildingEntity, kind: UpgradeKind, [x, y]: Point): BuildingEntity {
    const building = this.entities.createBuilding(village.team, kind, x, y, true);
    building.outpost = village.id;
    building.maxHp = CONFIG[kind].hp;
    building.buildTotalTicks = Math.round(CONFIG[kind].buildSeconds * TICKS_PER_SECOND);
    return building;
  }

  /** The nearest free ground around the village, leaving a lane to walk between the two if it can. */
  private findSpot(village: BuildingEntity, kind: UpgradeKind): Point | null {
    const size = kind === 'barracks' ? 3 : 2;
    for (const lane of [1, 0]) {
      for (let ring = 1 + lane; ring <= SEARCH_RINGS; ring += 1) {
        const left = village.x - ring - size + 1;
        const right = village.x + village.width - 1 + ring;
        const top = village.y - ring - size + 1;
        const bottom = village.y + village.height - 1 + ring;
        for (let y = top; y <= bottom; y += 1) {
          for (let x = left; x <= right; x += 1) {
            if (x !== left && x !== right && y !== top && y !== bottom) continue;
            if (this.entities.isAreaFreeForBuilding(x, y, size, size) && this.hasLane(x, y, size, lane)) return [x, y];
          }
        }
      }
    }
    return null;
  }

  private hasLane(x: number, y: number, size: number, lane: number): boolean {
    for (let row = y - lane; row < y + size + lane; row += 1) {
      for (let col = x - lane; col < x + size + lane; col += 1) {
        const cell = this.entities.map.cellAt(col, row);
        if (cell && cell.structureTeam !== null) return false;
      }
    }
    return true;
  }
}
