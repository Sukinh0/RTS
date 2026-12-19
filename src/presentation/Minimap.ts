import { DOM_TELEMETRY } from './domTelemetry';
import type { MapGrid, Point, Terrain } from '../map/MapGrid';
import type { EntityStore } from '../core/entities/EntityStore';
import type { VisualFog, VisualPoint } from './VisualFog';

export interface MinimapEntity {
  id: string;
  team: 'blue' | 'red' | 'neutral';
  category: 'unit' | 'building';
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MinimapCell {
  state: 'unknown' | 'explored' | 'visible';
  terrain: Terrain | null;
}

export interface CameraRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MinimapOptions {
  map: MapGrid;
  entities: EntityStore;
  fog: VisualFog;
  playerTeam?: 'blue' | 'red';
}

/** Precomputed 32-bit little-endian RGBA color table (0xAABBGGRR). */
const FOG_BASE = { r: 112, g: 148, b: 144 };

/** A deterministic low-frequency tint gives unexplored cells a soft fog look; it never depends on terrain. */
function unknownFogColor(x: number, y: number): number {
  const base = FOG_BASE;
  const haze = Math.sin(x * 0.075 + Math.cos(y * 0.047) * 1.4) * 0.52
    + Math.cos(y * 0.068 - x * 0.039) * 0.34
    + Math.sin((x + y) * 0.031) * 0.14;
  const shade = Math.round(haze * 10);
  const r = base.r + shade;
  const g = base.g + shade;
  const b = base.b + shade;
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

const COLORS_VISIBLE: Record<Terrain, number> = {
  plain: 0xff539665, // #659653, same palette as the map
  water: 0xffa4a74a, // #4aa7a4
  mountain: 0xff6f7977, // #77796f
  forest: 0xff47794a, // #4a7947
  mine: 0xff4ea6d5, // #d5a64e
  stone: 0xff948b82, // #828b94
};

const COLORS_EXPLORED: Record<Terrain, number> = {
  plain: 0xff3f663f,
  water: 0xff737f3c,
  mountain: 0xff565e5c,
  forest: 0xff315330,
  mine: 0xff3b7291,
  stone: 0xff69645e,
};

/** Strategic markers: villages and bases read at a glance, and alerts pulse where the player is hit. */
export const MINIMAP_MARKS = {
  pingTtlMs: 2200,
  pingLoopMs: 1100,
  pingMinRadius: 3,
  pingMaxRadius: 13,
  maxPings: 8,
  /** Cells (not pixels) that share one alert, so a big fight is one pulse and not twenty. */
  pingCell: 10,
  villageMinSize: 7,
  baseMinSize: 9,
} as const;

export interface MinimapPing {
  x: number;
  y: number;
  kind: 'building' | 'unit';
  startedAt: number;
  lastAt: number;
}

export interface RememberedVillage {
  x: number;
  y: number;
  width: number;
  height: number;
  team: 'blue' | 'red' | 'neutral';
}

const MARK_FILL = { blue: '#4f9bff', red: '#f0524a', neutral: '#e4dfcf' } as const;
const MARK_INK = '#101626';

/**
 * Minimap model and renderer for RTS V1.1.
 * Provides strategic overview, respects fog of war, stealth and tower vision,
 * and handles click/drag camera navigation.
 */
/** Minimum time between full terrain/fog repaints of the minimap background. */
export const MINIMAP_BACKGROUND_INTERVAL_MS = 120;

export class Minimap {
  private bgPending = false;
  private unknownLut = new Uint32Array(0);
  private lastBgBuildMs = Number.NEGATIVE_INFINITY;
  readonly map: MapGrid;
  readonly entities: EntityStore;
  readonly fog: VisualFog;
  readonly playerTeam: 'blue' | 'red';

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private imgData: ImageData | null = null;
  private pixelBuffer: Uint32Array | null = null;
  private bgCanvas: HTMLCanvasElement | null = null;
  private bgCtx: CanvasRenderingContext2D | null = null;
  private bgDirty = true;
  private readonly pings: MinimapPing[] = [];
  /** Villages the player has seen at least once; only what was already revealed is ever stored. */
  private readonly remembered = new Map<string, RememberedVillage>();
  private onNavigateCallback: ((cellX: number, cellY: number) => void) | null = null;
  private isDragging = false;

  private boundPointerDown: ((e: PointerEvent) => void) | null = null;
  private boundPointerMove: ((e: PointerEvent) => void) | null = null;
  private boundPointerUp: ((e: PointerEvent) => void) | null = null;
  private boundPointerCancel: ((e: PointerEvent) => void) | null = null;

  constructor(options: MinimapOptions) {
    this.map = options.map;
    this.entities = options.entities;
    this.fog = options.fog;
    this.playerTeam = options.playerTeam ?? 'blue';
  }

  /**
   * Returns cell state and terrain for minimap evaluation.
   */
  getCell(x: number, y: number): MinimapCell {
    if (!this.map.contains(x, y)) {
      return { state: 'unknown', terrain: null };
    }
    const cell = this.fog.cellAt(x, y);
    if (!cell) {
      return { state: 'unknown', terrain: null };
    }
    return {
      state: cell.state,
      terrain: cell.state === 'unknown' ? null : cell.terrain,
    };
  }

  /**
   * Filters entities that are observable on the minimap for the player.
   * - Allied units and buildings: always shown.
   * - Visible enemy units/buildings: shown.
   * - Hidden enemy units (in fog or scout stealth): excluded.
   * - Scouts inside tower vision or detected: shown.
   */
  getVisibleEntities(displayPositions?: ReadonlyMap<string, VisualPoint>): MinimapEntity[] {
    const list: MinimapEntity[] = [];

    for (const entity of this.entities.all()) {
      if (entity.team === this.playerTeam) {
        // Allied entity
        const pos = entity.category === 'unit' && displayPositions?.has(entity.id)
          ? displayPositions.get(entity.id)!
          : { x: entity.x, y: entity.y };

        list.push({
          id: entity.id,
          team: entity.team,
          category: entity.category,
          kind: entity.kind,
          x: pos.x,
          y: pos.y,
          width: entity.category === 'building' ? entity.width : 1,
          height: entity.category === 'building' ? entity.height : 1,
        });
      } else {
        // Enemy entity: only include if currently visible according to fog rules
        if (this.fog.isEntityVisible(entity)) {
          const pos = entity.category === 'unit' && displayPositions?.has(entity.id)
            ? displayPositions.get(entity.id)!
            : { x: entity.x, y: entity.y };

          list.push({
            id: entity.id,
            team: entity.team,
            category: entity.category,
            kind: entity.kind,
            x: pos.x,
            y: pos.y,
            width: entity.category === 'building' ? entity.width : 1,
            height: entity.category === 'building' ? entity.height : 1,
          });
        }
      }
    }

    // Last-seen enemy buildings on explored ground stay on the minimap, frozen as remembered.
    for (const ghost of this.fog.ghostBuildings()) {
      list.push({
        id: ghost.id, team: ghost.team, category: 'building', kind: ghost.kind,
        x: ghost.x, y: ghost.y, width: ghost.width, height: ghost.height,
      });
    }

    return list;
  }

  /**
   * Converts pointer coordinates on canvas to discrete map cell coordinates [0..map.width-1, 0..map.height-1].
   */
  coordsToCell(canvasX: number, canvasY: number, width: number, height: number): Point {
    const normX = width > 0 ? canvasX / width : 0;
    const normY = height > 0 ? canvasY / height : 0;
    const cellX = Math.max(0, Math.min(this.map.width - 1, Math.floor(normX * this.map.width)));
    const cellY = Math.max(0, Math.min(this.map.height - 1, Math.floor(normY * this.map.height)));
    return [cellX, cellY];
  }

  /**
   * Converts map cell coordinate to normalized/canvas coordinate.
   */
  cellToCoords(cellX: number, cellY: number, width: number, height: number): Point {
    const x = (cellX / this.map.width) * width;
    const y = (cellY / this.map.height) * height;
    return [x, y];
  }

  /**
   * Calculates the camera viewport rectangle on the minimap.
   */
  cameraToMinimapRect(
    worldView: { x: number; y: number; width: number; height: number },
    cellSize: number,
    minimapWidth = this.map.width,
    minimapHeight = this.map.height,
  ): CameraRect {
    const totalWorldWidth = this.map.width * cellSize;
    const totalWorldHeight = this.map.height * cellSize;

    const x = (worldView.x / totalWorldWidth) * minimapWidth;
    const y = (worldView.y / totalWorldHeight) * minimapHeight;
    const width = (worldView.width / totalWorldWidth) * minimapWidth;
    const height = (worldView.height / totalWorldHeight) * minimapHeight;

    return { x, y, width, height };
  }

  /**
   * Flags that something of the player's was hit at this map position. Presentation only:
   * the caller decides what is worth an alert (and has already checked the fog).
   */
  ping(cellX: number, cellY: number, kind: MinimapPing['kind'], nowMs: number): void {
    const key = (x: number, y: number): string =>
      `${Math.floor(x / MINIMAP_MARKS.pingCell)},${Math.floor(y / MINIMAP_MARKS.pingCell)}`;
    const here = key(cellX, cellY);
    const existing = this.pings.find((ping) => key(ping.x, ping.y) === here
      && nowMs - ping.lastAt < MINIMAP_MARKS.pingTtlMs);
    if (existing) {
      existing.lastAt = nowMs;
      if (kind === 'building') existing.kind = 'building';
      return;
    }
    this.pruneExpired(nowMs);
    if (this.pings.length >= MINIMAP_MARKS.maxPings) this.pings.shift();
    this.pings.push({ x: cellX, y: cellY, kind, startedAt: nowMs, lastAt: nowMs });
  }

  /** Alerts still on screen, each with how far its pulse has grown (0..1, looping). */
  activePings(nowMs: number): Array<MinimapPing & { phase: number; fade: number }> {
    this.pruneExpired(nowMs);
    return this.pings.map((ping) => ({
      ...ping,
      phase: ((nowMs - ping.startedAt) % MINIMAP_MARKS.pingLoopMs) / MINIMAP_MARKS.pingLoopMs,
      fade: Math.min(1, Math.max(0, 1 - (nowMs - ping.lastAt) / MINIMAP_MARKS.pingTtlMs + 0.15)),
    }));
  }

  private pruneExpired(nowMs: number): void {
    for (let index = this.pings.length - 1; index >= 0; index -= 1) {
      if (nowMs - this.pings[index].lastAt >= MINIMAP_MARKS.pingTtlMs) this.pings.splice(index, 1);
    }
  }

  /** Last known villages that are not in view right now, for the dimmed markers. */
  rememberedVillages(visibleIds: ReadonlySet<string>): Array<RememberedVillage & { id: string }> {
    const list: Array<RememberedVillage & { id: string }> = [];
    for (const [id, village] of this.remembered) if (!visibleIds.has(id)) list.push({ id, ...village });
    return list;
  }

  /**
   * Attaches interactive controls to the minimap canvas element.
   */
  attach(canvas: HTMLCanvasElement, onNavigate: (cellX: number, cellY: number) => void): void {
    this.detach();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: false });
    this.onNavigateCallback = onNavigate;

    const mapW = this.map.width;
    const mapH = this.map.height;

    if (this.ctx) {
      this.imgData = this.ctx.createImageData(mapW, mapH);
      this.pixelBuffer = new Uint32Array(this.imgData.data.buffer);
      // The unexplored haze depends only on (x, y): compute it once.
      this.unknownLut = new Uint32Array(mapW * mapH);
      for (let y = 0; y < mapH; y += 1) for (let x = 0; x < mapW; x += 1) this.unknownLut[y * mapW + x] = unknownFogColor(x, y);
      if (typeof document !== 'undefined') {
        this.bgCanvas = document.createElement('canvas');
        this.bgCanvas.width = mapW;
        this.bgCanvas.height = mapH;
        this.bgCtx = this.bgCanvas.getContext('2d');
      }
      this.bgDirty = true;
    }

    const handlePointerAction = (e: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const [cellX, cellY] = this.coordsToCell(clickX, clickY, rect.width, rect.height);
      this.onNavigateCallback?.(cellX, cellY);
    };

    this.boundPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return; // Left mouse click only
      this.isDragging = true;
      canvas.setPointerCapture?.(e.pointerId);
      handlePointerAction(e);
      e.preventDefault();
    };

    this.boundPointerMove = (e: PointerEvent) => {
      if (!this.isDragging) return;
      handlePointerAction(e);
      e.preventDefault();
    };

    this.boundPointerUp = (e: PointerEvent) => {
      if (this.isDragging) {
        this.isDragging = false;
        canvas.releasePointerCapture?.(e.pointerId);
        e.preventDefault();
      }
    };

    this.boundPointerCancel = () => {
      this.isDragging = false;
    };

    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointermove', this.boundPointerMove);
    canvas.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('pointercancel', this.boundPointerCancel);
  }

  /**
   * Removes event listeners from the attached canvas.
   */
  detach(): void {
    if (this.canvas) {
      if (this.boundPointerDown) this.canvas.removeEventListener('pointerdown', this.boundPointerDown);
      if (this.boundPointerMove) this.canvas.removeEventListener('pointermove', this.boundPointerMove);
      if (this.boundPointerUp) this.canvas.removeEventListener('pointerup', this.boundPointerUp);
      if (this.boundPointerCancel) this.canvas.removeEventListener('pointercancel', this.boundPointerCancel);
    }
    this.canvas = null;
    this.ctx = null;
    this.imgData = null;
    this.pixelBuffer = null;
    this.bgCanvas = null;
    this.bgCtx = null;
    this.bgDirty = true;
    this.onNavigateCallback = null;
    this.isDragging = false;
  }

  /** A village is a roofed house, a base a fortress with a white frame; owner decides the colour. */
  private drawMarker(
    place: { x: number; y: number; width: number; height: number; team: 'blue' | 'red' | 'neutral' },
    kind: 'village' | 'base',
    alpha: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const min = kind === 'base' ? MINIMAP_MARKS.baseMinSize : MINIMAP_MARKS.villageMinSize;
    const size = Math.max(min, Math.round(Math.max(place.width, place.height) + 2)) | 1;
    const cx = Math.round(place.x + place.width / 2);
    const cy = Math.round(place.y + place.height / 2);
    const left = cx - (size >> 1);
    const top = cy - (size >> 1);
    const fill = MARK_FILL[place.team];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = MARK_INK;
    ctx.fillRect(left - 1, top - 1, size + 2, size + 2);
    ctx.fillStyle = fill;
    ctx.fillRect(left, top, size, size);
    if (kind === 'base') {
      ctx.fillStyle = '#fff6dc';
      ctx.fillRect(left, top, size, 1);
      ctx.fillRect(left, top + size - 1, size, 1);
      ctx.fillRect(left, top, 1, size);
      ctx.fillRect(left + size - 1, top, 1, size);
      ctx.fillStyle = MARK_INK;
      ctx.fillRect(cx - 1, cy - 1, 3, 3);
    } else {
      // Roof: a darker band on the top, so a village reads as a house and not as a plain square.
      ctx.fillStyle = MARK_INK;
      ctx.globalAlpha = alpha * 0.45;
      ctx.fillRect(left, top, size, Math.max(2, size >> 1));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#fff6dc';
      ctx.fillRect(cx, top + size - 3, 1, 2);
    }
    ctx.restore();
  }

  private drawPings(nowMs: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const ping of this.activePings(nowMs)) {
      const radius = MINIMAP_MARKS.pingMinRadius + ping.phase * (MINIMAP_MARKS.pingMaxRadius - MINIMAP_MARKS.pingMinRadius);
      ctx.save();
      ctx.globalAlpha = Math.min(1, ping.fade * (1.15 - ping.phase * 0.4));
      ctx.strokeStyle = MARK_INK;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(ping.x, ping.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = ping.kind === 'building' ? '#ff3b30' : '#ffc233';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Renders the minimap frame.
   */
  render(
    worldView: { x: number; y: number; width: number; height: number },
    cellSize: number,
    displayPositions?: ReadonlyMap<string, VisualPoint>,
    visionChanged = true,
    nowMs = typeof performance !== 'undefined' ? performance.now() : 0,
  ): void {
    if (!this.ctx || !this.imgData || !this.pixelBuffer || !this.canvas) return;

    const width = this.map.width;
    const height = this.map.height;
    const pixels = this.pixelBuffer;

    // 1. Write terrain and fog into 32-bit pixel buffer only when dirty or vision changed
    // Vision changes while marching are frequent; repainting 40k cells each time is
    // costly on phones, so they are coalesced (at most one repaint per interval).
    if (visionChanged) this.bgPending = true;
    const bgDue = this.bgPending && nowMs - this.lastBgBuildMs >= MINIMAP_BACKGROUND_INTERVAL_MS;
    if (bgDue || this.bgDirty || !this.bgCanvas) {
      this.bgPending = false;
      this.lastBgBuildMs = nowMs;
      let ptr = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const st = this.fog.rawState(x, y);
          if (st === 0) {
            pixels[ptr] = this.unknownLut[ptr];
          } else if (st === 2) {
            const terr = this.fog.rawTerrain(x, y);
            pixels[ptr] = terr ? COLORS_VISIBLE[terr] : COLORS_VISIBLE.plain;
          } else {
            const terr = this.fog.rawTerrain(x, y);
            pixels[ptr] = terr ? COLORS_EXPLORED[terr] : COLORS_EXPLORED.plain;
          }
          ptr += 1;
        }
      }

      if (this.bgCtx) {
        this.bgCtx.putImageData(this.imgData, 0, 0);
      } else {
        this.ctx.putImageData(this.imgData, 0, 0);
      }
      this.bgDirty = false;
    }

    if (this.bgCanvas) {
      this.ctx.drawImage(this.bgCanvas, 0, 0);
    }

    // 2. Render entities: small things first, so villages and bases always end up on top
    const visibleEntities = this.getVisibleEntities(displayPositions);
    let allyCount = 0;
    let enemyCount = 0;
    const visibleVillages = new Set<string>();

    for (const entity of visibleEntities) {
      if (entity.team === 'blue') allyCount += 1;
      else enemyCount += 1;
      if (entity.kind === 'village') {
        visibleVillages.add(entity.id);
        this.remembered.set(entity.id, { x: entity.x, y: entity.y, width: entity.width, height: entity.height, team: entity.team });
      }
      if (entity.category === 'building') {
        if (entity.kind === 'village' || entity.kind === 'base') continue;
        this.ctx.fillStyle = entity.team === 'blue' ? '#3b82f6' : entity.team === 'neutral' ? '#d4d4d8' : '#ef4444';
        this.ctx.fillRect(entity.x, entity.y, entity.width, entity.height);
      } else {
        // Unit dot
        this.ctx.fillStyle = entity.team === 'blue' ? '#93c5fd' : '#fca5a5';
        // Render 2x2 dot centered on position
        this.ctx.fillRect(Math.floor(entity.x), Math.floor(entity.y), 2, 2);
      }
    }
    for (const village of this.rememberedVillages(visibleVillages)) {
      this.drawMarker(village, 'village', 0.55);
    }
    for (const entity of visibleEntities) {
      if (entity.kind === 'village') this.drawMarker(entity, 'village', 1);
      else if (entity.kind === 'base') this.drawMarker(entity, 'base', 1);
    }
    this.drawPings(nowMs);

    // 3. Render camera viewport rectangle
    const camRect = this.cameraToMinimapRect(worldView, cellSize, width, height);
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    this.ctx.lineWidth = 1;
    this.ctx.strokeRect(
      Math.max(0, camRect.x),
      Math.max(0, camRect.y),
      Math.min(width - camRect.x, camRect.width),
      Math.min(height - camRect.y, camRect.height),
    );

    // 4. Update data attributes for debugging and automated E2E tests
    if (!DOM_TELEMETRY) return;
    const centerCellX = Math.round((worldView.x + worldView.width / 2) / cellSize);
    const centerCellY = Math.round((worldView.y + worldView.height / 2) / cellSize);
    this.canvas.setAttribute('data-camera-center', `${centerCellX},${centerCellY}`);
    this.canvas.setAttribute('data-camera-origin', `${(worldView.x / cellSize).toFixed(1)},${(worldView.y / cellSize).toFixed(1)}`);
    this.canvas.setAttribute('data-visible-allies', String(allyCount));
    this.canvas.setAttribute('data-visible-enemies', String(enemyCount));
  }
}
