import type { Race } from '../core/races/races';

/**
 * Pele de raça: repinta, quando o jogo carrega, as construções e as tropas comuns de quem joga com
 * uma raça. Nenhum PNG derivado é gravado ou versionado (licença do Tiny Swords): só este código.
 *
 * A regra preserva o time. Só mudam os pixels quase cinzentos do pacote (pedra, ferro, aço, cal),
 * que viram a rampa de cores da raça; o telhado, a roupa e a bandeira (saturados, na cor do time),
 * a madeira, a pele e o contorno azul-escuro de 3 px ficam como estão. Assim o desenho continua
 * sendo Tiny Swords, e a raça se lê pelo material e o time pela cor.
 */
type RGB = readonly [number, number, number];

export interface RaceSkin {
  /** Rampa do escuro ao claro, aplicada à luminância dos pixels neutros. */
  ramp: readonly RGB[];
  /** Abaixo desta saturação o pixel conta como neutro (pedra, aço). */
  neutralBelow: number;
}

/** Raffitz: sucata e fuligem. Tons de cobre queimado, ferrugem e cinza de piche. */
export const RAFFITZ_SKIN: RaceSkin = {
  ramp: [[32, 22, 18], [74, 42, 26], [128, 68, 34], [176, 104, 52], [222, 160, 96], [250, 226, 176]],
  neutralBelow: 0.2,
};

/** Só os Raffitz têm pele por enquanto; as outras raças entram uma de cada vez. */
export const RACE_SKINS: Partial<Record<Race, RaceSkin>> = { raffitz: RAFFITZ_SKIN };

export const skinOf = (race: Race | null): RaceSkin | null => (race ? RACE_SKINS[race] ?? null : null);

/** Construções e unidades comuns que recebem a pele; únicas, construtor e vilas têm arte própria. */
export const SKINNED_BUILDINGS = ['base', 'house', 'barracks', 'tower'] as const;

function sample(ramp: readonly RGB[], t: number): RGB {
  const scaled = Math.min(Math.max(t, 0), 1) * (ramp.length - 1);
  const low = Math.floor(scaled);
  const high = Math.min(low + 1, ramp.length - 1);
  const mix = scaled - low;
  return [0, 1, 2].map((channel) => Math.round(ramp[low][channel] + (ramp[high][channel] - ramp[low][channel]) * mix)) as unknown as RGB;
}

/** Repinta, no lugar, os pixels opacos e neutros de um buffer RGBA. Devolve quantos mudaram. */
export function skinPixels(data: Uint8ClampedArray, skin: RaceSkin): number {
  let changed = 0;
  for (let at = 0; at + 3 < data.length; at += 4) {
    if (data[at + 3] !== 255) continue;
    const r = data[at]; const g = data[at + 1]; const b = data[at + 2];
    const high = Math.max(r, g, b);
    const low = Math.min(r, g, b);
    if (high === 0 || (high - low) / high >= skin.neutralBelow) continue;
    const [nr, ng, nb] = sample(skin.ramp, (0.299 * r + 0.587 * g + 0.114 * b) / 255);
    data[at] = nr; data[at + 1] = ng; data[at + 2] = nb;
    changed += 1;
  }
  return changed;
}

/** Cópia repintada de uma imagem inteira (folha de unidade ou prédio). */
export function skinnedCanvas(source: CanvasImageSource & { width: number; height: number }, skin: RaceSkin): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  skinPixels(image.data, skin);
  context.putImageData(image, 0, 0);
  return canvas;
}

export const skinKey = (baseKey: string, race: Race): string => `${baseKey}-skin-${race}`;
