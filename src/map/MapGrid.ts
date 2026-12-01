import { BALANCE } from '../config/balance';
import type { PerformanceMonitor } from '../core/game/PerformanceMonitor';

export type Terrain = 'plain' | 'water' | 'mountain' | 'forest' | 'mine' | 'stone';
export type Team = 'blue' | 'red';
/** Villages belong to nobody until a side takes them. */
export type Owner = Team | 'neutral';
export type Point = readonly [number, number];

export interface MapDefinition {
  id: string;
  width: number;
  height: number;
  teamStarts: Record<Team, { base: Point; workers: Point[] }>;
  /** Neutral villages; `tier` decides their strength and what they give. */
  villages?: Array<{ id: string; x: number; y: number; tier: 'near' | 'center'; near?: Team }>;
  terrainPatches: Array<{
    terrain: Exclude<Terrain, 'plain'>;
    x: number;
    y: number;
    width: number;
    height: number;
    mirrorX: boolean;
    shape?: 'blob';
    seed?: number;
    roughness?: number;
  }>;
  /** Ground turned plain around a rectangle (a starting base), after the terrain patches. */
  clearings?: Array<{ x: number; y: number; width: number; height: number; radius: number }>;
  /**
   * Sea of one match, one entry per row with runs such as "10-24,90-101". Painted after the
   * clearings, so that no base or village ever carves a hole in it.
   */
  water?: string[];
  /** Which water version the match drew, such as "3C". */
  waterId?: string;
  /** Patches added for one match; they only cover plain ground. */
  startPatches?: MapDefinition['terrainPatches'];
}

export interface MapCell {
  terrain: Terrain;
  blocked: boolean;
  structureTeam: Owner | null;
}

const TERRAINS: Terrain[] = ['plain', 'water', 'mountain', 'forest', 'mine', 'stone'];

/** Logical terrain and static starting footprints. No Phaser or DOM dependency. */
export class MapGrid {
  diagnostics?: PerformanceMonitor;
  readonly width: number;
  readonly height: number;
  private readonly terrain: Uint8Array;
  private readonly structures: Uint8Array;

  private readonly dirtyCells: Point[] = [];
  navigationRevision = 0;
  private componentRevision = -1;
  private components?: Int32Array;
  /** Static connectivity only; dynamic unit collisions are still checked by A*. */
  hasStaticConnection(start: Point, goal: Point): boolean {
    if (!this.isPassable(goal[0], goal[1])) return false;
    // A* permits leaving a blocked start. Preserve that contract for low-level callers.
    if (!this.isPassable(start[0], start[1])) return true;
    if (this.componentRevision !== this.navigationRevision) {
      const labels = this.components ??= new Int32Array(this.width * this.height);
      labels.fill(0);
      const queue = new Int32Array(labels.length);
      let component = 0;
      const { width, height } = this;
      // The map is flooded often during a match, so cells are read straight from the arrays.
      const open = new Uint8Array(labels.length);
      for (let index = 0; index < labels.length; index++) {
        open[index] = this.terrain[index] !== 1 && this.terrain[index] !== 2 && this.structures[index] === 0 ? 1 : 0;
      }
      let tail = 0;
      const visit = (next: number) => {
        if (!open[next] || labels[next]) return;
        labels[next] = component;
        queue[tail++] = next;
      };
      for (let index = 0; index < labels.length; index++) {
        if (labels[index] || !open[index]) continue;
        component++;
        let head = 0;
        tail = 0;
        visit(index);
        while (head < tail) {
          const cell = queue[head++];
          const x = cell % width;
          if (cell >= width) visit(cell - width);
          if (x < width - 1) visit(cell + 1);
          if (cell < width * (height - 1)) visit(cell + width);
          if (x > 0) visit(cell - 1);
        }
      }
      this.componentRevision = this.navigationRevision;
    }
    return this.components![start[1] * this.width + start[0]] === this.components![goal[1] * this.width + goal[0]];
  }

  constructor(readonly definition: MapDefinition) {
    if (definition.width !== BALANCE.map.width || definition.height !== BALANCE.map.height) {
      throw new Error('Map dimensions must match balance configuration');
    }
    this.width = definition.width;
    this.height = definition.height;
    this.terrain = new Uint8Array(this.width * this.height);
    this.structures = new Uint8Array(this.width * this.height);

    for (const patch of definition.terrainPatches) {
      const code = TERRAINS.indexOf(patch.terrain);
      if (code < 1 || !Number.isInteger(patch.width) || !Number.isInteger(patch.height) || patch.width < 1 || patch.height < 1) {
        throw new Error('Invalid terrain patch');
      }
      this.paintPatch(patch, code);
      if (patch.mirrorX) this.paintPatch({ ...patch, x: this.width - patch.x - patch.width }, code);
    }

    for (const clearing of definition.clearings ?? []) this.clearGround(clearing);
    if (definition.water) this.paintWater(definition.water);
    for (const patch of definition.startPatches ?? []) {
      this.paintPatch(patch, TERRAINS.indexOf(patch.terrain), true);
    }

    for (const team of ['blue', 'red'] as const) {
      const [x, y] = definition.teamStarts[team].base;
      const base = BALANCE.buildings.base;
      this.paintStructure(x, y, base.width, base.height, team === 'blue' ? 1 : 2);
    }
  }

  contains(x: number, y: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  cellAt(x: number, y: number): MapCell | null {
    if (!this.contains(x, y)) return null;
    const index = this.index(x, y);
    const terrain = TERRAINS[this.terrain[index]];
    const structure = this.structures[index];
    return {
      terrain,
      blocked: terrain === 'water' || terrain === 'mountain' || structure !== 0,
      structureTeam: structure === 1 ? 'blue' : structure === 2 ? 'red' : structure === 3 ? 'neutral' : null,
    };
  }

  /** Row-major terrain lookup without allocating a cell, for whole-map passes. */
  terrainAtIndex(index: number): Terrain {
    return TERRAINS[this.terrain[index]];
  }

  isPassable(x: number, y: number): boolean {
    if (!this.contains(x, y)) return false;
    const index = this.index(x, y);
    return this.terrain[index] !== 1 && this.terrain[index] !== 2 && this.structures[index] === 0;
  }

  setTerrain(x: number, y: number, terrain: Terrain): boolean {
    if (!this.contains(x, y)) return false;
    const code = TERRAINS.indexOf(terrain);
    if (code < 0) return false;
    const index = this.index(x, y);
    if (this.terrain[index] === code) return false;
    this.terrain[index] = code;
    this.navigationRevision++;
    this.dirtyCells.push([x, y]);
    return true;
  }

  occupyStructure(x: number, y: number, width: number, height: number, team: Owner): boolean {
    if (!this.contains(x, y) || !this.contains(x + width - 1, y + height - 1)) return false;
    const code = team === 'blue' ? 1 : team === 'red' ? 2 : 3;
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) {
        const index = this.index(col, row);
        if (this.terrain[index] !== 0 || this.structures[index] !== 0) return false;
      }
    }
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) {
        const index = this.index(col, row);
        this.structures[index] = code;
        this.dirtyCells.push([col, row]);
      }
    }
    this.navigationRevision++;
    return true;
  }

  clearStructure(x: number, y: number, width: number, height: number): void {
    if (!this.contains(x, y) || !this.contains(x + width - 1, y + height - 1)) return;
    this.navigationRevision++;
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) {
        const index = this.index(col, row);
        this.structures[index] = 0;
        this.dirtyCells.push([col, row]);
      }
    }
  }

  drainDirtyCells(): Point[] {
    return this.dirtyCells.splice(0);
  }

  private index(x: number, y: number): number {
    return y * this.width + x;
  }

  private paintPatch(patch: MapDefinition['terrainPatches'][number], code: number, plainOnly = false): void {
    const { x, y, width, height } = patch;
    const isBlob = patch.shape === 'blob';
    const roughness = patch.roughness ?? 0.2;
    if (!this.contains(x, y) || !this.contains(x + width - 1, y + height - 1)) {
      throw new Error('Terrain patch outside map bounds');
    }
    if ((patch.shape !== undefined && !isBlob) || (isBlob && (!Number.isInteger(patch.seed)
      || !Number.isFinite(roughness) || roughness < 0 || roughness > 0.45))) {
      throw new Error('Invalid terrain patch');
    }
    const centerX = x + (width - 1) / 2;
    const centerY = y + (height - 1) / 2;
    const radiusX = Math.max(1, width / 2);
    const radiusY = Math.max(1, height / 2);
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) {
        if (isBlob) {
          const nx = (col - centerX) / radiusX;
          const ny = (row - centerY) / radiusY;
          const wave = (Math.sin((col + patch.seed!) * 0.73) * 0.58
            + Math.cos((row - patch.seed!) * 0.61) * 0.42);
          const edge = 1 + roughness * wave;
          if (nx * nx + ny * ny > edge * edge) continue;
        }
        if (plainOnly && this.terrain[this.index(col, row)] !== 0) continue;
        this.terrain[this.index(col, row)] = code;
      }
    }
  }

  private paintWater(rows: string[]): void {
    const code = TERRAINS.indexOf('water');
    if (rows.length !== this.height) throw new Error('Invalid water rows');
    rows.forEach((row, y) => {
      for (const run of row ? row.split(',') : []) {
        const [from, to] = run.split('-').map(Number);
        if (!this.contains(from, y) || !this.contains(to, y) || to < from) throw new Error('Invalid water run');
        this.terrain.fill(code, this.index(from, y), this.index(to, y) + 1);
      }
    });
  }

  private clearGround({ x, y, width, height, radius }: NonNullable<MapDefinition['clearings']>[number]): void {
    for (let row = Math.max(0, y - radius); row <= Math.min(this.height - 1, y + height - 1 + radius); row += 1) {
      for (let col = Math.max(0, x - radius); col <= Math.min(this.width - 1, x + width - 1 + radius); col += 1) {
        const dx = Math.max(0, x - col, col - (x + width - 1));
        const dy = Math.max(0, y - row, row - (y + height - 1));
        if (dx * dx + dy * dy <= radius * radius) this.terrain[this.index(col, row)] = 0;
      }
    }
  }

  private paintStructure(x: number, y: number, width: number, height: number, code: number): void {
    if (!this.contains(x, y) || !this.contains(x + width - 1, y + height - 1)) {
      throw new Error('Starting base outside map bounds');
    }
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) {
        const index = this.index(col, row);
        if (this.terrain[index] !== 0 || this.structures[index] !== 0) throw new Error('Starting base overlaps terrain or structure');
        this.structures[index] = code;
      }
    }
  }
}
