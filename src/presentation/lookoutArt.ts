/**
 * O ponto de observação, composto em tempo de execução em <canvas> (nenhum PNG derivado é versionado):
 * um poste alto de madeira com escada, plataforma com guarda-corpo e uma flâmula na cor do time. Não
 * depende do pacote Tiny Swords, então também serve de ícone próprio sem o pacote.
 */
import type Phaser from 'phaser';
import type { Team } from '../map/MapGrid';

type RGB = readonly [number, number, number];
type Pt = readonly [number, number];

/** Same 1:2 ratio as the 14x28 world display of a 1x1 building. */
export const LOOKOUT_CANVAS = { width: 70, height: 140 } as const;

const INK: RGB = [38, 26, 24];
const WOOD: RGB = [168, 122, 74];
const CLOTH: Record<Team, readonly [RGB, RGB]> = {
  blue: [[221, 171, 71], [246, 208, 96]],
  red: [[210, 70, 74], [240, 118, 104]],
};

const css = (c: RGB) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
const shade = (c: RGB, k: number): RGB => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];

function poly(ctx: CanvasRenderingContext2D, points: readonly Pt[], fill: RGB, line = 3): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = css(fill);
  ctx.fill();
  if (line > 0) {
    ctx.lineWidth = line;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = css(INK);
    ctx.stroke();
  }
}

const rect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: RGB, line = 3) =>
  poly(ctx, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, line);

/** Paints the lookout post for one team; also the whole art of the HUD icon. */
export function paintLookout(ctx: CanvasRenderingContext2D, team: Team): void {
  const [cloth, clothLight] = CLOTH[team];
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, LOOKOUT_CANVAS.width, LOOKOUT_CANVAS.height);
  // Ground shadow.
  ctx.fillStyle = 'rgba(24, 40, 36, 0.32)';
  ctx.beginPath();
  ctx.ellipse(35, 132, 28, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Two legs, splayed, with a cross brace and a ladder on the front.
  poly(ctx, [[14, 130], [20, 130], [28, 58], [22, 58]], shade(WOOD, 0.85), 3);
  poly(ctx, [[56, 130], [50, 130], [42, 58], [48, 58]], shade(WOOD, 0.85), 3);
  poly(ctx, [[18, 112], [52, 90], [52, 96], [18, 118]], shade(WOOD, 0.7), 2);
  rect(ctx, 31, 60, 8, 70, WOOD, 3);
  for (let y = 70; y < 128; y += 11) rect(ctx, 28, y, 14, 4, shade(WOOD, 1.2), 2);

  // Platform, guard rail and roofless lookout box.
  rect(ctx, 10, 52, 50, 9, shade(WOOD, 1.1), 3);
  for (const x of [12, 32, 54]) rect(ctx, x, 30, 4, 24, shade(WOOD, 0.9), 2);
  rect(ctx, 12, 30, 46, 4, WOOD, 2);
  rect(ctx, 12, 42, 46, 4, WOOD, 2);

  // The team's pennant on a pole above the platform.
  rect(ctx, 33, 4, 4, 30, [120, 82, 52], 2);
  poly(ctx, [[37, 6], [62, 12], [54, 20], [62, 28], [37, 30]], cloth, 3);
  poly(ctx, [[38, 10], [56, 14], [52, 20], [38, 22]], clothLight, 0);
}

/** The lookout's world texture; it needs no pack, so it is always there. */
export function lookoutTexture(scene: Phaser.Scene, team: Team): string {
  const key = `works-lookout-${team}`;
  if (scene.textures.exists(key)) return key;
  const canvas = document.createElement('canvas');
  canvas.width = LOOKOUT_CANVAS.width;
  canvas.height = LOOKOUT_CANVAS.height;
  paintLookout(canvas.getContext('2d')!, team);
  scene.textures.addCanvas(key, canvas);
  return key;
}

/** The same art as a data URL, for the HUD's `--art-<team>-lookout` icon. */
export function lookoutIconUrl(team: Team): string {
  const canvas = document.createElement('canvas');
  canvas.width = LOOKOUT_CANVAS.width;
  canvas.height = LOOKOUT_CANVAS.height;
  paintLookout(canvas.getContext('2d')!, team);
  return canvas.toDataURL();
}
