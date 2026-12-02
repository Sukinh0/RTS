import type Phaser from 'phaser';
import type { VillageChoice } from '../core/commands/MoveCommand';
import type { Race } from '../core/races/races';
import type { Owner } from '../core/entities/EntityStore';
import { RACE_EMBLEMS } from './raceEmblems';
import { commandPost, den, excavation, vassalBanners, type Crop, type Kit, type StampPiece } from './villageRaceArt';
import { buildingKey } from './VisualRegistry';
import { grainAlong, paint, strip, tiled, type Sample } from './villageDraw';

/**
 * O desenho das vilas, montado em tempo de execução com peças do pacote (nenhum PNG derivado é
 * versionado). A silhueta diz o estado sem texto: aldeia cinza é neutra, carga no chão é vila
 * que paga recursos, lanças plantadas é vila que entrega guerreiros. A bandeira diz a raça.
 */
export type VillagePiece =
  | 'house1' | 'house2' | 'house3' | 'monastery' | 'archery' | 'tower' | 'barracks'
  | StampPiece;

export interface VillageLook {
  owner: Owner;
  choice: VillageChoice | null;
  race: Race | null;
}

/** Posição pelo centro da base do desenho, sem a sobra transparente da peça. */
export interface Placement { piece: VillagePiece; x: number; y: number; scale?: number }

export const VILLAGE_CANVAS = { width: 360, height: 340 } as const;

const HAMLET: Placement[] = [
  { piece: 'house3', x: 180, y: 220 },
  { piece: 'house1', x: 98, y: 318 },
  { piece: 'house2', x: 262, y: 314 },
];

const COLONIZED: Record<Race | 'none', Placement[]> = {
  // Escavação: o guincho da mina é o centro; as casas ficam à sombra dele.
  raffitz: [
    { piece: 'house3', x: 66, y: 252 },
    { piece: 'house1', x: 60, y: 322 },
  ],
  // Santuário: o templo domina a vila.
  tengui: [
    { piece: 'monastery', x: 180, y: 292 },
    { piece: 'house3', x: 68, y: 322, scale: 0.7 },
    { piece: 'house3', x: 292, y: 322, scale: 0.7 },
  ],
  // Tributo: a torre de comando vigia a cobrança.
  puggnas: [
    { piece: 'tower', x: 180, y: 292 },
    { piece: 'house1', x: 62, y: 320 },
    { piece: 'house2', x: 298, y: 320 },
  ],
  none: [...HAMLET, { piece: 'goldSmall', x: 180, y: 324, scale: 1.2 }],
};

const COMMON_ALLIED: Placement[] = [
  { piece: 'archery', x: 150, y: 238 },
  { piece: 'house1', x: 92, y: 320 },
  { piece: 'house2', x: 266, y: 314 },
];

const ALLIED: Record<Race | 'none', Placement[]> = {
  // Bando: um covil com vigia torta e paliçada.
  raffitz: [
    { piece: 'house3', x: 100, y: 236 },
    { piece: 'house1', x: 70, y: 312 },
  ],
  tengui: COMMON_ALLIED,
  // Vassalos: quartel sob os estandartes dos senhores.
  puggnas: [
    { piece: 'barracks', x: 180, y: 262 },
    { piece: 'house1', x: 62, y: 324 },
    { piece: 'house2', x: 300, y: 320 },
  ],
  none: COMMON_ALLIED,
};

export function villagePlacements(look: VillageLook): Placement[] {
  if (look.owner === 'neutral' || !look.choice) return HAMLET;
  return (look.choice === 'ally' ? ALLIED : COLONIZED)[look.race ?? 'none'];
}

export const RACE_BANNER: Record<Race, string> = { raffitz: '#9a501f', tengui: '#644488', puggnas: '#44693a' };
const TEAM_BANNER = { blue: '#c8952f', red: '#a83c3c' } as const;

export function villageTextureKey(look: VillageLook): string {
  if (look.owner === 'neutral') return 'village-art-neutral';
  return `village-art-${look.owner}-${look.choice ?? 'pending'}-${look.race ?? 'none'}`;
}

const pieceKey = (piece: VillagePiece, team: 'blue' | 'red'): string =>
  piece in BUILDING_PIECES
    ? `tiny-village-${team}-${piece}`
    : `tiny-village-${piece}`;

const BUILDING_PIECES: Partial<Record<VillagePiece, string>> = {
  house1: 'House1', house2: 'House2', house3: 'House3', monastery: 'Monastery', archery: 'Archery', tower: 'Tower', barracks: 'Barracks',
};
const PROP_PIECES: Partial<Record<VillagePiece, string>> = {
  goldSmall: 'Terrain/Resources/Gold/Gold Stones/Gold Stone 3.png',
  goldBig: 'Terrain/Resources/Gold/Gold Stones/Gold Stone 6.png',
  log: 'Terrain/Resources/Wood/Wood Resource/Wood Resource.png',
  rock1: 'Terrain/Decorations/Rocks/Rock1.png',
  rock2: 'Terrain/Decorations/Rocks/Rock2.png',
  rock4: 'Terrain/Decorations/Rocks/Rock4.png',
  pickaxe: 'Terrain/Resources/Tools/Tool_04.png',
};

export function preloadVillagePieces(scene: Phaser.Scene, root: string, colors: Record<'blue' | 'red', string>): void {
  for (const [piece, file] of Object.entries(PROP_PIECES) as [VillagePiece, string][]) {
    const key = pieceKey(piece, 'blue');
    if (!scene.textures.exists(key)) scene.load.image(key, encodeURI(root + file));
  }
  for (const team of ['blue', 'red'] as const) {
    for (const [piece, file] of Object.entries(BUILDING_PIECES) as [VillagePiece, string][]) {
      const key = pieceKey(piece, team);
      if (!scene.textures.exists(key)) scene.load.image(key, encodeURI(`${root}Buildings/${colors[team]} Buildings/${file}.png`));
    }
  }
}

interface Trimmed { image: CanvasImageSource; sx: number; sy: number; width: number; height: number }
const trims = new Map<string, Trimmed>();

/** The pack pads every piece differently; measure what is actually drawn. */
function trimmed(scene: Phaser.Scene, key: string): Trimmed {
  const known = trims.get(key);
  const image = scene.textures.get(key).getSourceImage() as HTMLImageElement;
  if (known && known.image === image) return known;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  let left = image.width; let top = image.height; let right = 0; let bottom = 0;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (data[(y * image.width + x) * 4 + 3]! < 200) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  const result = right >= left
    ? { image, sx: left, sy: top, width: right - left + 1, height: bottom - top + 1 }
    : { image, sx: 0, sy: 0, width: image.width, height: image.height };
  trims.set(key, result);
  return result;
}

/** Faded to weathered stone, so a village nobody holds belongs to neither side. */
export function weather(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const light = pixels[i]! * 0.3 + pixels[i + 1]! * 0.59 + pixels[i + 2]! * 0.11;
    const keep = 0.18;
    pixels[i] = (light * (1 - keep) + pixels[i]! * keep) * 0.94;
    pixels[i + 1] = (light * (1 - keep) + pixels[i + 1]! * keep) * 0.94;
    pixels[i + 2] = (light * (1 - keep) + pixels[i + 2]! * keep) * 0.96;
  }
}

const INK = '#161c2e';

/** Smooth shapes of the flag and of the approved Tengui and generic details. */
function shape(context: CanvasRenderingContext2D, points: [number, number][], fill: string): void {
  context.beginPath();
  points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
  context.closePath();
  context.lineWidth = 6;
  context.lineJoin = 'round';
  context.strokeStyle = INK;
  context.stroke();
  context.fillStyle = fill;
  context.fill();
}

function pole(context: CanvasRenderingContext2D, x: number, top: number, bottom: number): void {
  shape(context, [[x - 3, top], [x + 3, top], [x + 3, bottom], [x - 3, bottom]], '#8a5a34');
}

/** Planted spears: the mark of a village that hands over fighters. */
function spears(context: CanvasRenderingContext2D, cloth: string): void {
  for (const [x, top] of [[158, 232], [184, 218], [210, 236]] as const) {
    pole(context, x, top + 18, 326);
    shape(context, [[x, top - 8], [x + 10, top + 16], [x, top + 24], [x - 10, top + 16]], '#dfe6ec');
    shape(context, [[x + 4, top + 28], [x + 24, top + 36], [x + 4, top + 46]], cloth);
  }
}

/** Violet spirit lanterns flank the Tengui temple. */
function lanterns(context: CanvasRenderingContext2D): void {
  for (const x of [130, 230]) {
    shape(context, [[x - 6, 300], [x + 6, 300], [x + 9, 328], [x - 9, 328]], '#8f9aa6');
    shape(context, [[x - 13, 300], [x + 13, 300], [x, 288]], '#6d7884');
    shape(context, [[x, 258], [x + 10, 276], [x, 288], [x - 10, 276]], '#d9b8ff');
  }
}

interface RaceArt {
  /** Painted before the pack pieces. */
  behind?: (kit: Kit, team: string) => void;
  /** Painted over them. */
  front: (kit: Kit, team: string) => void;
}

const RACE_ART: Partial<Record<`${Race}-${VillageChoice}`, RaceArt>> = {
  'raffitz-colonize': { front: excavation },
  'raffitz-ally': { front: den },
  'tengui-colonize': { front: ({ context }) => lanterns(context) },
  'puggnas-colonize': { front: commandPost },
  'puggnas-ally': { front: vassalBanners },
};

function banner(context: CanvasRenderingContext2D, look: VillageLook, onArt: () => void): void {
  if (look.owner === 'neutral') return;
  const x = 306;
  pole(context, x, 20, 250);
  shape(context, [[x - 40, 30], [x + 40, 30], [x + 40, 120], [x, 100], [x - 40, 120]],
    look.race ? RACE_BANNER[look.race] : TEAM_BANNER[look.owner]);
  shape(context, [[x - 46, 22], [x + 46, 22], [x + 46, 34], [x - 46, 34]], TEAM_BANNER[look.owner]);
  if (!look.choice) {
    // Taken and still waiting for the choice.
    context.font = 'bold 62px sans-serif';
    context.textAlign = 'center';
    context.lineWidth = 8;
    context.strokeStyle = INK;
    context.strokeText('?', x, 90);
    context.fillStyle = '#fff3c4';
    context.fillText('?', x, 90);
    return;
  }
  if (!look.race) return;
  const emblem = new Image();
  emblem.onload = () => {
    context.drawImage(emblem, x - 32, 36, 64, 64);
    onArt();
  };
  const svg = RACE_EMBLEMS[look.race].replace('<svg ', '<svg width="128" height="128" ');
  emblem.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Pixels of a crop of a pack piece, used as a material. */
function sample(scene: Phaser.Scene, key: string, [sx, sy, width, height]: Crop): Sample {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(scene.textures.get(key).getSourceImage() as HTMLImageElement, sx, sy, width, height, 0, 0, width, height);
  return { data: context.getImageData(0, 0, width, height).data, width, height };
}

export function villagePiecesReady(scene: Phaser.Scene, team: 'blue' | 'red'): boolean {
  return (Object.keys({ ...BUILDING_PIECES, ...PROP_PIECES }) as VillagePiece[])
    .every((piece) => scene.textures.exists(pieceKey(piece, team)));
}

/** Wood samples come from House3. */
export function villageKit(scene: Phaser.Scene, context: CanvasRenderingContext2D, team: 'blue' | 'red'): Kit {
  const house = pieceKey('house3', team);
  const grain = sample(scene, house, [101, 131, 7, 28]);
  const planks = tiled(sample(scene, house, [43, 149, 44, 9]), [151, 117, 62]);
  return {
    context,
    stamp: (piece, x, y, crop) => {
      const key = pieceKey(piece, team);
      const source = crop
        ? { image: scene.textures.get(key).getSourceImage() as HTMLImageElement, sx: crop[0], sy: crop[1], width: crop[2], height: crop[3] }
        : trimmed(scene, key);
      context.drawImage(source.image, source.sx, source.sy, source.width, source.height,
        Math.round(x - source.width / 2), Math.round(y - source.height), source.width, source.height);
    },
    timber: (a, b, width, tip) => paint(context, strip(a, b, width, tip), grainAlong(grain, a, b, width)),
    planks: (points) => paint(context, points, planks),
  };
}

/**
 * The texture for a village in this state, painted the first time it is asked for. Without the
 * pack it falls back to the plain building key, which the scene already knows how to miss.
 */
export function villageTexture(scene: Phaser.Scene, look: VillageLook): string {
  const key = villageTextureKey(look);
  if (scene.textures.exists(key)) return key;
  const team = look.owner === 'red' ? 'red' : 'blue';
  const placements = villagePlacements(look);
  const needed = [...placements.map(({ piece }) => piece), ...(Object.keys(PROP_PIECES) as VillagePiece[])];
  if (needed.some((piece) => !scene.textures.exists(pieceKey(piece, team)))) {
    return buildingKey(look.owner, 'village');
  }
  const canvas = document.createElement('canvas');
  canvas.width = VILLAGE_CANVAS.width;
  canvas.height = VILLAGE_CANVAS.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingEnabled = false;
  const flies = look.owner !== 'neutral';
  const texture = scene.textures.addCanvas(key, canvas);
  if (!texture) return buildingKey(look.owner, 'village');
  // The flag stands behind the front houses and in front of nothing else.
  if (flies) banner(context, look, () => texture.refresh());
  const trim: RaceArt | null = look.owner !== 'neutral' && look.choice && look.race
    ? RACE_ART[`${look.race}-${look.choice}`] ?? null : null;
  const kit = trim ? villageKit(scene, context, team) : null;
  if (kit) trim?.behind?.(kit, TEAM_BANNER[team]);
  for (const { piece, x, y, scale = 1 } of placements) {
    const source = trimmed(scene, pieceKey(piece, team));
    const width = source.width * scale;
    const height = source.height * scale;
    context.drawImage(source.image, source.sx, source.sy, source.width, source.height,
      Math.round(x - width / 2), Math.round(y - height), width, height);
  }
  if (kit) trim?.front(kit, TEAM_BANNER[team]);
  // Raffitz fence themselves in with their own crooked stakes; the others plant spears.
  // Puggnas bring their own, in the pack's style.
  if (look.owner !== 'neutral' && look.choice === 'ally' && look.race !== 'raffitz' && look.race !== 'puggnas') {
    spears(context, look.race ? RACE_BANNER[look.race] : TEAM_BANNER[look.owner]);
  }
  if (look.owner === 'neutral') {
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    weather(image.data);
    context.putImageData(image, 0, 0);
  }
  texture.refresh();
  return key;
}
