import config from '../../../config/races.v1.json';
import { BALANCE } from '../../config/balance';
import type { Owner, Team } from '../../map/MapGrid';
import type { BuildingKind, UnitEntity, UnitKind } from '../entities/EntityStore';

export const RACES = ['raffitz', 'tengui', 'puggnas'] as const;
export type Race = (typeof RACES)[number];
export const RACE_CONFIG = config;

export const RACE_NAMES: Record<Race, string> = { raffitz: 'Raffitz', tengui: 'Tengui', puggnas: 'Puggnas' };

export function parseRace(value: unknown): Race | null {
  return RACES.find((race) => race === value) ?? null;
}

/** What each side plays as; `null` is the game without races (the AI and the training). */
export type TeamRaces = Record<Team, Race | null>;

export function raceOf(races: TeamRaces, owner: Owner): Race | null {
  return owner === 'neutral' ? null : races[owner];
}

/** The unit only this race trains, at its barracks. */
export function uniqueUnitOf(race: Race | null): UnitKind | null {
  return race === null ? null
    : (Object.keys(RACE_CONFIG.units) as Array<keyof typeof RACE_CONFIG.units>).find((kind) => RACE_CONFIG.units[kind].race === race) ?? null;
}

const isTough = (kind: UnitKind) => (RACE_CONFIG.tengui.toughKinds as string[]).includes(kind);

export function unitCost(race: Race | null, kind: UnitKind): { coins: number; wood: number } {
  const { coins, wood } = BALANCE.units[kind];
  const factor = race === 'tengui' && isTough(kind) ? RACE_CONFIG.tengui.costMultiplier : 1;
  return { coins: Math.round(coins * factor), wood: Math.round(wood * factor) };
}

export function unitMaxHp(race: Race | null, kind: UnitKind): number {
  const factor = race === 'tengui' && isTough(kind) ? RACE_CONFIG.tengui.hpMultiplier : 1;
  return Math.round(BALANCE.units[kind].hp * factor);
}

export function buildingCost(race: Race | null, kind: BuildingKind): { coins: number; wood: number; stone: number } {
  const { coins, wood, stone } = BALANCE.buildings[kind];
  const factor = race === 'puggnas' ? RACE_CONFIG.puggnas.buildingCostMultiplier : 1;
  // Rounded up, so a cheap piece such as a barricade never gets more than the stated discount.
  return { coins: Math.ceil(coins * factor), wood: Math.ceil(wood * factor), stone: Math.ceil(stone * factor) };
}

/** Sight radius (or the tower's half span) as this race builds it. */
export function buildingSight(race: Race | null, radius: number): number {
  return race === 'puggnas' ? Math.round(radius * RACE_CONFIG.puggnas.buildingVisionMultiplier) : radius;
}

export function economyMultiplier(race: Race | null): number {
  return race === 'raffitz' ? RACE_CONFIG.raffitz.economyMultiplier : 1;
}

type VillageTierName = keyof typeof BALANCE.buildings.village.tiers;

export interface VillageIncome { coins: number; wood: number; stone: number }

/** What a colonized village pays each interval; `null` for a Tengui sanctuary, which pays nothing. */
export function villageIncome(race: Race | null, tier: VillageTierName): VillageIncome | null {
  if (race === null) {
    const { coins, wood, stone } = BALANCE.buildings.village.tiers[tier].income;
    return { coins, wood, stone };
  }
  const income = RACE_CONFIG[race].village.income;
  return income ? income[tier] : null;
}

export function villageLevy(race: Race | null, tier: VillageTierName): { count: number; restockSeconds: number; kinds: string[] } {
  return race === null ? BALANCE.buildings.village.tiers[tier].levy : RACE_CONFIG[race].village.levy[tier];
}

/** Disciples and vassals differ from the units the side trains itself. */
export function applyRaceToLevy(unit: UnitEntity, race: Race | null): void {
  const base = BALANCE.units[unit.kind];
  if (race === 'tengui') {
    // Counted from the common unit, so it does not stack with the race's own toughness.
    unit.maxHp = Math.round(base.hp * RACE_CONFIG.tengui.village.levyHpMultiplier);
    unit.hp = unit.maxHp;
    unit.damage = Math.round(base.damage * RACE_CONFIG.tengui.village.levyDamageMultiplier);
  } else if (race === 'puggnas') {
    unit.vision = Math.round(base.vision * RACE_CONFIG.puggnas.village.levyVisionMultiplier);
  }
}

/** Applied once, when a unit enters the map. */
export function applyRaceToUnit(unit: UnitEntity, race: Race | null): void {
  unit.maxHp = unitMaxHp(race, unit.kind);
  unit.hp = unit.maxHp;
}
