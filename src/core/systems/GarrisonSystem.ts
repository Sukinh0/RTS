import { BALANCE } from '../../config/balance';
import type { Point, Team } from '../../map/MapGrid';
import type { CommandResult, GarrisonCommand, UngarrisonCommand } from '../commands/MoveCommand';
import type { BuildingEntity, EntityStore, UnitEntity } from '../entities/EntityStore';
import type { MovementSystem } from './MovementSystem';

/** An archer inside a finished tower makes it shoot. */
export const TOWER_GARRISON = BALANCE.buildings.tower.garrison;

const cellsAround = (building: BuildingEntity): Point[] => {
  const cells: Point[] = [];
  for (let y = building.y - 1; y <= building.y + building.height; y += 1) {
    for (let x = building.x - 1; x <= building.x + building.width; x += 1) {
      const inside = x >= building.x && x < building.x + building.width
        && y >= building.y && y < building.y + building.height;
      if (!inside) cells.push([x, y]);
    }
  }
  return cells;
};

const touches = (unit: UnitEntity, building: BuildingEntity) =>
  unit.x >= building.x - 1 && unit.x <= building.x + building.width
  && unit.y >= building.y - 1 && unit.y <= building.y + building.height;

/**
 * Walks an archer to a tower and takes it in or out. While inside, the archer is not on the map:
 * it lives in `tower.garrison`, still counts as a soldier, and dies if the tower falls.
 */
export class GarrisonSystem {
  /** Archer id to the tower it is walking to. */
  private readonly walking = new Map<string, string>();

  constructor(
    private readonly entities: EntityStore,
    private readonly movement: MovementSystem,
    /** Drops everything else the unit was doing before it leaves the map. */
    private readonly release: (unit: UnitEntity) => void,
  ) {}

  isHeadingTo(unitId: string): string | null {
    return this.walking.get(unitId) ?? null;
  }

  cancel(unitId: string): void {
    this.walking.delete(unitId);
  }

  private towerFor(team: Team, buildingId: string): BuildingEntity | Extract<CommandResult, { accepted: false }> {
    const tower = this.entities.get(buildingId);
    if (!tower || tower.category !== 'building') return { accepted: false, reason: 'unknown-building' };
    if (tower.team !== team) return { accepted: false, reason: 'wrong-owner' };
    // A village's own tower shoots by itself and takes nobody in.
    if (tower.kind !== 'tower' || tower.outpost) return { accepted: false, reason: 'unsupported-building' };
    if (tower.underConstruction) return { accepted: false, reason: 'under-construction' };
    return tower;
  }

  issue(command: GarrisonCommand, currentTick: number): CommandResult {
    const unit = this.entities.get(command.unitId);
    if (!unit || unit.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (unit.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (unit.kind !== TOWER_GARRISON.unitKind) return { accepted: false, reason: 'not-archer' };
    const tower = this.towerFor(command.team, command.buildingId);
    if ('accepted' in tower) return tower;
    if (tower.garrison) return { accepted: false, reason: 'tower-occupied' };
    if (!touches(unit, tower) && !this.walkTo(unit, tower, currentTick)) return { accepted: false, reason: 'no-path' };
    this.walking.set(unit.id, tower.id);
    return { accepted: true };
  }

  leave(command: UngarrisonCommand): CommandResult {
    const tower = this.towerFor(command.team, command.buildingId);
    if ('accepted' in tower) return tower;
    const unit = tower.garrison;
    if (!unit) return { accepted: false, reason: 'tower-empty' };
    const cell = cellsAround(tower).find(([x, y]) => this.entities.isFreeForUnit(x, y, unit.id));
    if (!cell) return { accepted: false, reason: 'blocked' };
    [unit.x, unit.y] = cell;
    tower.garrison = null;
    this.entities.restoreUnit(unit);
    return { accepted: true };
  }

  private walkTo(unit: UnitEntity, tower: BuildingEntity, currentTick: number): boolean {
    const cells = cellsAround(tower)
      .filter(([x, y]) => this.entities.isFreeForUnit(x, y, unit.id))
      .sort((a, b) => Math.hypot(a[0] - unit.x, a[1] - unit.y) - Math.hypot(b[0] - unit.x, b[1] - unit.y));
    return cells.some((destination) => {
      const result = this.movement.issue({ type: 'move', team: unit.team, unitId: unit.id, destination }, currentTick);
      // An order given during the cooldown is kept, as for any other march.
      if (!result.accepted && result.reason === 'cooldown' && this.movement.hasStaticPath(unit, destination)) {
        unit.moveTarget = destination;
        return true;
      }
      return result.accepted;
    });
  }

  update(currentTick: number): boolean {
    let changed = false;
    for (const [unitId, towerId] of this.walking) {
      const unit = this.entities.get(unitId);
      const tower = this.entities.get(towerId);
      if (!unit || unit.category !== 'unit' || !tower || tower.category !== 'building' || tower.garrison) {
        this.walking.delete(unitId);
        continue;
      }
      if (touches(unit, tower)) {
        this.walking.delete(unitId);
        this.release(unit);
        unit.moveTarget = null;
        unit.attackMoveTarget = null;
        this.entities.remove(unit.id);
        tower.garrison = unit;
        changed = true;
      } else if (!unit.moveTarget && currentTick >= unit.cooldownUntilTick && !this.walkTo(unit, tower, currentTick)) {
        this.walking.delete(unitId);
      }
    }
    return changed;
  }
}
