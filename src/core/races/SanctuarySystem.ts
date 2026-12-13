import { euclid } from '../../map/euclid';
import { TICKS_PER_SECOND } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { BuildingEntity, EntityStore } from '../entities/EntityStore';
import type { VillageSystem } from '../systems/VillageSystem';
import { RACE_CONFIG, type TeamRaces } from './races';

export interface AuraCircle {
  /** Centre in cell units. */
  x: number;
  y: number;
  radius: number;
}

const centre = (building: BuildingEntity) => ({
  x: building.x + (building.width - 1) / 2,
  y: building.y + (building.height - 1) / 2,
});

/**
 * Tengui sanctuaries: while a side holds at least one colonized village, its base and each
 * sanctuary give off a healing circle. Every circle grows with the number of sanctuaries.
 * Overlapping circles do not add up: a unit is healed once per pulse.
 */
export class SanctuarySystem {
  private readonly nextPulse = new Map<Team, number>();
  /** Tick of each side's latest pulse, for the picture only. */
  readonly lastPulse = new Map<Team, number>();

  constructor(
    private readonly entities: EntityStore,
    private readonly villages: VillageSystem,
    private readonly races: TeamRaces,
  ) {}

  /** Wherever the base and the villages are on the map. */
  circles(team: Team): AuraCircle[] {
    if (this.races[team] !== 'tengui') return [];
    const sanctuaries = this.villages.all()
      .filter((village) => village.team === team && this.villages.stateOf(village.id)?.choice === 'colonize');
    if (sanctuaries.length === 0) return [];
    const config = RACE_CONFIG.tengui.sanctuary;
    const radius = Math.min(config.maxRadius,
      config.firstRadius + (sanctuaries.length - 1) * config.radiusPerExtraSanctuary);
    const base = this.entities.get(`${team}-base`);
    const sources = base && base.category === 'building' ? [base, ...sanctuaries] : sanctuaries;
    return sources.map((source) => ({ ...centre(source), radius }));
  }

  update(tick: number): void {
    for (const team of ['blue', 'red'] as const) {
      const circles = this.circles(team);
      if (circles.length === 0) {
        this.nextPulse.delete(team);
        continue;
      }
      const interval = Math.round(RACE_CONFIG.tengui.sanctuary.pulseSeconds * TICKS_PER_SECOND);
      const due = this.nextPulse.get(team);
      if (due === undefined) {
        this.nextPulse.set(team, tick + interval);
        continue;
      }
      if (tick < due) continue;
      this.nextPulse.set(team, tick + interval);
      this.lastPulse.set(team, tick);
      for (const unit of this.entities.all()) {
        if (unit.category !== 'unit' || unit.team !== team || unit.hp <= 0 || unit.hp >= unit.maxHp) continue;
        if (!circles.some((circle) => euclid(unit.x - circle.x, unit.y - circle.y) <= circle.radius)) continue;
        unit.hp = Math.min(unit.maxHp, unit.hp + Math.ceil(unit.maxHp * RACE_CONFIG.tengui.sanctuary.healShare));
      }
    }
  }
}
