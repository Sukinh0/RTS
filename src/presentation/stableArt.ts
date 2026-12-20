/**
 * O estábulo: o galpão aberto do Campo de Tiro do pacote Tiny Swords, sem os alvos e com fardos de
 * feno no vão (`paintPackStable`). Sem o pacote, cai no celeiro pintado em <canvas> abaixo, que
 * também serve de marcador próprio:
 *
 * O celeiro de fallback, composto em tempo de execução em <canvas> (nenhum PNG derivado é versionado):
 * celeiro de madeira com telhado de couro quente, cercado com cavalos ao lado e um estandarte
 * de cavalaria na cor do time. Não depende do pacote Tiny Swords, então também serve de marcador
 * próprio quando o pacote não está instalado. A silhueta (cerca + cavalo + flâmula) o distingue
 * do quartel, que usa o mesmo tamanho de pegada.
 */
import type Phaser from 'phaser';
import type { Team } from '../map/MapGrid';
import { buildingKey } from './VisualRegistry';

type RGB = readonly [number, number, number];
type Pt = readonly [number, number];

/** Same 3:4 ratio as the 36x48 world display of a 3x3 building. */
export const STABLE_CANVAS = { width: 192, height: 256 } as const;

const INK: RGB = [38, 26, 24];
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

function horse(ctx: CanvasRenderingContext2D, x: number, y: number, coat: RGB): void {
  const dark = shade(coat, 0.62);
  // legs, body, neck and head, mane and tail.
  for (const lx of [x + 3, x + 9, x + 21, x + 27]) rect(ctx, lx, y + 10, 4, 15, dark, 2);
  ctx.beginPath();
  ctx.ellipse(x + 16, y + 8, 17, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = css(coat);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = css(INK);
  ctx.stroke();
  poly(ctx, [[x + 27, y + 2], [x + 35, y - 12], [x + 42, y - 9], [x + 39, y + 3]], coat, 3);
  poly(ctx, [[x + 35, y - 12], [x + 46, y - 14], [x + 48, y - 8], [x + 41, y - 7]], coat, 3);
  poly(ctx, [[x + 30, y - 6], [x + 35, y - 14], [x + 38, y - 10], [x + 33, y - 3]], dark, 0);
  poly(ctx, [[x - 1, y + 2], [x - 9, y + 12], [x - 6, y + 18], [x + 2, y + 9]], dark, 2);
}

/** Paints the stable for one team; also the whole art of the HUD icon. */
export function paintStable(ctx: CanvasRenderingContext2D, team: Team): void {
  ctx.save();
  ctx.scale(STABLE_CANVAS.width / 144, STABLE_CANVAS.height / 192);
  paintFallbackStable(ctx, team);
  ctx.restore();
}

const PACK = { dark: '#2c242e', post: '#6c5140', floor: '#463830', outline: '#161c2e', hay: '#bda759', hayLight: '#e1dca3', strap: '#977639' } as const;

/** A hay bale, outlined like the pack's own art. */
function bale(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const round = (inset: number, color: string) => {
    ctx.beginPath();
    ctx.roundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, 4 - inset);
    ctx.fillStyle = color;
    ctx.fill();
  };
  round(0, PACK.outline);
  round(2, PACK.hay);
  ctx.fillStyle = PACK.hayLight;
  for (let i = 0; i < 12; i += 1) ctx.fillRect(x + 5 + ((i * 7) % (w - 12)), y + 4 + ((i * 5) % (h - 8)), 5, 1);
  ctx.fillStyle = PACK.strap;
  for (const bx of [w / 3, (2 * w) / 3]) ctx.fillRect(Math.round(x + bx - 1), y + 2, 2, h - 4);
}

/** Paints the stable from the pack's Archery sheet (192x256): targets out, a dark stall and hay in. */
export function paintPackStable(ctx: CanvasRenderingContext2D, archery: CanvasImageSource): void {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, STABLE_CANVAS.width, STABLE_CANVAS.height);
  ctx.drawImage(archery, 0, 0);
  ctx.fillStyle = PACK.dark;
  ctx.fillRect(24, 121, 77, 48);
  ctx.fillStyle = PACK.post;
  for (const x of [30, 62, 96]) ctx.fillRect(x, 121, 4, 47);
  ctx.fillStyle = PACK.floor;
  ctx.fillRect(24, 164, 77, 6);
  bale(ctx, 34, 134, 30, 22);
  bale(ctx, 66, 138, 30, 22);
}

function paintFallbackStable(ctx: CanvasRenderingContext2D, team: Team): void {
  const [cloth, clothLight] = CLOTH[team];
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, STABLE_CANVAS.width, STABLE_CANVAS.height);
  // Ground shadow.
  ctx.fillStyle = 'rgba(24, 40, 36, 0.32)';
  ctx.beginPath();
  ctx.ellipse(72, 176, 66, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Back fence line and posts of the paddock, left and right of the barn.
  const rail: RGB = [168, 122, 74];
  for (const [x0, x1] of [[2, 38], [106, 142]] as const) {
    for (const y of [150, 162]) rect(ctx, x0, y, x1 - x0, 5, rail, 2);
    for (let x = x0; x <= x1 - 4; x += 12) rect(ctx, x, 142, 5, 32, shade(rail, 0.85), 2);
  }
  // A horse in the left paddock and hay in the right one.
  horse(ctx, 4, 138, [150, 92, 52]);
  poly(ctx, [[112, 168], [134, 168], [138, 154], [118, 150]], [226, 196, 96], 3);
  ctx.strokeStyle = css([186, 150, 66]);
  ctx.lineWidth = 2;
  for (const x of [118, 124, 130]) { ctx.beginPath(); ctx.moveTo(x, 152); ctx.lineTo(x + 1, 166); ctx.stroke(); }

  // Barn walls: vertical planks of warm wood.
  const wood: RGB = [186, 130, 76];
  rect(ctx, 30, 96, 84, 78, wood, 3);
  ctx.strokeStyle = css(shade(wood, 0.72));
  ctx.lineWidth = 2;
  for (let x = 40; x < 112; x += 10) { ctx.beginPath(); ctx.moveTo(x, 100); ctx.lineTo(x, 172); ctx.stroke(); }
  // Big double door with braces.
  rect(ctx, 52, 120, 40, 54, [92, 58, 42], 3);
  ctx.strokeStyle = css([150, 104, 66]);
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(54, 122); ctx.lineTo(72, 172); ctx.moveTo(90, 122); ctx.lineTo(72, 172);
  ctx.moveTo(72, 120); ctx.lineTo(72, 174); ctx.stroke();

  // Leather-brown roof, plainly different from the barracks' tiles; a lighter row of shingles shows its slope.
  const leather: RGB = [158, 88, 46];
  poly(ctx, [[18, 102], [72, 40], [126, 102]], leather, 3);
  ctx.strokeStyle = css(shade(leather, 1.28));
  ctx.lineWidth = 3;
  for (const [y, half] of [[58, 14], [72, 28], [86, 41]] as const) { ctx.beginPath(); ctx.moveTo(72 - half, y + 12); ctx.lineTo(72 + half, y + 12); ctx.stroke(); }
  // The hay loft under the ridge, and the horseshoe over the door.
  poly(ctx, [[62, 86], [82, 86], [82, 104], [62, 104]], [60, 40, 32], 3);
  poly(ctx, [[64, 100], [80, 100], [78, 94], [66, 94]], [226, 196, 96], 0);
  ctx.strokeStyle = css([208, 208, 214]);
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(72, 114, 7, Math.PI * 0.15, Math.PI * 0.85, true); ctx.stroke();

  // Cavalry standard: a tall pole with the team's swallow-tailed pennant.
  rect(ctx, 118, 40, 5, 66, [120, 82, 52], 2);
  poly(ctx, [[123, 42], [143, 46], [136, 54], [143, 62], [123, 64]], cloth, 3);
  poly(ctx, [[124, 46], [138, 48], [134, 54], [124, 56]], clothLight, 0);
}

/** The stable's world texture; it needs no pack, so it is always there. */
export function stableTexture(scene: Phaser.Scene, team: Team): string {
  const key = `works-stable-${team}`;
  if (scene.textures.exists(key)) return key;
  const canvas = document.createElement('canvas');
  canvas.width = STABLE_CANVAS.width;
  canvas.height = STABLE_CANVAS.height;
  const archeryKey = buildingKey(team, 'archery');
  if (scene.textures.exists(archeryKey)) paintPackStable(canvas.getContext('2d')!, scene.textures.get(archeryKey).getSourceImage() as CanvasImageSource);
  else paintStable(canvas.getContext('2d')!, team);
  scene.textures.addCanvas(key, canvas);
  return key;
}

/** The same art as a data URL, for the HUD's `--art-<team>-stable` icon. */
export function stableIconUrl(team: Team): string {
  const canvas = document.createElement('canvas');
  canvas.width = STABLE_CANVAS.width;
  canvas.height = STABLE_CANVAS.height;
  paintStable(canvas.getContext('2d')!, team);
  return canvas.toDataURL();
}
