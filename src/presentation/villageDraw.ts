/**
 * Pincel das peças montadas sobre as vilas, no traço do Tiny Swords: pixel duro (sem suavização),
 * contorno azul-escuro de 3 px, na escala nativa do pacote. Os demais materiais seguem o pacote: a madeira não é pintada à
 * mão, cada pixel é amostrado das próprias peças.
 */
export type Point = [number, number];
export type RGB = readonly [number, number, number];

export const INK: RGB = [22, 28, 46];
export const OUTLINE = 3;

/** Colour of one pixel, in canvas coordinates. */
export type Material = (x: number, y: number) => RGB;

export interface Sample { data: Uint8ClampedArray; width: number; height: number }

export const flat = (colour: RGB): Material => () => colour;

/** Ping-pong tiling, so a small sample repeats without a visible seam. */
export function mirror(value: number, size: number): number {
  const period = size * 2;
  const wrapped = ((Math.floor(value) % period) + period) % period;
  return wrapped < size ? wrapped : period - 1 - wrapped;
}

function read({ data, width }: Sample, x: number, y: number, fallback: RGB): RGB {
  const at = (y * width + x) * 4;
  return data[at + 3]! < 200 ? fallback : [data[at]!, data[at + 1]!, data[at + 2]!];
}

export const tiled = (sample: Sample, fallback: RGB): Material =>
  (x, y) => read(sample, mirror(x, sample.width), mirror(y, sample.height), fallback);

/** Wood whose grain runs from `a` to `b`, taken from a sample with vertical grain. */
export function grainAlong(sample: Sample, a: Point, b: Point, width: number): Material {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / length;
  const uy = (b[1] - a[1]) / length;
  return (x, y) => {
    const along = (x - a[0]) * ux + (y - a[1]) * uy;
    const across = -(x - a[0]) * uy + (y - a[1]) * ux + width / 2;
    const column = Math.max(0, Math.min(sample.width - 1, Math.floor((across / width) * sample.width)));
    return read(sample, column, mirror(along, sample.height), [151, 117, 62]);
  };
}

/** Flat tones in hard vertical bands, the way the pack shades cloth and metal. */
export const banded = (left: number, width: number, tones: readonly RGB[]): Material =>
  (x) => tones[Math.max(0, Math.min(tones.length - 1, Math.floor(((x - left) / width) * tones.length)))]!;

function inside(points: readonly Point[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** Pixels covered by a polygon, and the ring of ink around it. */
export function rasterize(points: readonly Point[], outline: number): { fill: Point[]; ring: Point[] } {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const covered = new Map<string, Point>();
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y += 1) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x += 1) {
      if (inside(points, x + 0.5, y + 0.5)) covered.set(`${x},${y}`, [x, y]);
    }
  }
  const ring = new Map<string, Point>();
  for (const [x, y] of covered.values()) {
    for (let dy = -outline; dy <= outline; dy += 1) {
      for (let dx = -outline; dx <= outline; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) > outline + 1 || (Math.abs(dx) === outline && Math.abs(dy) === outline)) continue;
        const id = `${x + dx},${y + dy}`;
        if (!covered.has(id)) ring.set(id, [x + dx, y + dy]);
      }
    }
  }
  return { fill: [...covered.values()], ring: [...ring.values()] };
}

const css = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`;

export function paint(
  context: CanvasRenderingContext2D, points: readonly Point[], material: Material, outline = OUTLINE,
): void {
  const { fill, ring } = rasterize(points, outline);
  context.fillStyle = css(INK);
  for (const [x, y] of ring) context.fillRect(x, y, 1, 1);
  for (const [x, y] of fill) {
    context.fillStyle = css(material(x, y));
    context.fillRect(x, y, 1, 1);
  }
}

export const box = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

export const oval = (cx: number, cy: number, rx: number, ry = rx): Point[] =>
  Array.from({ length: 20 }, (_, i) => [cx + Math.cos((i / 10) * Math.PI) * rx, cy + Math.sin((i / 10) * Math.PI) * ry]);

/** The four corners of a straight piece between two points. */
export function strip(a: Point, b: Point, width: number, tip = width): Point[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / length / 2;
  const ny = (b[0] - a[0]) / length / 2;
  return [[a[0] + nx * width, a[1] + ny * width], [b[0] + nx * tip, b[1] + ny * tip],
    [b[0] - nx * tip, b[1] - ny * tip], [a[0] - nx * width, a[1] - ny * width]];
}
