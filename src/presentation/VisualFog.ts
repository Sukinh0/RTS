import { BALANCE } from '../config/balance';
import { RACE_CONFIG } from '../core/races/races';
import { FOREST_COVER } from '../core/systems/ForestCoverSystem';
import type { MapGrid, Point, Team, Terrain } from '../map/MapGrid';
import type { BuildingEntity, EntityStore, GameEntity } from '../core/entities/EntityStore';
import type { BuildingMemory, FogState } from '../core/systems/FogOfWar';

export interface VisualPoint { x: number; y: number }
export interface VisualCell {
  state: FogState;
  terrain: Terrain | null;
  building: BuildingMemory | null;
}

interface BlockedRegion {
  cells: number[];
  /** Cells outside the region, next to it, that are not water or mountain. */
  border: number[];
}

/** Connected water and mountain (diagonals included) and the open cells that touch them. */
export function findBlockedRegions(map: MapGrid): BlockedRegion[] {
  const { width, height } = map;
  const blocked = (index: number): boolean => {
    const terrain = map.terrainAtIndex(index);
    return terrain === 'water' || terrain === 'mountain';
  };
  const seen = new Uint8Array(width * height);
  const regions: BlockedRegion[] = [];
  for (let start = 0; start < width * height; start += 1) {
    if (seen[start] || !blocked(start)) continue;
    const cells: number[] = [];
    const border = new Set<number>();
    seen[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head += 1) {
      const index = queue[head];
      cells.push(index);
      const x = index % width;
      const y = Math.floor(index / width);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (blocked(next)) {
            if (!seen[next]) { seen[next] = 1; queue.push(next); }
          } else border.add(next);
        }
      }
    }
    regions.push({ cells, border: [...border] });
  }
  return regions;
}

/** Presentation-time vision and terrain memory, following interpolated unit positions. */
export class VisualFog {
  private readonly states: Uint8Array;
  private readonly terrain: Array<Terrain | null>;
  private readonly buildings = new Map<number, BuildingMemory>();
  private readonly dirtyTerrain: Point[] = [];
  /** Building footprints by cell. They only change with the roster, so the map is rebuilt on a new revision. */
  private footprintCache = new Map<number, BuildingEntity>();
  private footprintRevision = -1;
  /** Bumps whenever a cell goes from unknown to seen (or the memory is wiped): the only moment the fog mask changes. */
  unknownRevision = 0;
  /** Bumps whenever any cell changes state (unknown / explored / visible) or the memory is wiped: the fog mask repaints only then. */
  stateRevision = 0;
  private readonly visible: Uint8Array;
  private positions: ReadonlyMap<string, VisualPoint> = new Map();
  // Numeric vision signature, compared in place: no per-frame string building.
  private sigPrev: number[] = [];
  private sigNext: number[] = [];
  private lastEntities: readonly GameEntity[] | null = null;
  private visibleCache: GameEntity[] | null = null;
  private visibleCacheSource: readonly GameEntity[] | null = null;
  /** Lakes and mountains the units cannot enter, with the ground cells around them. */
  private blockedRegions: BlockedRegion[] = [];
  private regionsRevision = -1;

  constructor(private readonly map: MapGrid, private readonly entities: EntityStore, readonly team: Team) {
    this.states = new Uint8Array(map.width * map.height);
    this.visible = new Uint8Array(map.width * map.height);
    this.terrain = Array<Terrain | null>(map.width * map.height).fill(null);
  }

  /** Back to a map nobody has seen: the next update paints it again from scratch. */
  forget(): void {
    this.states.fill(0);
    this.visible.fill(0);
    this.terrain.fill(null);
    this.buildings.clear();
    this.dirtyTerrain.length = 0;
    this.visibleCache = null;
    this.lastEntities = null;
    this.footprintRevision = -1;
    this.unknownRevision += 1;
    this.stateRevision += 1;
  }

  update(positions: ReadonlyMap<string, VisualPoint>, force = false): boolean {
    this.positions = positions;
    this.visibleCache = null;

    const all = this.entities.all();
    const sig = this.sigNext;
    sig.length = 0;
    sig.push(this.revealAll ? 1 : 0);
    for (const entity of all) {
      if (entity.category === 'unit') {
        if (entity.team === this.team) {
          const pos = this.positions.get(entity.id) ?? entity;
          sig.push(Math.round(pos.x), Math.round(pos.y), entity.vision);
        }
      } else {
        sig.push(entity.hp, entity.underConstruction ? 0 : 1);
      }
    }
    let same = !force && all === this.lastEntities && sig.length === this.sigPrev.length;
    if (same) for (let i = 0; i < sig.length; i++) if (sig[i] !== this.sigPrev[i]) { same = false; break; }
    if (same) return false;
    this.sigNext = this.sigPrev;
    this.sigPrev = sig;
    this.lastEntities = all;

    this.visible.fill(0);
    if (this.footprintRevision !== this.entities.revision) {
      this.footprintCache = new Map<number, BuildingEntity>();
      for (const entity of this.entities.all()) {
        if (entity.category !== 'building') continue;
        for (let y = entity.y; y < entity.y + entity.height; y += 1) {
          for (let x = entity.x; x < entity.x + entity.width; x += 1) this.footprintCache.set(this.index(x, y), entity);
        }
      }
      this.footprintRevision = this.entities.revision;
    }
    const buildingsByCell = this.footprintCache;
    for (const entity of this.entities.all()) {
      if (entity.team !== this.team) continue;
      if (entity.category === 'unit') {
        const position = this.position(entity);
        this.revealCircle(position.x, position.y, entity.vision);
      } else {
        this.revealBuilding(entity);
      }
    }

    let changed = false;
    for (let y = 0; y < this.map.height; y += 1) {
      for (let x = 0; x < this.map.width; x += 1) {
        const index = this.index(x, y);
        const next = this.visible[index] ? 2 : this.states[index] ? 1 : 0;
        if (this.states[index] !== next) {
          if (this.states[index] === 0) this.unknownRevision += 1;
          this.stateRevision += 1;
          this.states[index] = next;
          changed = true;
        }
        if (!next) continue;
        const terrain = this.map.terrainAtIndex(index);
        if (this.terrain[index] !== terrain) {
          this.terrain[index] = terrain;
          this.dirtyTerrain.push([x, y]);
        }
        // Only live cells refresh the building memory: explored cells keep the last building seen,
        // so nothing raised, hurt or destroyed out of sight shows up until the cell is in view again.
        if (next !== 2) continue;
        const building = buildingsByCell.get(index);
        if (building) this.buildings.set(index, this.snapshotBuilding(building));
        else this.buildings.delete(index);
      }
    }
    if (this.sealEnclosedTerrain()) changed = true;
    return changed;
  }

  /**
   * No unit ever stands on water or mountain, so fog there hides nothing and can never be walked away.
   * Once all the ground around such a region has been seen, its inside is shown as explored.
   * Presentation only: the simulation's own fog, and so the computer, is untouched.
   */
  private sealEnclosedTerrain(): boolean {
    if (this.regionsRevision !== this.map.navigationRevision) {
      this.blockedRegions = findBlockedRegions(this.map);
      this.regionsRevision = this.map.navigationRevision;
    }
    let changed = false;
    for (const region of this.blockedRegions) {
      if (region.border.length === 0 || !region.border.every((index) => this.states[index] !== 0)) continue;
      for (const index of region.cells) {
        if (this.states[index] !== 0) continue;
        this.states[index] = 1;
        this.unknownRevision += 1;
        this.stateRevision += 1;
        this.terrain[index] = this.map.terrainAtIndex(index);
        this.dirtyTerrain.push([index % this.map.width, Math.floor(index / this.map.width)]);
        changed = true;
      }
    }
    return changed;
  }

  revealAll = false;

  /** Cells currently in sight and cells seen before, straight from the state array. */
  countStates(): { visible: number; explored: number } {
    if (this.revealAll) return { visible: this.states.length, explored: 0 };
    let visible = 0, explored = 0;
    const states = this.states;
    for (let i = 0; i < states.length; i += 1) {
      const state = states[i];
      if (state === 2) visible += 1;
      else if (state === 1) explored += 1;
    }
    return { visible, explored };
  }

  drainDirtyTerrain(): Point[] {
    return this.dirtyTerrain.splice(0);
  }

  rawState(x: number, y: number): number {
    if (!this.map.contains(x, y)) return 0;
    if (this.revealAll) return 2;
    return this.states[this.index(x, y)];
  }

  rawTerrain(x: number, y: number): Terrain | null {
    if (!this.map.contains(x, y)) return null;
    if (this.revealAll) return this.map.cellAt(x, y)?.terrain ?? null;
    return this.terrain[this.index(x, y)];
  }

  stateAt(x: number, y: number): FogState | null {
    if (!this.map.contains(x, y)) return null;
    if (this.revealAll) return 'visible';
    return (['unknown', 'explored', 'visible'] as const)[this.states[this.index(x, y)]];
  }

  /** A cell that is no longer unknown: its terrain and remembered buildings are drawn. */
  isRevealed(x: number, y: number): boolean {
    const state = this.stateAt(x, y);
    return state !== null && state !== 'unknown';
  }

  /** A cell in current vision: only here are enemy troops and live building state shown. */
  isLive(x: number, y: number): boolean {
    return this.stateAt(x, y) === 'visible';
  }

  cellAt(x: number, y: number): VisualCell | null {
    if (!this.map.contains(x, y)) return null;
    const index = this.index(x, y);
    return {
      state: this.stateAt(x, y)!,
      terrain: this.terrain[index],
      building: this.buildings.get(index) ? { ...this.buildings.get(index)! } : null,
    };
  }

  knownBuildings(): BuildingMemory[] {
    const unique = new Map<string, BuildingMemory>();
    for (const building of this.buildings.values()) unique.set(building.id, building);
    return [...unique.values()].map((building) => ({ ...building }));
  }

  /**
   * Buildings remembered on explored ground that are not in live sight: drawn from the last snapshot,
   * so what changed since (damage, work, destruction) stays hidden until the cell is in view again.
   */
  ghostBuildings(): BuildingEntity[] {
    if (this.revealAll) return [];
    const live = new Set(this.visibleEntities().map((entity) => entity.id));
    const ghosts: BuildingEntity[] = [];
    const seen = new Set<string>();
    for (const memory of this.buildings.values()) {
      if (live.has(memory.id) || seen.has(memory.id) || memory.team === this.team) continue;
      seen.add(memory.id);
      ghosts.push({
        ...memory, category: 'building', underConstruction: false, buildProgressTicks: 0, buildTotalTicks: 0, rallyPoint: null,
      });
    }
    return ghosts;
  }

  visibleEntities(): GameEntity[] {
    // Memoized per frame: update() invalidates it, and a changed roster does too.
    const all = this.entities.all();
    if (this.visibleCache && this.visibleCacheSource === all) return this.visibleCache;
    this.visibleCacheSource = all;
    return this.visibleCache = all.filter((entity) => this.isEntityVisible(entity));
  }

  isEntityVisible(entity: GameEntity): boolean {
    if (this.revealAll || entity.team === this.team) return true;
    if (entity.category === 'unit') {
      const position = this.position(entity);
      if (!this.isLive(Math.round(position.x), Math.round(position.y))) return false;
      if (entity.hidden) return this.enemyWithin(position, entity.team, RACE_CONFIG.units.ambusher.revealDistance);
      if (entity.inCover && !this.enemyWithin(position, entity.team, FOREST_COVER.revealDistance)) return false;
      if (entity.kind === 'scout') {
        return this.isWithinTowerVision(position.x, position.y)
          || this.enemyWithin(position, entity.team, BALANCE.units.scout.stealthDetectionDistance);
      }
      return true;
    }
    for (let y = entity.y; y < entity.y + entity.height; y += 1) {
      for (let x = entity.x; x < entity.x + entity.width; x += 1) {
        if (this.isLive(x, y)) return true;
      }
    }
    return false;
  }

  isWithinTowerVision(x: number, y: number): boolean {
    for (const entity of this.entities.all()) {
      if (entity.team === this.team && entity.category === 'building' && entity.kind === 'tower' && !entity.underConstruction) {
        const halfSpan = this.sightRule(entity, 9);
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

  private position(entity: GameEntity): VisualPoint {
    const pos = entity.category === 'unit' ? this.positions.get(entity.id) ?? entity : entity;
    return { x: Math.round(pos.x), y: Math.round(pos.y) };
  }

  private revealCircle(cx: number, cy: number, radius: number): void {
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(this.map.height - 1, Math.ceil(cy + radius)); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(this.map.width - 1, Math.ceil(cx + radius)); x += 1) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) this.visible[this.index(x, y)] = 1;
      }
    }
  }

  private sightRule: (building: BuildingEntity, radius: number) => number = (_building, radius) => radius;

  /** Same rule the simulation uses, so the drawn fog matches what the side really sees. */
  setSightRule(rule: VisualFog['sightRule']): void {
    this.sightRule = rule;
  }

  private revealBuilding(building: BuildingEntity): void {
    if (building.kind === 'tower') {
      if (!building.underConstruction) {
        const halfSpan = this.sightRule(building, 9);
        const minX = Math.max(0, building.x - halfSpan);
        const maxX = Math.min(this.map.width - 1, building.x + building.width - 1 + halfSpan);
        const minY = Math.max(0, building.y - halfSpan);
        const maxY = Math.min(this.map.height - 1, building.y + building.height - 1 + halfSpan);
        for (let y = minY; y <= maxY; y += 1) {
          for (let x = minX; x <= maxX; x += 1) {
            this.visible[this.index(x, y)] = 1;
          }
        }
      }
      return;
    }
    const radius = this.sightRule(building, BALANCE.buildings[building.kind].vision);
    for (let y = Math.max(0, building.y - radius); y <= Math.min(this.map.height - 1, building.y + building.height - 1 + radius); y += 1) {
      for (let x = Math.max(0, building.x - radius); x <= Math.min(this.map.width - 1, building.x + building.width - 1 + radius); x += 1) {
        const nearX = Math.max(building.x, Math.min(x, building.x + building.width - 1));
        const nearY = Math.max(building.y, Math.min(y, building.y + building.height - 1));
        if ((x - nearX) ** 2 + (y - nearY) ** 2 <= radius ** 2) this.visible[this.index(x, y)] = 1;
      }
    }
  }

  private enemyWithin(position: VisualPoint, scoutTeam: Team, radius: number): boolean {
    return this.entities.all().some((enemy) => {
      if (enemy.team === scoutTeam) return false;
      if (enemy.category === 'unit') {
        const other = this.position(enemy);
        return Math.hypot(other.x - position.x, other.y - position.y) <= radius;
      }
      const nearX = Math.max(enemy.x, Math.min(position.x, enemy.x + enemy.width - 1));
      const nearY = Math.max(enemy.y, Math.min(position.y, enemy.y + enemy.height - 1));
      return Math.hypot(nearX - position.x, nearY - position.y) <= radius;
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
