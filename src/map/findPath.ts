import { MapGrid, type Point } from './MapGrid';

/** Binary min-heap over parallel typed arrays: no per-node allocation, same ordering
 * as before (lower f, then higher g, then lower insertion order). */
class MinHeap {
  private capacity = 1024;
  private idx = new Int32Array(this.capacity);
  private gs = new Float64Array(this.capacity);
  private fs = new Float64Array(this.capacity);
  private ords = new Int32Array(this.capacity);
  private count = 0;
  /** Fields of the node returned by the last pop(). */
  popIndex = 0;
  popG = 0;

  get size(): number { return this.count; }
  clear(): void { this.count = 0; }

  private grow(): void {
    this.capacity *= 2;
    const i = new Int32Array(this.capacity); i.set(this.idx); this.idx = i;
    const g = new Float64Array(this.capacity); g.set(this.gs); this.gs = g;
    const f = new Float64Array(this.capacity); f.set(this.fs); this.fs = f;
    const o = new Int32Array(this.capacity); o.set(this.ords); this.ords = o;
  }

  private before(fa: number, ga: number, oa: number, fb: number, gb: number, ob: number): boolean {
    return fa < fb || (fa === fb && (ga > gb || (ga === gb && oa < ob)));
  }

  push(index: number, g: number, f: number, order: number): void {
    if (this.count === this.capacity) this.grow();
    const { idx, gs, fs, ords } = this;
    let child = this.count++;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!this.before(f, g, order, fs[parent], gs[parent], ords[parent])) break;
      idx[child] = idx[parent]; gs[child] = gs[parent]; fs[child] = fs[parent]; ords[child] = ords[parent];
      child = parent;
    }
    idx[child] = index; gs[child] = g; fs[child] = f; ords[child] = order;
  }

  /** Removes the best node into popIndex/popG. Caller must check size first. */
  pop(): void {
    const { idx, gs, fs, ords } = this;
    this.popIndex = idx[0];
    this.popG = gs[0];
    const n = --this.count;
    if (n === 0) return;
    const li = idx[n], lg = gs[n], lf = fs[n], lo = ords[n];
    let parent = 0;
    while (true) {
      const left = parent * 2 + 1;
      if (left >= n) break;
      const right = left + 1;
      let best = left;
      if (right < n && this.before(fs[right], gs[right], ords[right], fs[left], gs[left], ords[left])) best = right;
      if (!this.before(fs[best], gs[best], ords[best], lf, lg, lo)) break;
      idx[parent] = idx[best]; gs[parent] = gs[best]; fs[parent] = fs[best]; ords[parent] = ords[best];
      parent = best;
    }
    idx[parent] = li; gs[parent] = lg; fs[parent] = lf; ords[parent] = lo;
  }
}

const DIR_X = new Int8Array([0, 1, 0, -1, 1, 1, -1, -1]);
const DIR_Y = new Int8Array([-1, 0, 1, 0, -1, 1, 1, -1]);

function heuristic(x: number, y: number, goalX: number, goalY: number): number {
  const dx = Math.abs(goalX - x);
  const dy = Math.abs(goalY - y);
  return 14 * Math.min(dx, dy) + 10 * (Math.max(dx, dy) - Math.min(dx, dy));
}

class SearchWorkspace {
  readonly scores: Float64Array;
  readonly previous: Int32Array;
  readonly seen: Uint32Array;
  readonly closed: Uint32Array;
  readonly heap = new MinHeap();
  generation = 0;
  busy = false;
  constructor(size: number) {
    this.scores = new Float64Array(size);
    this.previous = new Int32Array(size);
    this.seen = new Uint32Array(size);
    this.closed = new Uint32Array(size);
  }
  reset(): void {
    this.heap.clear();
    if (++this.generation === 0xffffffff) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.generation = 1;
    }
  }
}
// Scratch memory, not a route cache: every search still reads current obstacles.
const workspaces = new WeakMap<MapGrid, SearchWorkspace>();

const terrainGuides = new WeakMap<MapGrid, { revision: number; fields: Map<number, Float64Array> }>();

/** Shared static distance landmarks for nearby destinations. This only strengthens
 * the admissible heuristic of the same A*; unit collisions remain in canEnter.
 * Up to eight fields per map, invalidated by every navigation change.
 */
export function terrainHeuristic(map: MapGrid, goal: Point): (x: number, y: number) => number {
  let cache = terrainGuides.get(map);
  if (!cache || cache.revision !== map.navigationRevision) {
    cache = { revision: map.navigationRevision, fields: new Map() };
    terrainGuides.set(map, cache);
  }
  const key = Math.floor(goal[1] / 32) * Math.ceil(map.width / 32) + Math.floor(goal[0] / 32);
  let distances = cache.fields.get(key);
  if (!distances) {
    const started = map.diagnostics?.enabled ? performance.now() : 0;
    distances = new Float64Array(map.width * map.height).fill(Infinity);
    const heap = new MinHeap();
    const root = goal[1] * map.width + goal[0];
    distances[root] = 0;
    let order = 0;
    heap.push(root, 0, 0, order++);
    while (heap.size) {
      heap.pop();
      const nodeIndex = heap.popIndex, nodeG = heap.popG;
      if (nodeG !== distances[nodeIndex]) continue;
      const x = nodeIndex % map.width, y = Math.floor(nodeIndex / map.width);
      for (let d = 0; d < 8; d++) {
        const dx = DIR_X[d], dy = DIR_Y[d];
        const nx = x + dx, ny = y + dy;
        if (!map.isPassable(nx, ny)) continue;
        if (dx && dy && (!map.isPassable(x + dx, y) || !map.isPassable(x, y + dy))) continue;
        const index = ny * map.width + nx;
        const cost = nodeG + (dx && dy ? 14 : 10);
        if (cost >= distances[index]) continue;
        distances[index] = cost;
        heap.push(index, cost, cost, order++);
      }
    }
    if (cache.fields.size === 8) cache.fields.delete(cache.fields.keys().next().value!);
    cache.fields.set(key, distances);
    if (map.diagnostics?.enabled) map.diagnostics.record('terrainGuides', performance.now() - started);
  } else {
    cache.fields.delete(key);
    cache.fields.set(key, distances);
  }
  const goalDistance = distances[goal[1] * map.width + goal[0]];
  return (x, y) => {
    const distance = distances[y * map.width + x];
    const basic = heuristic(x, y, goal[0], goal[1]);
    return Number.isFinite(distance) && Number.isFinite(goalDistance) ? Math.max(basic, Math.abs(distance - goalDistance)) : basic;
  };
}

/** Deterministic A* with eight directions and no crossing blocked corners. */
export function findPath(
  map: MapGrid,
  start: Point,
  goal: Point,
  canEnter: (x: number, y: number) => boolean = (x, y) => map.isPassable(x, y),
  estimate?: (x: number, y: number) => number,
): Point[] | null {
  const monitor = map.diagnostics?.enabled ? map.diagnostics : undefined;
  const started = monitor ? performance.now() : 0;
  let workspace = workspaces.get(map);
  if (!workspace) {
    workspace = new SearchWorkspace(map.width * map.height);
    workspaces.set(map, workspace);
  }
  // A caller-supplied canEnter callback may perform a nested search.
  if (workspace.busy) workspace = new SearchWorkspace(map.width * map.height);
  workspace.busy = true;
  workspace.reset();
  try {
    return search(map, start, goal, canEnter, workspace, estimate);
  } finally {
    monitor?.record('pathfinding', performance.now() - started);
    workspace.heap.clear();
    workspace.busy = false;
  }
}

function search(map: MapGrid, start: Point, goal: Point, canEnter: (x: number, y: number) => boolean, workspace: SearchWorkspace, estimate?: (x: number, y: number) => number): Point[] | null {
  const [startX, startY] = start;
  const [goalX, goalY] = goal;
  if (!map.contains(startX, startY) || !map.contains(goalX, goalY) || !canEnter(goalX, goalY)) return null;
  const width = map.width;
  const startIndex = startY * width + startX;
  const goalIndex = goalY * width + goalX;
  if (startIndex === goalIndex) return [start];
  const horizontal = goalX < startX ? -1 : 1;

  const { scores, previous, closed, seen, heap, generation } = workspace;
  scores[startIndex] = 0;
  previous[startIndex] = -1;
  seen[startIndex] = generation;
  let order = 0;
  heap.push(startIndex, 0, heuristic(startX, startY, goalX, goalY), order++);

  const maxExpansions = 25000;
  let expansions = 0;

  while (heap.size > 0) {
    if (++expansions > maxExpansions) break;
    heap.pop();
    const nodeIndex = heap.popIndex, nodeG = heap.popG;
    if (closed[nodeIndex] === generation || nodeG !== scores[nodeIndex]) continue;
    if (nodeIndex === goalIndex) {
      const path: Point[] = [];
      for (let index = goalIndex; index !== -1; index = previous[index]) {
        path.push([index % width, Math.floor(index / width)]);
      }
      return path.reverse();
    }
    closed[nodeIndex] = generation;
    const x = nodeIndex % width;
    const y = (nodeIndex / width) | 0;
    for (let d = 0; d < 8; d++) {
      const dx = DIR_X[d] * horizontal;
      const dy = DIR_Y[d];
      const nextX = x + dx;
      const nextY = y + dy;
      if (!map.contains(nextX, nextY) || !canEnter(nextX, nextY)) continue;
      if (dx !== 0 && dy !== 0 && (!canEnter(x + dx, y) || !canEnter(x, y + dy))) continue;
      const nextIndex = nextY * width + nextX;
      if (closed[nextIndex] === generation) continue;
      const g = nodeG + (dx !== 0 && dy !== 0 ? 14 : 10);
      if (seen[nextIndex] === generation && g >= scores[nextIndex]) continue;
      seen[nextIndex] = generation;
      scores[nextIndex] = g;
      previous[nextIndex] = nodeIndex;
      heap.push(nextIndex, g, g + (estimate ? estimate(nextX, nextY) : heuristic(nextX, nextY, goalX, goalY)), order++);
    }
  }
  return null;
}
