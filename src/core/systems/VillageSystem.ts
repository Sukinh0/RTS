import { BALANCE } from '../../config/balance';
import { TICKS_PER_SECOND } from '../../config/runtime';
import type { MapDefinition, Team } from '../../map/MapGrid';
import type { CommandResult, VillageChoice, VillageChoiceCommand } from '../commands/MoveCommand';
import { EntityStore, type BuildingEntity, type UnitEntity, type UnitKind } from '../entities/EntityStore';
import type { TeamStock } from './EconomySystem';
import { applyRaceToLevy, villageIncome, villageLevy, type Race } from '../races/races';

export type VillageTier = 'near' | 'center';

type TierConfig = typeof BALANCE.buildings.village.tiers[VillageTier];

export interface VillageState {
  id: string;
  tier: VillageTier;
  /** The side whose end of the map it sits on, when it sits on one. */
  near: Team | null;
  /** What the current owner picked; null while neutral or waiting for the choice. */
  choice: VillageChoice | null;
  /** The side that has just won the village and still has to pick. */
  pending: Team | null;
  /** A side's first choice stays final, even if it loses the village and wins it back. */
  firstChoice: Partial<Record<Team, VillageChoice>>;
  /** Fighters this village handed over that are still alive. */
  levy: Set<string>;
  nextIncomeTick: number;
  nextLevyTick: number;
}

export const VILLAGE_FALL_HP_SHARE = 0.5;

export function villageTier(tier: VillageTier): TierConfig {
  return BALANCE.buildings.village.tiers[tier];
}

/**
 * Neutral villages: they shoot whoever comes close and have a life bar. When it runs out they
 * change hands instead of dying. The winner chooses once: colonize (the village pays resources)
 * or ally (the village hands over fighters and makes new ones as they fall). Allied fighters
 * stand outside the barracks limit.
 */
export class VillageSystem {
  private readonly states = new Map<string, VillageState>();
  private raceRule: (team: Team) => Race | null = () => null;
  private levyBonus: (villageId: string) => number = () => 0;

  setRaceRule(rule: (team: Team) => Race | null): void {
    this.raceRule = rule;
  }

  /** Extra fighters an allied village keeps, such as those its barracks houses. */
  setLevyBonus(rule: (villageId: string) => number): void {
    this.levyBonus = rule;
  }

  private fallListener: (village: BuildingEntity, team: Team) => void = () => {};

  onFall(listener: (village: BuildingEntity, team: Team) => void): void {
    this.fallListener = listener;
  }

  /** What this village gives the side that holds it, or would give it. */
  offerFor(villageId: string, team: Team) {
    const tier = this.states.get(villageId)?.tier ?? 'near';
    const race = this.raceRule(team);
    const levy = villageLevy(race, tier);
    return {
      race, income: villageIncome(race, tier), everySeconds: villageTier(tier).income.everySeconds,
      levy: { ...levy, count: levy.count + this.levyBonus(villageId) },
    };
  }

  constructor(
    private readonly entities: EntityStore,
    private readonly teams: TeamStock,
    private readonly onIncome: (team: Team, coins: number, wood: number, stone: number) => void,
    private readonly onLevy: (unit: UnitEntity) => void,
  ) {}

  create(definition: MapDefinition): void {
    for (const village of definition.villages ?? []) {
      const config = villageTier(village.tier);
      const entity = this.entities.createBuilding('neutral', 'village', village.x, village.y);
      entity.hp = config.hp;
      entity.maxHp = config.hp;
      // Keep the id given by the map: it is how the map file, the AI and the tests name it.
      this.entities.rename(entity.id, village.id);
      this.states.set(village.id, {
        id: village.id, tier: village.tier, near: village.near ?? null, choice: null, pending: null, firstChoice: {},
        levy: new Set(), nextIncomeTick: 0, nextLevyTick: 0,
      });
    }
  }

  all(): BuildingEntity[] {
    return [...this.states.keys()].flatMap((id) => {
      const entity = this.entities.get(id);
      return entity && entity.category === 'building' ? [entity] : [];
    });
  }

  stateOf(id: string): VillageState | undefined {
    return this.states.get(id);
  }

  /** Hypnotized village fighters leave their village but still take no barracks room. */
  private readonly released = new Set<string>();

  release(unitId: string): void {
    for (const state of this.states.values()) state.levy.delete(unitId);
    this.released.add(unitId);
  }

  isLevy(unitId: string): boolean {
    if (this.released.has(unitId)) return true;
    for (const state of this.states.values()) if (state.levy.has(unitId)) return true;
    return false;
  }

  /** The defenders' stats for combat. */
  shotOf(village: BuildingEntity): { damage: number; range: number; cooldownSeconds: number } | null {
    const state = this.states.get(village.id);
    return state ? villageTier(state.tier).shot : null;
  }

  /** A side has taken the life bar down to nothing. */
  fall(village: BuildingEntity, team: Team, tick: number): void {
    const state = this.states.get(village.id);
    if (!state) return;
    state.levy.clear(); // the old owner's fighters stay his, but the village no longer makes more
    state.choice = null;
    state.pending = null;
    village.team = team;
    this.fallListener(village, team);
    village.hp = Math.max(1, Math.round(village.maxHp * VILLAGE_FALL_HP_SHARE));
    const first = state.firstChoice[team];
    if (first) this.apply(state, first, tick);
    else state.pending = team;
  }

  choose(command: VillageChoiceCommand, tick: number): CommandResult {
    const village = this.entities.get(command.villageId);
    const state = this.states.get(command.villageId);
    if (!village || !state) return { accepted: false, reason: 'not-a-village' };
    if (state.pending !== command.team || village.team !== command.team) return { accepted: false, reason: 'no-choice-pending' };
    state.firstChoice[command.team] = command.choice;
    state.pending = null;
    this.apply(state, command.choice, tick);
    return { accepted: true };
  }

  private apply(state: VillageState, choice: VillageChoice, tick: number): void {
    state.choice = choice;
    state.nextIncomeTick = tick + Math.round(villageTier(state.tier).income.everySeconds * TICKS_PER_SECOND);
    state.nextLevyTick = tick;
  }

  update(tick: number): void {
    for (const state of this.states.values()) {
      const village = this.entities.get(state.id);
      if (!village || village.category !== 'building' || village.team === 'neutral' || !state.choice) continue;
      const team: Team = village.team;
      const offer = this.offerFor(state.id, team);
      if (state.choice === 'colonize') {
        if (!offer.income || tick < state.nextIncomeTick) continue;
        state.nextIncomeTick = tick + Math.round(offer.everySeconds * TICKS_PER_SECOND);
        this.teams[team].coins += offer.income.coins;
        this.teams[team].wood += offer.income.wood;
        this.teams[team].stone += offer.income.stone;
        this.onIncome(team, offer.income.coins, offer.income.wood, offer.income.stone);
        continue;
      }
      for (const id of [...state.levy]) if (!this.entities.get(id)) state.levy.delete(id);
      if (state.levy.size >= offer.levy.count || tick < state.nextLevyTick) continue;
      const kind = offer.levy.kinds[state.levy.size % offer.levy.kinds.length] as UnitKind;
      const spot = this.freeSpotAround(village);
      const owned = this.entities.all().filter((e) => e.category === 'unit' && e.team === team).length;
      if (!spot || owned >= BALANCE.map.unitCapPerTeam) continue;
      const unit = this.entities.spawnUnit(team, kind, spot[0], spot[1]);
      applyRaceToLevy(unit, offer.race);
      state.levy.add(unit.id);
      state.nextLevyTick = tick + Math.round(offer.levy.restockSeconds * TICKS_PER_SECOND);
      this.onLevy(unit);
    }
  }

  private freeSpotAround(village: BuildingEntity): [number, number] | null {
    for (let ring = 1; ring <= 4; ring += 1) {
      for (let dy = -ring; dy < village.height + ring; dy += 1) {
        for (let dx = -ring; dx < village.width + ring; dx += 1) {
          const edge = dx === -ring || dy === -ring || dx === village.width + ring - 1 || dy === village.height + ring - 1;
          if (!edge) continue;
          const x = village.x + dx;
          const y = village.y + dy;
          if (this.entities.map.contains(x, y) && this.entities.isFreeForUnit(x, y, '')) return [x, y];
        }
      }
    }
    return null;
  }
}
