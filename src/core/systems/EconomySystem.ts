import { BALANCE } from '../../config/balance';
import { TICKS_PER_SECOND } from '../../config/runtime';
import type { Point, Team } from '../../map/MapGrid';
import type { CommandResult, WorkCommand } from '../commands/MoveCommand';
import { EntityStore, type BuildingEntity, type UnitEntity } from '../entities/EntityStore';
import { FogOfWar } from './FogOfWar';
import { MovementSystem } from './MovementSystem';

export type TeamStock = Record<Team, { coins: number; wood: number; stone: number }>;

export type ResourceKind = 'wood' | 'stone';

interface MineTask {
  kind: 'mine';
  source: Point;
  workCell: Point;
  phase: 'travel' | 'working';
  progressTicks: number;
}

interface GatherTask {
  kind: 'gather';
  resourceKind: ResourceKind;
  source: Point;
  workCell: Point;
  depot: Point | null;
  phase: 'toForest' | 'gathering' | 'toBase';
  progressTicks: number;
}

export type WorkerTask = MineTask | GatherTask;

/** After the first cell, work stays this close to the ordered spot while it can. */
const GATHER_AREA = 8;
const GATHER_SEARCH = 16;

/** Passive income, mine cycles and the forest/stone-to-base hauling loop. */
export class EconomySystem {
  private readonly tasks = new Map<string, WorkerTask>();

  private speedRule: (team: Team) => number = () => 1;

  /** How fast a side's workers mine and gather; walking is not affected. */
  setSpeedRule(rule: (team: Team) => number): void {
    this.speedRule = rule;
  }

  constructor(
    private readonly entities: EntityStore,
    private readonly movement: MovementSystem,
    private readonly fog: FogOfWar,
    private readonly stocks: TeamStock,
  ) {}

  taskFor(unitId: string): Readonly<WorkerTask> | null {
    const task = this.tasks.get(unitId);
    return task ? { ...task, source: [...task.source] as Point, workCell: [...task.workCell] as Point } : null;
  }

  cancel(unitId: string): void {
    this.tasks.delete(unitId);
  }

  issue(command: WorkCommand, currentTick: number): CommandResult {
    const worker = this.entities.get(command.unitId);
    if (!worker || worker.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (worker.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (worker.kind !== 'worker') return { accepted: false, reason: 'not-worker' };
    if (currentTick < worker.cooldownUntilTick) return { accepted: false, reason: 'cooldown' };
    const [x, y] = command.target;
    if (this.fog.stateAt(command.team, x, y) === 'unknown') return { accepted: false, reason: 'invalid-destination' };
    const terrain = this.entities.map.cellAt(x, y)?.terrain;
    if (command.type === 'mine') {
      if (terrain !== 'mine') return { accepted: false, reason: 'wrong-terrain' };
      const assigned = [...this.tasks.entries()].filter(([id, task]) => id !== worker.id && task.kind === 'mine'
        && task.source[0] === x && task.source[1] === y).length;
      if (assigned >= BALANCE.economy.mine.maxWorkersPerMine) return { accepted: false, reason: 'mine-full' };
    } else {
      if (terrain !== 'forest' && terrain !== 'stone') return { accepted: false, reason: 'wrong-terrain' };
    }

    const resourceKind: ResourceKind = terrain === 'stone' ? 'stone' : 'wood';
    const workCell = this.assignWorkCell(worker, command.type, command.target, currentTick, resourceKind);
    if (!workCell) return { accepted: false, reason: 'no-path' };
    this.tasks.set(worker.id, command.type === 'mine'
      ? { kind: 'mine', source: command.target, workCell, phase: 'travel', progressTicks: 0 }
      : { kind: 'gather', resourceKind, source: command.target, workCell, depot: null, phase: 'toForest', progressTicks: 0 });
    return { accepted: true };
  }

  update(currentTick: number): void {
    for (const [unitId, task] of this.tasks) {
      const entity = this.entities.get(unitId);
      if (!entity || entity.category !== 'unit' || entity.hp <= 0) {
        this.tasks.delete(unitId);
        continue;
      }
      if (task.kind === 'mine') this.updateMine(entity, task, currentTick);
      else this.updateGather(entity, task, currentTick);
    }

    if (currentTick % TICKS_PER_SECOND === 0) {
      for (const entity of this.entities.all()) {
        if (entity.category === 'unit' && entity.kind === 'worker'
          && !this.tasks.has(entity.id) && !entity.moveTarget && entity.hp > 0) {
          this.stocks[entity.team].coins += Math.floor(BALANCE.economy.passiveCoinsPerFreeWorkerPerSecond);
        }
      }
    }
  }

  private updateMine(worker: UnitEntity, task: MineTask, tick: number): void {
    if (!this.at(worker, task.workCell)) {
      if (task.phase === 'working') this.tasks.delete(worker.id);
      return;
    }
    if (task.phase === 'travel') {
      if (tick < worker.cooldownUntilTick) return;
      task.phase = 'working';
      worker.cooldownUntilTick = tick + Math.round(worker.cooldownSeconds * TICKS_PER_SECOND);
    }
    task.progressTicks += 1;
    if (task.progressTicks >= Math.round(BALANCE.economy.mine.cycleSeconds * TICKS_PER_SECOND / this.speedRule(worker.team))) {
      this.stocks[worker.team].coins += Math.floor(BALANCE.economy.mine.coinsPerCycle);
      task.progressTicks = 0;
    }
  }

  private updateGather(worker: UnitEntity, task: GatherTask, tick: number): void {
    const expectedTerrain = task.resourceKind === 'stone' ? 'stone' : 'forest';
    const capacity = task.resourceKind === 'stone'
      ? BALANCE.economy.stone.workerCapacity
      : BALANCE.economy.wood.workerCapacity;
    const gatherPerSecond = task.resourceKind === 'stone'
      ? BALANCE.economy.stone.gatherPerSecond
      : BALANCE.economy.wood.gatherPerSecond;

    if (task.phase === 'toForest') {
      if (!this.at(worker, task.workCell)) {
        if (this.entities.map.cellAt(task.workCell[0], task.workCell[1])?.terrain !== expectedTerrain) {
          this.sendToResource(worker, task, tick);
          return;
        }
        if (!worker.moveTarget && tick >= worker.cooldownUntilTick) this.sendToResource(worker, task, tick);
        return;
      }
      if (this.entities.map.cellAt(task.workCell[0], task.workCell[1])?.terrain !== expectedTerrain) {
        this.sendToResource(worker, task, tick);
        return;
      }
      if (tick < worker.cooldownUntilTick) return;
      task.phase = 'gathering';
      task.progressTicks = 0;
      worker.cooldownUntilTick = tick + Math.round(worker.cooldownSeconds * TICKS_PER_SECOND);
    }
    if (task.phase === 'gathering') {
      if (!this.at(worker, task.workCell)) {
        this.tasks.delete(worker.id);
        return;
      }
      if (this.entities.map.cellAt(task.workCell[0], task.workCell[1])?.terrain !== expectedTerrain) {
        const carried = task.resourceKind === 'stone' ? worker.carriedStone : worker.carriedWood;
        if (carried > 0) this.sendToBase(worker, task, tick);
        else this.sendToResource(worker, task, tick);
        return;
      }
      task.progressTicks += 1;
      if (task.progressTicks % TICKS_PER_SECOND === 0) {
        // Fractional rates add up over the seconds: 2.5 a second hands out 2, then 3.
        const rate = gatherPerSecond * this.speedRule(worker.team);
        const seconds = task.progressTicks / TICKS_PER_SECOND;
        const gained = Math.floor(rate * seconds) - Math.floor(rate * (seconds - 1));
        if (task.resourceKind === 'stone') {
          worker.carriedStone = Math.min(capacity, worker.carriedStone + gained);
        } else {
          worker.carriedWood = Math.min(capacity, worker.carriedWood + gained);
        }
      }
      const currentCarried = task.resourceKind === 'stone' ? worker.carriedStone : worker.carriedWood;
      if (currentCarried >= capacity) {
        this.entities.map.setTerrain(task.workCell[0], task.workCell[1], 'plain');
        this.sendToBase(worker, task, tick);
      }
      return;
    }
    if (task.phase === 'toBase' && task.depot && this.at(worker, task.depot) && tick >= worker.cooldownUntilTick) {
      if (task.resourceKind === 'stone') {
        this.stocks[worker.team].stone += Math.floor(worker.carriedStone);
        worker.carriedStone = 0;
      } else {
        this.stocks[worker.team].wood += Math.floor(worker.carriedWood);
        worker.carriedWood = 0;
      }
      task.depot = null;
      task.phase = 'toForest';
      this.sendToResource(worker, task, tick);
    } else if (task.phase === 'toBase' && !worker.moveTarget && tick >= worker.cooldownUntilTick) {
      this.sendToBase(worker, task, tick);
    }
  }

  private assignWorkCell(
    worker: UnitEntity,
    kind: WorkCommand['type'],
    source: Point,
    tick: number,
    resourceKind: ResourceKind = 'wood',
  ): Point | null {
    const [sourceX, sourceY] = source;
    const radius = kind === 'mine' ? 1 : GATHER_SEARCH;
    const expectedTerrain = kind === 'mine' ? null : resourceKind === 'stone' ? 'stone' : 'forest';
    // The ordered cell comes first, then rings around it.
    const candidates: Point[] = [];
    for (let distance = 0; distance <= radius; distance += 1) {
      for (let dy = -distance; dy <= distance; dy += 1) {
        for (let dx = -distance; dx <= distance; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === distance) candidates.push([sourceX + dx, sourceY + dy]);
        }
      }
    }
    return this.claimCell(worker, candidates, expectedTerrain, tick);
  }

  private sendToBase(worker: UnitEntity, task: GatherTask, tick: number): void {
    const base = this.entities.get(`${worker.team}-base`);
    if (!base || base.category !== 'building') return;
    const candidates = this.basePerimeter(base)
      .filter(([x, y]) => this.entities.isFreeForUnit(x, y, worker.id))
      .sort((a, b) => this.distanceSquared(worker, a) - this.distanceSquared(worker, b));
    for (const cell of candidates) {
      if (this.at(worker, cell)) {
        worker.moveTarget = null;
        task.depot = cell;
        task.phase = 'toBase';
        return;
      }
      if (this.movement.issue({ type: 'move', team: worker.team, unitId: worker.id, destination: cell }, tick).accepted) {
        task.depot = cell;
        task.phase = 'toBase';
        return;
      }
    }
  }

  /**
   * Next cell to harvest: the one closest to the base around the ordered spot, so
   * trips stay short and the forest is eaten from its near edge. The spot only
   * moves once its area has nothing left.
   */
  private sendToResource(worker: UnitEntity, task: GatherTask, tick: number): void {
    const terrain = task.resourceKind === 'stone' ? 'stone' : 'forest';
    for (const radius of [GATHER_AREA, GATHER_SEARCH]) {
      const workCell = this.claimCell(worker, this.nearBaseFirst(worker, task.source, radius), terrain, tick);
      if (!workCell) continue;
      task.workCell = workCell;
      if (radius === GATHER_SEARCH) task.source = workCell;
      return;
    }
    this.tasks.delete(worker.id);
  }

  private nearBaseFirst(worker: UnitEntity, [sourceX, sourceY]: Point, radius: number): Point[] {
    const base = this.entities.get(`${worker.team}-base`);
    const fromBase = ([x, y]: Point) => (base && base.category === 'building'
      ? Math.hypot(x - Math.max(base.x, Math.min(x, base.x + base.width - 1)),
        y - Math.max(base.y, Math.min(y, base.y + base.height - 1)))
      : 0);
    const cells: { cell: Point; base: number; spot: number }[] = [];
    for (let y = sourceY - radius; y <= sourceY + radius; y += 1) {
      for (let x = sourceX - radius; x <= sourceX + radius; x += 1) {
        if (!this.entities.map.contains(x, y)) continue;
        cells.push({ cell: [x, y], base: fromBase([x, y]), spot: Math.hypot(x - sourceX, y - sourceY) });
      }
    }
    return cells.sort((a, b) => a.base - b.base || a.spot - b.spot).map(({ cell }) => cell);
  }

  /** Reserves the first candidate that has the resource, is free and can be reached. */
  private claimCell(worker: UnitEntity, candidates: Point[], terrain: string | null, tick: number): Point | null {
    const reserved = new Set([...this.tasks.entries()]
      .filter(([id]) => id !== worker.id)
      .map(([, task]) => `${task.workCell[0]},${task.workCell[1]}`));
    for (const [x, y] of candidates) {
      if (!this.entities.map.contains(x, y) || reserved.has(`${x},${y}`)) continue;
      if (terrain !== null && this.entities.map.cellAt(x, y)?.terrain !== terrain) continue;
      if (!this.entities.isFreeForUnit(x, y, worker.id)) continue;
      if (this.at(worker, [x, y])) {
        worker.moveTarget = null;
        return [x, y];
      }
      if (this.movement.issue({ type: 'move', team: worker.team, unitId: worker.id, destination: [x, y] }, tick).accepted) {
        return [x, y];
      }
    }
    return null;
  }

  private basePerimeter(base: BuildingEntity): Point[] {
    const cells: Point[] = [];
    for (let y = base.y - 1; y <= base.y + base.height; y += 1) {
      for (let x = base.x - 1; x <= base.x + base.width; x += 1) {
        if (x >= base.x && x < base.x + base.width && y >= base.y && y < base.y + base.height) continue;
        if (this.entities.map.contains(x, y)) cells.push([x, y]);
      }
    }
    return cells;
  }

  private distanceSquared(worker: UnitEntity, cell: Point): number {
    return (worker.x - cell[0]) ** 2 + (worker.y - cell[1]) ** 2;
  }

  private at(worker: UnitEntity, cell: Point): boolean {
    return worker.x === cell[0] && worker.y === cell[1];
  }
}
