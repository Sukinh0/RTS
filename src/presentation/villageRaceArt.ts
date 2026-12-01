/**
 * As construções próprias de cada povo, na tela de 360x340 da vila. São montadas com peças e
 * texturas do pacote (rochas, ouro, troncos, telhados) para manter o traço do Tiny Swords.
 * Cada uma tem um marco alto, legível de longe: o guincho (Escavação), a vigia (Bando),
 * a torre de comando (Tributo) e os estandartes (Vassalos).
 */
import { banded, box, flat, oval, paint, strip, type Material, type Point, type RGB } from './villageDraw';

/** Crop of a pack piece: x, y, width, height in its own pixels. */
export type Crop = readonly [number, number, number, number];

export type StampPiece =
  | 'rock1' | 'rock2' | 'rock4' | 'goldBig' | 'goldSmall' | 'log' | 'pickaxe' | 'house3' | 'monastery';

export interface Kit {
  context: CanvasRenderingContext2D;
  /** Draws a pack piece at native size, anchored by the centre of its base. */
  stamp: (piece: StampPiece, x: number, y: number, crop?: Crop) => void;
  /** A beam with real pack wood grain running along it. */
  timber: (a: Point, b: Point, width: number, tip?: number) => void;
  planks: (points: Point[]) => void;
}

/** Whole roof of House3 and the spire of the Monastery, both already in the owner's colour. */
export const HOUSE_ROOF: Crop = [0, 34, 128, 92];
export const SPIRE: Crop = [61, 45, 70, 74];

const IRON: RGB[] = [[160, 179, 182], [105, 119, 127], [77, 84, 96]];
const GOLD: RGB[] = [[250, 224, 120], [221, 171, 71], [153, 105, 80]];
const CLOTH_GREEN: RGB[] = [[62, 112, 74], [90, 142, 84], [62, 112, 74], [43, 78, 66]];
const CLOTH_RUST: RGB[] = [[150, 82, 56], [184, 110, 62], [150, 82, 56], [110, 62, 52]];
const DARK: RGB = [41, 30, 38];

const iron = (left: number, width: number): Material => banded(left, width, IRON);
const gold = (left: number, width: number): Material => banded(left, width, GOLD);

/** The broken-edged ground shadow the pack puts under everything. */
function shadow({ context }: Kit, cx: number, cy: number, rx: number, ry: number): void {
  context.fillStyle = 'rgba(24, 52, 44, 0.32)';
  for (let y = -ry; y <= ry; y += 3) {
    const half = Math.round((rx * Math.sqrt(Math.max(0, 1 - (y / ry) ** 2))) / 3) * 3;
    context.fillRect(cx - half, cy + y, half * 2, 3);
  }
}

function lantern({ context }: Kit, x: number, y: number): void {
  paint(context, box(x - 5, y, 10, 11), banded(x - 5, 10, [[255, 243, 168], [255, 198, 83], [221, 134, 56]]));
  paint(context, [[x - 8, y], [x - 3, y - 6], [x + 3, y - 6], [x + 8, y]], iron(x - 8, 16));
  paint(context, box(x - 6, y + 11, 12, 3), iron(x - 6, 12), 2);
}

/** A crooked tin patch with rivets. */
function patch({ context }: Kit, points: Point[], tones: RGB[]): void {
  const left = Math.min(...points.map(([x]) => x));
  const width = Math.max(...points.map(([x]) => x)) - left;
  paint(context, points, banded(left, width, tones));
  for (const [x, y] of points) {
    const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
    const cy = points.reduce((sum, p) => sum + p[1], 0) / points.length;
    paint(context, box(Math.round(x + (cx - x) * 0.2) - 1, Math.round(y + (cy - y) * 0.2) - 1, 2, 2), flat(IRON[0]!), 1);
  }
}

/** A sharpened stake or spear shaft ending in a steel head. */
function spear(kit: Kit, base: Point, top: Point): void {
  kit.timber(base, top, 6);
  const [x, y] = top;
  paint(kit.context, [[x, y - 20], [x + 8, y - 4], [x, y + 3], [x - 8, y - 4]], banded(x - 8, 16, [[218, 243, 238], [160, 179, 182], [105, 119, 127]]));
  paint(kit.context, box(x - 4, y + 2, 8, 4), gold(x - 4, 8), 2);
}

export function excavation(kit: Kit): void {
  shadow(kit, 204, 308, 112, 24);
  // A hill piled from the pack's own rocks.
  const hill = [['rock4', 150, 252], ['rock2', 232, 250], ['rock4', 190, 236], ['rock2', 124, 280], ['rock4', 262, 276],
    ['rock2', 176, 274], ['rock4', 218, 272], ['rock4', 128, 308], ['rock2', 268, 306], ['rock2', 156, 300], ['rock4', 240, 300]] as const;
  for (const [piece, x, y] of hill) kit.stamp(piece, x, y);
  // The headframe: the landmark of the excavation.
  kit.timber([150, 226], [180, 78], 13);
  kit.timber([246, 226], [216, 78], 13);
  kit.timber([162, 176], [229, 122], 7);
  kit.timber([234, 176], [167, 122], 7);
  kit.timber([152, 180], [244, 180], 10);
  kit.timber([165, 120], [231, 120], 10);
  kit.timber([166, 78], [230, 78], 13);
  paint(kit.context, oval(198, 62, 23), iron(175, 46));
  paint(kit.context, oval(198, 62, 15), flat(DARK), 2);
  for (const [ax, ay, bx, by] of [[183, 62, 213, 62], [198, 47, 198, 77], [188, 52, 208, 72], [208, 52, 188, 72]]) {
    paint(kit.context, strip([ax!, ay!], [bx!, by!], 3), iron(183, 30), 1);
  }
  paint(kit.context, oval(198, 62, 5), gold(193, 10), 2);
  paint(kit.context, strip([214, 70], [214, 204], 2), flat([190, 168, 112]), 2);
  paint(kit.context, [[203, 206], [225, 206], [221, 224], [207, 224]], banded(203, 22, CLOTH_RUST));
  paint(kit.context, [[204, 207], [207, 199], [213, 202], [218, 196], [224, 202], [224, 207]], gold(204, 20), 2);
  // Tunnel mouth framed in timber, with the glow of the forges below.
  paint(kit.context, [[166, 312], [168, 266], [180, 252], [214, 252], [226, 266], [228, 312]], flat(DARK));
  paint(kit.context, [[176, 312], [180, 286], [190, 276], [204, 276], [214, 286], [218, 312]], flat([98, 52, 42]), 0);
  paint(kit.context, [[185, 312], [188, 298], [196, 291], [206, 298], [209, 312]], flat([196, 108, 54]), 0);
  paint(kit.context, [[192, 312], [194, 305], [199, 301], [203, 312]], flat([250, 190, 84]), 0);
  kit.timber([164, 318], [166, 252], 12);
  kit.timber([230, 318], [228, 252], 12);
  kit.timber([152, 248], [242, 248], 15);
  lantern(kit, 148, 266);
  lantern(kit, 246, 266);
  // Rails, and an ore cart loaded with the pack's gold.
  for (const [ax, bx] of [[182, 166], [212, 226]]) paint(kit.context, strip([ax!, 314], [bx!, 338], 3), iron(ax! - 8, 16), 2);
  for (const y of [320, 330]) kit.timber([166, y], [228, y], 4);
  kit.stamp('goldBig', 290, 312);
  kit.planks([[250, 296], [332, 296], [321, 322], [261, 322]]);
  paint(kit.context, box(246, 292, 90, 7), iron(246, 90));
  for (const x of [268, 314]) {
    paint(kit.context, oval(x, 324, 9), iron(x - 9, 18));
    paint(kit.context, oval(x, 324, 3), flat(DARK), 1);
  }
  kit.stamp('goldSmall', 138, 330);
  kit.stamp('pickaxe', 112, 330);
}

export function den(kit: Kit, team: string): void {
  void team; // the roof piece already carries the owner's colour
  shadow(kit, 232, 300, 78, 20);
  // Crooked lookout: pack timber for stilts, a whole pack roof on top.
  kit.timber([194, 306], [208, 150], 12);
  kit.timber([282, 306], [262, 150], 12);
  kit.timber([200, 262], [270, 188], 7);
  kit.timber([276, 262], [204, 188], 7);
  kit.stamp('house3', 236, 138, HOUSE_ROOF);
  kit.planks([[188, 138], [286, 134], [288, 172], [190, 176]]);
  for (const x of [196, 224, 252, 278]) kit.timber([x, 178], [x + 2, 134], 7);
  kit.timber([184, 174], [292, 168], 9);
  // Patches of salvaged tin and cloth.
  patch(kit, [[208, 76], [236, 72], [240, 94], [212, 100]], CLOTH_RUST);
  patch(kit, [[202, 142], [226, 140], [228, 164], [204, 167]], IRON);
  lantern(kit, 280, 188);
  // Scrap heap at the foot of the stilts.
  kit.stamp('rock1', 150, 300);
  kit.stamp('log', 238, 296);
  kit.stamp('log', 264, 306);
  kit.stamp('pickaxe', 214, 300);
  // Palisade of uneven sharpened stakes, lashed with rope.
  const stakes = [[122, 280], [140, 294], [158, 276], [176, 298], [194, 286], [214, 300], [236, 292], [256, 278], [276, 298], [296, 282], [316, 294]] as const;
  stakes.forEach(([x, top], index) => {
    const lean = index % 2 ? 4 : -4;
    kit.timber([x, 334], [x + lean, top + 8], 12, 12);
    paint(kit.context, [[x + lean - 6, top + 9], [x + lean, top - 5], [x + lean + 6, top + 9]], banded(x + lean - 6, 12, [[190, 168, 112], [151, 117, 62]]));
  });
  for (const [a, b] of [[[114, 316], [196, 310]], [[210, 314], [326, 318]]] as [Point, Point][]) {
    paint(kit.context, strip(a, b, 4), flat([190, 168, 112]), 2);
  }
  spear(kit, [134, 300], [120, 232]);
  spear(kit, [312, 300], [330, 224]);
}

/** The green eye with an hourglass pupil, the Puggnas mark, in the pack's flat shades. */
function eye({ context }: Kit, x: number, y: number, r: number): void {
  const half = r * 0.66;
  paint(context, [[x - r, y], [x - r * 0.5, y - half * 0.85], [x, y - half], [x + r * 0.5, y - half * 0.85], [x + r, y], [x + r * 0.5, y + half * 0.85], [x, y + half], [x - r * 0.5, y + half * 0.85]],
    (_, py) => (py < y + r * 0.2 ? [246, 238, 208] : [205, 190, 160]), 2);
  paint(context, oval(x, y, r * 0.46), (px, py) => (px + py < x + y - r * 0.2 ? [140, 214, 110] : [72, 156, 90]), 2);
  paint(context, [[x - r * 0.24, y - r * 0.34], [x + r * 0.24, y - r * 0.34], [x - r * 0.24, y + r * 0.34], [x + r * 0.24, y + r * 0.34]], flat([22, 42, 40]), 0);
}

function hanging(kit: Kit, x: number, y: number, w: number, h: number): void {
  const shape: Point[] = [[x, y], [x + w, y], [x + w, y + h], [x + w / 2, y + h - 11], [x, y + h]];
  paint(kit.context, shape, banded(x, w, CLOTH_GREEN));
  for (const edge of [x + 3, x + w - 6]) paint(kit.context, box(edge, y + 2, 3, h - 11), gold(edge, 3), 0);
  eye(kit, x + w / 2, y + h * 0.42, w * 0.38);
  kit.timber([x - 6, y], [x + w + 6, y], 8);
}

function pennant(kit: Kit, x: number, top: number, base: number): void {
  kit.timber([x, base], [x, top], 6);
  paint(kit.context, oval(x, top - 3, 5), gold(x - 5, 10), 2);
  paint(kit.context, [[x - 14, top + 6], [x + 14, top + 6], [x + 14, top + 40], [x, top + 31], [x - 14, top + 40]], banded(x - 14, 28, CLOTH_GREEN));
  paint(kit.context, [[x, top + 12], [x + 6, top + 20], [x, top + 28], [x - 6, top + 20]], gold(x - 6, 12), 2);
}

function chest(kit: Kit, x: number, y: number): void {
  kit.planks(box(x, y, 38, 20));
  kit.planks([[x, y - 2], [x + 5, y - 13], [x + 33, y - 13], [x + 38, y - 2]]);
  for (const bx of [x + 5, x + 29]) paint(kit.context, box(bx, y - 12, 4, 32), gold(bx, 4), 1);
  paint(kit.context, box(x + 15, y, 8, 10), gold(x + 15, 8), 2);
}

export function commandPost(kit: Kit): void {
  // The Monastery's spire raises the pack tower, and the watching eye crowns it.
  kit.stamp('monastery', 180, 132, SPIRE);
  eye(kit, 180, 54, 21);
  hanging(kit, 158, 174, 44, 70);
  pennant(kit, 112, 184, 306);
  pennant(kit, 248, 184, 306);
  // The levy counted at the door: chests, the pack's gold and its timber.
  kit.stamp('log', 252, 330);
  kit.stamp('log', 268, 338);
  chest(kit, 106, 310);
  chest(kit, 214, 304);
  kit.stamp('goldBig', 180, 340, [17, 40, 92, 59]);
}

export function vassalBanners(kit: Kit): void {
  hanging(kit, 112, 170, 36, 66);
  hanging(kit, 212, 170, 36, 66);
  for (const [x, top] of [[156, 262], [180, 250], [204, 262]] as const) spear(kit, [x, 330], [x, top]);
  // Round-bottomed shields racked by the gate.
  for (const x of [122, 238]) {
    paint(kit.context, [[x - 15, 286], [x + 15, 286], [x + 13, 306], [x, 320], [x - 13, 306]], banded(x - 15, 30, CLOTH_GREEN));
    paint(kit.context, [[x, 291], [x + 6, 300], [x, 310], [x - 6, 300]], gold(x - 6, 12), 2);
  }
}
