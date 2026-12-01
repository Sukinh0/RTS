/** Primitivas das peças desenhadas à mão sobre as vilas: cor chapada e contorno de tinta. */
export const INK = '#161c2e';

export type Points = [number, number][];

export function shape(context: CanvasRenderingContext2D, points: Points, fill: string, outline = 6): void {
  context.beginPath();
  points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
  context.closePath();
  context.lineJoin = 'round';
  if (outline > 0) {
    context.lineWidth = outline;
    context.strokeStyle = INK;
    context.stroke();
  }
  context.fillStyle = fill;
  context.fill();
}

export const box = (x: number, y: number, w: number, h: number): Points => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

export const oval = (cx: number, cy: number, rx: number, ry = rx): Points =>
  Array.from({ length: 20 }, (_, i) => [cx + Math.cos((i / 10) * Math.PI) * rx, cy + Math.sin((i / 10) * Math.PI) * ry]);

/** A straight timber between two points. */
export function beam(
  context: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, width: number, fill = '#9c6b3f',
): void {
  const length = Math.hypot(bx - ax, by - ay) || 1;
  const dx = (-(by - ay) / length) * (width / 2);
  const dy = ((bx - ax) / length) * (width / 2);
  shape(context, [[ax + dx, ay + dy], [bx + dx, by + dy], [bx - dx, by - dy], [ax - dx, ay - dy]], fill, 5);
}

export function pole(context: CanvasRenderingContext2D, x: number, top: number, bottom: number): void {
  shape(context, box(x - 3, top, 6, bottom - top), '#8a5a34');
}
