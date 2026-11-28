import type { AIStrategy } from '../core/ai/AIStrategy';
import type { FabioTuning } from '../core/ai/FabioController';
import { sanitizeFabio } from '../training/fabio/genome';
import { sanitizeStrategy } from '../training/genome';

/** Cache key and file name (in public/) of the champion written by `npm run train`. */
export const TRAINED_AI_KEY = 'ia-treinada';

export const wantsTrainedAI = (search: string): boolean => {
  const params = new URLSearchParams(search);
  return params.get('ia') === 'treinada' && !params.has('noai');
};

/** `?ia=fabio`: the scripted opponent built from the player's own habits. */
export const wantsFabio = (search: string): boolean => {
  const params = new URLSearchParams(search);
  return params.get('ia') === 'fabio' && !params.has('noai');
};

/** Cache key and file name of the champion written by `npm run train -- --fabio`. */
export const TRAINED_FABIO_KEY = 'fabio-treinado';

export const wantsTrainedFabio = (search: string): boolean => {
  const params = new URLSearchParams(search);
  return params.get('ia') === 'fabio-treinado' && !params.has('noai');
};

export function readFabioChampion(text: unknown): { version: number; generation: number; tuning: FabioTuning } | null {
  let data: unknown;
  try {
    data = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { version, generation, tuning } = data as Record<string, unknown>;
  if (typeof tuning !== 'object' || tuning === null) return null;
  return { version: Number(version) || 0, generation: Number(generation) || 0, tuning: sanitizeFabio(tuning) };
}

export interface Champion { version: number; generation: number; strategy: AIStrategy }

/** A missing file may come back as the page's own HTML, so anything unreadable means "no champion". */
export function readChampion(text: unknown): Champion | null {
  let data: unknown;
  try {
    data = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { version, generation, strategy } = data as Record<string, unknown>;
  if (typeof strategy !== 'object' || strategy === null) return null;
  return { version: Number(version) || 0, generation: Number(generation) || 0, strategy: sanitizeStrategy(strategy) };
}
