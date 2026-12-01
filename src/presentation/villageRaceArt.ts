/**
 * As peças próprias de cada povo, desenhadas por cima do pacote na tela de 360x340 da vila.
 * Cada uma tem um marco alto, legível de longe: o guincho (Escavação), a vigia torta (Bando),
 * a torre de comando (Tributo) e os estandartes (Vassalos).
 */
import { beam, box, oval, shape, type Points } from './villageDraw';

type Context = CanvasRenderingContext2D;

const GOLD = '#f2d64b';
const GOLD_LIGHT = '#fff3a8';
const IRON = '#7d8894';
const RUST = '#a2562b';

function nugget(context: Context, x: number, y: number, r: number): void {
  shape(context, [[x - r, y], [x - r * 0.5, y - r], [x + r * 0.4, y - r * 0.9], [x + r, y - r * 0.1], [x + r * 0.5, y + r * 0.5], [x - r * 0.6, y + r * 0.5]], GOLD, 5);
  shape(context, [[x - r * 0.5, y - r * 0.6], [x, y - r * 0.7], [x - r * 0.3, y - r * 0.2]], GOLD_LIGHT, 0);
}

function lantern(context: Context, x: number, y: number): void {
  context.fillStyle = 'rgba(255, 190, 80, 0.28)';
  context.beginPath();
  context.arc(x, y + 8, 22, 0, Math.PI * 2);
  context.fill();
  shape(context, box(x - 7, y, 14, 17), '#ffc653', 5);
  shape(context, [[x - 10, y], [x + 10, y], [x, y - 8]], '#4a3a30', 4);
}

/** A patched cloth or tin sheet with visible stitches. */
function patch(context: Context, points: Points, fill: string): void {
  shape(context, points, fill, 5);
  context.fillStyle = '#3a2a20';
  for (const [x, y] of points) context.fillRect(x - 2, y - 2, 4, 4);
}

export function excavation(context: Context): void {
  // Rock hill, in three tones so it reads as faceted stone.
  shape(context, [[96, 316], [104, 244], [136, 204], [176, 190], [232, 196], [276, 228], [296, 276], [304, 316]], '#7b7168', 7);
  shape(context, [[104, 244], [136, 204], [176, 190], [164, 226], [128, 258]], '#9d9186', 0);
  shape(context, [[232, 196], [276, 228], [296, 276], [304, 316], [262, 316], [250, 240]], '#5c544f', 0);
  // The headframe: the landmark of the excavation.
  beam(context, 140, 232, 178, 62, 15);
  beam(context, 252, 232, 214, 62, 15);
  beam(context, 154, 172, 236, 124, 8, '#7a5130');
  beam(context, 238, 172, 156, 124, 8, '#7a5130');
  beam(context, 150, 176, 242, 176, 11);
  beam(context, 164, 120, 228, 120, 11);
  beam(context, 162, 62, 230, 62, 15, '#b57f4a');
  shape(context, oval(196, 62, 27), IRON, 7);
  shape(context, oval(196, 62, 17), '#3d444e', 4);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 4;
    beam(context, 196 - Math.cos(a) * 18, 62 - Math.sin(a) * 18, 196 + Math.cos(a) * 18, 62 + Math.sin(a) * 18, 4, IRON);
  }
  shape(context, oval(196, 62, 5), GOLD, 3);
  // Rope and bucket hanging into the mine.
  beam(context, 214, 74, 214, 208, 3, '#d8c08a');
  shape(context, [[202, 208], [226, 208], [222, 228], [206, 228]], RUST, 5);
  nugget(context, 214, 206, 9);
  // Tin scrap nailed to the frame.
  patch(context, [[146, 40], [182, 30], [186, 52], [152, 58]], RUST);
  // Tunnel mouth with warm light from below.
  shape(context, [[156, 316], [160, 266], [176, 246], [218, 246], [234, 266], [238, 316]], '#1d1412', 7);
  shape(context, [[170, 316], [176, 282], [196, 270], [218, 282], [224, 316]], '#6e3818', 0);
  shape(context, [[184, 316], [188, 298], [198, 290], [208, 298], [212, 316]], '#c9702a', 0);
  beam(context, 154, 318, 160, 246, 13);
  beam(context, 240, 318, 232, 246, 13);
  beam(context, 146, 244, 248, 236, 17, '#b57f4a');
  lantern(context, 140, 256);
  lantern(context, 254, 252);
  // Rails and an ore cart full of gold.
  beam(context, 180, 316, 150, 340, 5, IRON);
  beam(context, 214, 316, 214, 340, 5, IRON);
  for (const [x, r] of [[262, 15], [288, 18], [311, 13]] as const) nugget(context, x, 290, r);
  shape(context, [[240, 290], [330, 290], [316, 322], [254, 322]], '#6b4a34', 6);
  beam(context, 242, 298, 328, 298, 7, IRON);
  for (const x of [262, 308]) {
    shape(context, oval(x, 326, 11), '#3d444e', 5);
    shape(context, oval(x, 326, 3), IRON, 0);
  }
  nugget(context, 118, 322, 12);
  // Crooked pickaxe leaning on the rock.
  beam(context, 106, 326, 132, 262, 7);
  shape(context, [[106, 258], [132, 250], [158, 268], [134, 262]], '#c9d2da', 5);
}

export function den(context: Context): void {
  // Crooked lookout made of whatever was at hand.
  beam(context, 192, 292, 212, 116, 14);
  beam(context, 294, 292, 266, 116, 14);
  beam(context, 200, 240, 280, 168, 8, '#7a5130');
  beam(context, 286, 242, 208, 172, 8, '#7a5130');
  shape(context, [[184, 128], [296, 114], [298, 140], [186, 154]], '#8a5a34', 6);
  for (const [x, top] of [[188, 80], [212, 66], [262, 72], [286, 80]] as const) beam(context, x, 144, x + 3, top, 9);
  patch(context, [[170, 92], [238, 36], [252, 52], [306, 78], [252, 86], [214, 80]], '#8c8f86');
  patch(context, [[204, 64], [238, 36], [244, 74], [216, 78]], RUST);
  patch(context, [[188, 128], [236, 122], [240, 158], [194, 166]], '#9a501f');
  lantern(context, 274, 154);
  // Scrap heap: planks, a gear and a patched shield.
  patch(context, [[124, 282], [176, 262], [194, 304], [134, 316]], IRON);
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    beam(context, 214, 282, 214 + Math.cos(a) * 27, 282 + Math.sin(a) * 27, 9, '#5f6873');
  }
  shape(context, oval(214, 282, 18), IRON, 5);
  shape(context, oval(214, 282, 7), '#2a2f38', 0);
  // Palisade of uneven stakes, sharpened and tied with rope.
  const stakes = [[122, 274], [144, 290], [166, 268], [188, 296], [236, 288], [258, 266], [280, 294], [302, 272], [324, 288]] as const;
  stakes.forEach(([x, top], index) => {
    const lean = index % 2 ? 6 : -5;
    shape(context, [[x - 8, 332], [x - 8 + lean, top + 14], [x + lean, top - 6], [x + 8 + lean, top + 14], [x + 8, 332]], index % 3 ? '#8a5a34' : '#a8743f', 5);
  });
  beam(context, 112, 312, 200, 306, 6, '#d8c08a');
  beam(context, 228, 308, 336, 312, 6, '#d8c08a');
  // Crooked spears stuck among the stakes.
  for (const [x, tip, lean] of [[136, 216, -14], [318, 206, 16]] as const) {
    beam(context, x, 306, x + lean, tip + 14, 6);
    shape(context, [[x + lean - 11, tip + 20], [x + lean + 2, tip - 10], [x + lean + 12, tip + 18], [x + lean + 2, tip + 12]], '#c9d2da', 5);
  }
}

const GREEN = '#2f5230';
const GREEN_LIGHT = '#4f7d45';
const TRIM = '#e8c77a';

/** The green eye with an hourglass pupil, the Puggnas mark. */
function eye(context: Context, x: number, y: number, r: number): void {
  shape(context, [[x - r, y], [x - r * 0.5, y - r * 0.55], [x, y - r * 0.68], [x + r * 0.5, y - r * 0.55], [x + r, y], [x + r * 0.5, y + r * 0.55], [x, y + r * 0.68], [x - r * 0.5, y + r * 0.55]], '#f6ead0', 5);
  shape(context, oval(x, y, r * 0.46), '#4fae5c', 4);
  shape(context, [[x - r * 0.26, y - r * 0.34], [x + r * 0.26, y - r * 0.34], [x - r * 0.26, y + r * 0.34], [x + r * 0.26, y + r * 0.34]], '#10261a', 0);
}

function hanging(context: Context, x: number, y: number, w: number, h: number): void {
  shape(context, [[x, y], [x + w, y], [x + w, y + h], [x + w / 2, y + h - 16], [x, y + h]], GREEN, 6);
  context.strokeStyle = TRIM;
  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(x + 6, y + 4);
  context.lineTo(x + 6, y + h - 12);
  context.moveTo(x + w - 6, y + 4);
  context.lineTo(x + w - 6, y + h - 12);
  context.stroke();
  eye(context, x + w / 2, y + h * 0.4, w * 0.36);
  beam(context, x - 6, y, x + w + 6, y, 8, TRIM);
}

export function commandPost(context: Context, team: string): void {
  // A tall spire over the tower, in the team's colour, crowned by the watching eye.
  shape(context, [[132, 118], [180, 42], [228, 118]], team, 7);
  shape(context, [[180, 42], [228, 118], [186, 118]], 'rgba(40, 20, 10, 0.28)', 0);
  beam(context, 128, 118, 232, 118, 12, TRIM);
  beam(context, 180, 46, 180, 26, 5, TRIM);
  eye(context, 180, 22, 24);
  hanging(context, 151, 154, 58, 96);
  // Standards on both sides.
  for (const x of [112, 248]) {
    beam(context, x, 300, x, 168, 7);
    shape(context, oval(x, 164, 7), TRIM, 4);
    shape(context, [[x - 18, 178], [x + 18, 178], [x + 18, 226], [x, 214], [x - 18, 226]], GREEN_LIGHT, 5);
    shape(context, [[x, 186], [x + 8, 196], [x, 206], [x - 8, 196]], TRIM, 3);
  }
  // The levy: chests, sacks and coin stacks counted at the door.
  for (const [x, y] of [[104, 308], [216, 300]] as const) {
    shape(context, box(x, y, 46, 28), '#8a5a34', 6);
    shape(context, [[x - 2, y], [x + 6, y - 14], [x + 40, y - 14], [x + 48, y]], '#a8743f', 5);
    beam(context, x + 4, y + 8, x + 42, y + 8, 5, TRIM);
    shape(context, box(x + 19, y + 4, 9, 12), TRIM, 3);
  }
  for (const [x, count] of [[162, 4], [182, 6], [202, 3]] as const) {
    for (let i = 0; i < count; i += 1) shape(context, oval(x, 332 - i * 7, 11, 5), i % 2 ? GOLD : '#d9b43a', 4);
  }
  shape(context, [[262, 334], [260, 312], [272, 300], [268, 292], [288, 292], [284, 300], [298, 312], [296, 334]], '#c9a46c', 5);
}

export function vassalBanners(context: Context): void {
  hanging(context, 96, 150, 44, 92);
  hanging(context, 220, 150, 44, 92);
  // Shields racked by the gate.
  for (const x of [112, 248]) {
    shape(context, [[x - 17, 276], [x + 17, 276], [x + 15, 300], [x, 316], [x - 15, 300]], GREEN_LIGHT, 6);
    shape(context, [[x, 282], [x + 7, 292], [x, 304], [x - 7, 292]], TRIM, 3);
  }
}
