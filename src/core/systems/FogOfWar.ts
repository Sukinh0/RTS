import { BALANCE } from '../../config/balance';
import { RACE_CONFIG } from '../races/races';
import { FOREST_COVER } from './ForestCoverSystem';
import { MapGrid, type Owner, type Point, type Team, type Terrain } from '../../map/MapGrid';
import { EntityStore, type BuildingEntity, type GameEntity, type UnitEntity } from '../entities/EntityStore';

export type FogState = 'unknown' | 'explored' | 'visible';
export type BuildingMemory = Readonly<Pick<BuildingEntity, 'id' | 'team' | 'kind' | 'x' | 'y' | 'width' | 'height' | 'hp' | 'maxHp'>>;
export type ObservedEntity = Readonly<GameEntity>;

export interface FogCellView {
  state: FogState;
  terrain: Terrain | null;
  building: BuildingMemory | null;
}

interface TeamFog {
  state: Uint8Array;
  visible: Uint8Array;
  terrain: Array<Terrain | null>;
  buildings: Map<number, BuildingMemory>;
  /** The map revision the remembered terrain was last read at. */
  terrainRevision: number;
  /** What the building memory was last rebuilt from; an identical signature means the rebuild would be a no-op. */
  buildingSignature: number[] | null;
  /** What every building of the team sees; rebuilt only when the buildings or the sight rule change. */
  buildingVisible: Uint8Array;
  /** What buildingVisible was last built from. */
  staticSignature: Array<number | string> | null;
  /** The cells of buildingVisible that are set, in order. */
  buildingCells: Int32Array;
  /** Cells visible after the last pass, so the next one only touches what changed. */
  visibleCells: number[];
  /** Cells that are no longer unknown. */
  revealedCount: number;
}

// Cell states: 0 unknown, 1 explored, 2 visible (see STATE_NAMES).
const CELL_VISIBLE = 2;

const TOWER_HALF_SPAN = 9;

const STATE_NAMES: FogState[] = ['unknown', 'explored', 'visible'];

/** Per-team observation and memory; callers receive snapshots, never hidden entity references. */
export class FogOfWar {
  private readonly teams: Record<Team, TeamFog>;

  constructor(private readonly map: MapGrid, private readonly entities: EntityStore) {
    const makeFog = (): TeamFog => ({
      state: new Uint8Array(map.width * map.height),
      visible: new Uint8Array(map.width * map.height),
      terrain: Array<Terrain | null>(map.width * map.height).fill(null),
      buildings: new Map(),
      terrainRevision: -1,
      buildingSignature: null,
      buildingVisible: new Uint8Array(map.width * map.height),
      staticSignature: null,
      buildingCells: new Int32Array(0),
      visibleCells: [],
      revealedCount: 0,
    });
    this.teams = { blue: makeFog(), red: makeFog() };
  }

  private readonly buildingSignature: number[] = [];
  private sightRule: (owner: Owner, radius: number) => number = (_owner, radius) => radius;
  /** Bumped whenever the sight rule is set, so the cached building sight is built again. */
  private sightRevision = 0;
  private readonly staticSignature: Array<number | string> = [];

  /** How far a side's buildings see, given the standard radius. */
  setSightRule(rule: (owner: Owner, radius: number) => number): void {
    this.sightRule = rule;
    this.sightRevision += 1;
  }

  /** Something the sight rule reads has changed (a race was chosen): the cached building sight is stale. */
  invalidateBuildingSight(): void {
    this.sightRevision += 1;
  }

  private towerHalfSpan(team: Team): number {
    return this.sightRule(team, TOWER_HALF_SPAN);
  }

  /** Back to a map nobody has seen: for a match whose sight rule is set after the first look. */
  forget(): void {
    for (const fog of Object.values(this.teams)) {
      fog.state.fill(0);
      fog.visible.fill(0);
      fog.terrain.fill(null);
      fog.buildings.clear();
      fog.terrainRevision = -1;
      fog.buildingSignature = null;
      fog.staticSignature = null;
      fog.buildingCells = new Int32Array(0);
      fog.visibleCells = [];
      fog.revealedCount = 0;
    }
  }

  update(): void {
    for (const team of ['blue', 'red'] as const) this.updateTeam(team);
  }

  cell(team: Team, x: number, y: number): FogCellView | null {
    if (!this.map.contains(x, y)) return null;
    const index = this.index(x, y);
    const fog = this.teams[team];
    return {
      state: STATE_NAMES[fog.state[index]],
      terrain: fog.terrain[index],
      building: fog.buildings.get(index) ? { ...fog.buildings.get(index)! } : null,
    };
  }

  stateAt(team: Team, x: number, y: number): FogState | null {
    if (!this.map.contains(x, y)) return null;
    return STATE_NAMES[this.teams[team].state[this.index(x, y)]];
  }

  /** Includes current friendly entities and only currently observable enemies. */
  visibleEntities(team: Team): ObservedEntity[] {
    return this.entities.all()
      .filter((entity) => this.isEntityVisible(team, entity))
      .map((entity) => entity.category === 'unit'
        ? { ...entity, moveTarget: entity.moveTarget ? [entity.moveTarget[0], entity.moveTarget[1]] as Point : null }
        : { ...entity });
  }

  knownBuildings(team: Team): BuildingMemory[] {
    const unique = new Map<string, BuildingMemory>();
    for (const building of this.teams[team].buildings.values()) unique.set(building.id, building);
    return [...unique.values()].map((building) => ({ ...building }));
  }

  /** A cell that is no longer unknown (explored or visible): its terrain and remembered buildings are known. */
  isRevealed(team: Team, x: number, y: number): boolean {
    const state = this.stateAt(team, x, y);
    return state !== null && state !== 'unknown';
  }

  /** Live sight: the cell is inside some friendly vision right now (not merely explored earlier). */
  isLive(team: Team, x: number, y: number): boolean {
    return this.map.contains(x, y) && this.teams[team].state[this.index(x, y)] === CELL_VISIBLE;
  }

  isEntityVisible(team: Team, entity: GameEntity): boolean {
    if (entity.team === team) return true;
    if (entity.category === 'unit') {
      // Classic RTS fog: enemy units show only on cells in current vision, never on merely explored ground.
      if (!this.isLive(team, entity.x, entity.y)) return false;
      // A hidden ambusher stays out of sight even on revealed ground, towers included.
      if (entity.hidden) return this.enemyWithin(entity, RACE_CONFIG.units.ambusher.revealDistance);
      if (entity.inCover && !this.enemyWithin(entity, FOREST_COVER.revealDistance)) return false;
      if (entity.kind !== 'scout') return true;
      return this.isWithinTowerVision(team, entity.x, entity.y)
        || this.enemyWithin(entity, BALANCE.units.scout.stealthDetectionDistance);
    }
    for (let y = entity.y; y < entity.y + entity.height; y += 1) {
      for (let x = entity.x; x < entity.x + entity.width; x += 1) {
        if (this.isLive(team, x, y)) return true;
      }
    }
    return false;
  }

  isWithinTowerVision(team: Team, x: number, y: number): boolean {
    for (const entity of this.entities.all()) {
      if (entity.team === team && entity.category === 'building' && entity.kind === 'tower' && !entity.underConstruction) {
        const halfSpan = this.towerHalfSpan(team);
        const minX = entity.x - halfSpan;
        const maxX = entity.x + entity.width - 1 + halfSpan;
        const minY = entity.y - halfSpan;
        const maxY = entity.y + entity.height - 1 + halfSpan;
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
          return true;
        }
      }
    }
    return false;
  }

  private updateTeam(team: Team): void {
    const fog = this.teams[team];
    const visible = fog.visible;
    this.refreshBuildingSight(team, fog);
    const state = fog.state;
    const before = fog.visibleCells;
    // Cells seen last pass go back to explored first; the ones seen now are set again below.
    for (let i = 0; i < before.length; i += 1) {
      visible[before[i]] = 0;
    }
    // Buildings seldom change; the units are stamped on top, every pass.
    const now: number[] = [];
    for (const index of fog.buildingCells) {
      visible[index] = 1;
      now.push(index);
    }
    for (const entity of this.entities.all()) {
      if (entity.team !== team || entity.category !== 'unit') continue;
      const radius = entity.vision;
      // A disc is one run of cells per row.
      for (let y = Math.max(0, entity.y - radius); y <= Math.min(this.map.height - 1, entity.y + radius); y += 1) {
        const half = Math.floor(Math.sqrt(radius ** 2 - (y - entity.y) ** 2));
        const from = this.index(Math.max(0, entity.x - half), y);
        const to = this.index(Math.min(this.map.width - 1, entity.x + half), y);
        for (let index = from; index <= to; index += 1) {
          if (visible[index] === 0) { visible[index] = 1; now.push(index); }
        }
      }
    }

    // This pass runs after every movement tick, so it only visits the cells whose state can change:
    // the ones seen last pass and the ones seen now. Terrain is read for newly revealed cells,
    // and for every revealed cell when the map itself has changed.
    for (let i = 0; i < before.length; i += 1) {
      const index = before[i];
      if (!visible[index]) state[index] = 1;
    }
    for (let i = 0; i < now.length; i += 1) {
      const index = now[i];
      if (state[index] === 0) {
        fog.revealedCount += 1;
        fog.terrain[index] = this.map.terrainAtIndex(index);
      }
      state[index] = 2;
    }
    fog.visibleCells = now;
    if (fog.terrainRevision !== this.map.navigationRevision) {
      fog.terrainRevision = this.map.navigationRevision;
      for (let index = 0; index < state.length; index += 1) {
        if (state[index] !== 0) fog.terrain[index] = this.map.terrainAtIndex(index);
      }
    }
    // The building memory depends on which cells are live now: an order-independent hash of the live
    // set (plus its size) stands in for "did vision change" without comparing arrays.
    let liveHash = 0;
    for (let i = 0; i < now.length; i += 1) liveHash = (liveHash + Math.imul(now[i] + 1, 2654435761)) >>> 0;
    this.rememberBuildings(fog, now.length, liveHash);
  }

  /** Rebuilds what the team's buildings see, but only when a building or the sight rule changed since the last build. */
  private refreshBuildingSight(team: Team, fog: TeamFog): void {
    const signature = this.staticSignature;
    signature.length = 0;
    signature.push(this.sightRevision);
    for (const entity of this.entities.all()) {
      if (entity.team !== team || entity.category !== 'building') continue;
      signature.push(entity.kind, entity.x, entity.y, entity.width, entity.height, entity.underConstruction ? 1 : 0);
    }
    const previous = fog.staticSignature;
    if (previous && previous.length === signature.length && previous.every((value, i) => value === signature[i])) return;
    fog.staticSignature = signature.slice();
    const visible = fog.buildingVisible;
    visible.fill(0);
    for (const entity of this.entities.all()) {
      if (entity.team !== team || entity.category !== 'building') continue;
      if (entity.kind === 'tower') {
        if (entity.underConstruction) continue;
        const halfSpan = this.towerHalfSpan(team);
        const minX = Math.max(0, entity.x - halfSpan);
        const maxX = Math.min(this.map.width - 1, entity.x + entity.width - 1 + halfSpan);
        const minY = Math.max(0, entity.y - halfSpan);
        const maxY = Math.min(this.map.height - 1, entity.y + entity.height - 1 + halfSpan);
        for (let y = minY; y <= maxY; y += 1) {
          for (let x = minX; x <= maxX; x += 1) visible[this.index(x, y)] = 1;
        }
        continue;
      }
      if (entity.kind === 'lookout' && entity.underConstruction) continue;
      const radius = this.sightRule(team, BALANCE.buildings[entity.kind].vision);
      for (let y = Math.max(0, entity.y - radius); y <= Math.min(this.map.height - 1, entity.y + entity.height - 1 + radius); y += 1) {
        for (let x = Math.max(0, entity.x - radius); x <= Math.min(this.map.width - 1, entity.x + entity.width - 1 + radius); x += 1) {
          const nearestX = Math.max(entity.x, Math.min(x, entity.x + entity.width - 1));
          const nearestY = Math.max(entity.y, Math.min(y, entity.y + entity.height - 1));
          if ((x - nearestX) ** 2 + (y - nearestY) ** 2 <= radius ** 2) visible[this.index(x, y)] = 1;
        }
      }
    }
    const cells: number[] = [];
    for (let index = 0; index < visible.length; index += 1) if (visible[index]) cells.push(index);
    fog.buildingCells = Int32Array.from(cells);
  }

  /**
   * Live cells mirror exactly the buildings standing on them now; explored cells keep the last
   * snapshot seen while they were live, so nothing built, damaged or destroyed in the dark leaks out.
   */
  private rememberBuildings(fog: TeamFog, liveCount: number, liveHash: number): void {
    // Memory depends only on the roster, each building's hp/owner and which cells are live now.
    const signature = this.buildingSignature;
    signature.length = 0;
    signature.push(this.entities.revision, liveCount, liveHash);
    for (const entity of this.entities.all()) {
      if (entity.category === 'building') signature.push(entity.hp, entity.maxHp, entity.team === 'blue' ? 1 : entity.team === 'red' ? 2 : 0);
    }
    const previous = fog.buildingSignature;
    if (previous && previous.length === signature.length && previous.every((value, i) => value === signature[i])) return;
    fog.buildingSignature = signature.slice();
    // A live cell with no building on it forgets whatever was remembered there.
    for (const index of fog.buildings.keys()) {
      if (fog.state[index] !== CELL_VISIBLE) continue;
      const occupant = this.entities.atCell(index % this.map.width, Math.floor(index / this.map.width));
      if (occupant?.category !== 'building') fog.buildings.delete(index);
    }
    const seen: Array<[number, BuildingMemory]> = [];
    for (const entity of this.entities.all()) {
      if (entity.category !== 'building') continue;
      const snapshot = this.snapshotBuilding(entity);
      for (let y = entity.y; y < entity.y + entity.height; y += 1) {
        for (let x = entity.x; x < entity.x + entity.width; x += 1) {
          const index = this.index(x, y);
          if (fog.state[index] === CELL_VISIBLE && this.entities.atCell(x, y) === entity) seen.push([index, snapshot]);
        }
      }
    }
    // Row-major order, so knownBuildings() lists them the same way as before.
    for (const [index, snapshot] of seen.sort((a, b) => a[0] - b[0])) fog.buildings.set(index, snapshot);
  }

  private enemyWithin(scout: UnitEntity, maxDistance: number): boolean {
    return this.entities.nearby(scout.x, scout.y, maxDistance).some((enemy) => {
      if (enemy.team === scout.team) return false;
      const nearestX = enemy.category === 'building'
        ? Math.max(enemy.x, Math.min(scout.x, enemy.x + enemy.width - 1)) : enemy.x;
      const nearestY = enemy.category === 'building'
        ? Math.max(enemy.y, Math.min(scout.y, enemy.y + enemy.height - 1)) : enemy.y;
      return (nearestX - scout.x) ** 2 + (nearestY - scout.y) ** 2 <= maxDistance ** 2;
    });
  }

  private snapshotBuilding(building: BuildingEntity): BuildingMemory {
    return {
      id: building.id, team: building.team, kind: building.kind,
      x: building.x, y: building.y, width: building.width, height: building.height,
      hp: building.hp, maxHp: building.maxHp,
    };
  }

  private index(x: number, y: number): number {
    return y * this.map.width + x;
  }
}
