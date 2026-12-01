/**
 * A mina de vila e o andaime das obras, montados em tempo de execução no traço do Tiny Swords,
 * com as mesmas peças e o mesmo pincel das vilas.
 */
import type Phaser from 'phaser';
import type { Team } from '../map/MapGrid';
import { villageKit, villagePiecesReady } from './villageArt';
import { banded, box, flat, paint, strip, type Point } from './villageDraw';

/** World pixels per canvas pixel: the scale at which pack houses sit on this map. */
export const WORKS_SCALE = 1 / 6;
export const MINE_CANVAS = { width: 168, height: 156 } as const;

const TEAM_CLOTH = {
  blue: [[221, 171, 71], [246, 208, 96], [153, 105, 80]],
  red: [[231, 97, 97], [246, 134, 114], [146, 65, 89]],
} as const;

function canvasTexture(
  scene: Phaser.Scene, key: string, width: number, height: number,
  draw: (context: CanvasRenderingContext2D) => void,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingEnabled = false;
  draw(context);
  scene.textures.addCanvas(key, canvas);
  return key;
}

/** The village gold mine, or null while the pack is missing. */
export function mineTexture(scene: Phaser.Scene, team: Team): string | null {
  const key = `works-mine-${team}`;
  if (scene.textures.exists(key)) return key;
  if (!villagePiecesReady(scene, team)) return null;
  return canvasTexture(scene, key, MINE_CANVAS.width, MINE_CANVAS.height, (context) => {
    const kit = villageKit(scene, context, team);
    context.fillStyle = 'rgba(24, 52, 44, 0.32)';
    context.fillRect(18, 132, 132, 15);
    context.fillRect(30, 147, 108, 6);
    // The team pennant flies behind the rocks.
    kit.timber([128, 96], [128, 12], 6);
    paint(context, [[131, 16], [164, 24], [131, 40]], banded(131, 33, TEAM_CLOTH[team]));
    for (const [piece, x, y] of [['rock4', 62, 86], ['rock2', 108, 88], ['rock4', 84, 72], ['rock2', 38, 112],
      ['rock4', 128, 110], ['rock4', 36, 140], ['rock2', 134, 138]] as const) kit.stamp(piece, x, y);
    paint(context, [[56, 138], [58, 96], [68, 84], [100, 84], [110, 96], [112, 138]], flat([41, 30, 38]));
    paint(context, [[66, 138], [70, 116], [78, 108], [90, 108], [98, 116], [102, 138]], flat([98, 52, 42]), 0);
    kit.timber([55, 142], [58, 84], 11);
    kit.timber([113, 142], [110, 84], 11);
    kit.timber([44, 82], [124, 82], 14);
    kit.stamp('goldSmall', 84, 142);
    kit.stamp('goldSmall', 138, 150);
    kit.stamp('pickaxe', 34, 150);
  });
}

/** Posts, rails and a stack of timber around a footprint `cells` wide that is going up. */
export function scaffoldTexture(scene: Phaser.Scene, team: Team, cells: number): string | null {
  const key = `works-scaffold-${cells}`;
  if (scene.textures.exists(key)) return key;
  if (!villagePiecesReady(scene, team)) return null;
  const width = cells * 72 + 24;
  const height = 150;
  return canvasTexture(scene, key, width, height, (context) => {
    const kit = villageKit(scene, context, team);
    // Open in the middle, so the work going up stays in sight.
    for (const [x, inward] of [[16, 1], [width - 16, -1]] as const) {
      const inner = x + inward * 34;
      kit.timber([x, 140], [x, 28], 9);
      kit.timber([inner, 128], [inner, 40], 7);
      for (const y of [50, 94]) kit.timber([x - inward * 6, y], [inner + inward * 6, y], 8);
      kit.timber([x, 134], [inner, 98], 6);
      kit.planks(box(Math.min(x, inner) - 4, 86, 42, 9) as Point[]);
      paint(context, strip([x - 5, 52], [x + 5, 52], 4), flat([190, 168, 112]), 2);
    }
    kit.timber([20, 142], [width - 20, 142], 7);
    kit.stamp('log', 34, 148);
    kit.stamp('rock1', width - 30, 150);
  });
}
