import type { AIStrategy } from '../core/ai/AIStrategy';
import { DEFAULT_CHAMPION_TUNING, IA02_FLOORS } from '../core/ai/champion';
import type { CompositionFloors, FabioTuning } from '../core/ai/FabioController';
import { sanitizeFabio } from '../training/fabio/genome';
import { profileById, PROFILES, withinProfile, type Profile } from '../training/fabio/profiles';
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

/** Cache key and file name of the champion written by `npm run train -- --ia02` (the game copy). */
export const IA02_KEY = 'ia-02';

export { IA02_FLOORS };

export interface Ia02Champion {
  version: number;
  generation: number;
  tuning: FabioTuning;
  floors: CompositionFloors;
  platoons: boolean;
  /** False when `public/ia-02.json` was missing or unreadable and the built-in champion stands in. */
  fromFile: boolean;
}

const FLOOR_KINDS = ['shieldbearer', 'archer', 'knight', 'scout', 'soldier'] as const;

/** Keeps only known kinds with a sensible whole number; anything else falls back to the trainings' floors. */
function sanitizeFloors(value: unknown): CompositionFloors {
  if (typeof value !== 'object' || value === null) return { ...IA02_FLOORS };
  const floors: CompositionFloors = {};
  for (const kind of FLOOR_KINDS) {
    const n = Number((value as Record<string, unknown>)[kind]);
    if (Number.isFinite(n) && n > 0) floors[kind] = Math.min(12, Math.floor(n));
  }
  return floors;
}

/**
 * The file written by `npm run train -- --ia02`: `{ version, generation, tuning, floors?, platoons? }`.
 * Without a readable file the built-in champion plays, with the floors and platoons it was trained with.
 */
export function readIa02Champion(text: unknown): Ia02Champion {
  let data: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(String(text));
    if (typeof parsed === 'object' && parsed !== null) data = parsed as Record<string, unknown>;
  } catch {
    data = null;
  }
  const tuning = data && typeof data.tuning === 'object' && data.tuning !== null ? data.tuning : null;
  if (!data || !tuning) {
    return { version: 0, generation: 0, tuning: sanitizeFabio(DEFAULT_CHAMPION_TUNING), floors: { ...IA02_FLOORS }, platoons: true, fromFile: false };
  }
  return {
    version: Number(data.version) || 0,
    generation: Number(data.generation) || 0,
    tuning: sanitizeFabio(tuning),
    floors: 'floors' in data ? sanitizeFloors(data.floors) : { ...IA02_FLOORS },
    platoons: typeof data.platoons === 'boolean' ? data.platoons : true,
    fromFile: true,
  };
}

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

/** Cache key and file name of the profiles written by `npm run train -- --liga`. */
export const LEAGUE_KEY = 'liga';

/** `?ia=lider`, `?ia=liga-fabio` or `?ia=economista|muralha|cacador`. `?ia=fabio` stays the original. */
export const wantedProfile = (search: string): string | null => {
  const params = new URLSearchParams(search);
  const ia = params.get('ia');
  if (!ia || params.has('noai')) return null;
  if (ia === 'liga-fabio') return 'fabio';
  return ia === 'lider' || (ia !== 'fabio' && profileById(ia)) ? ia : null;
};

/** The chosen profile as trained; without a league file, its starting point. */
export function readLeagueOpponent(wanted: string, text: unknown): { profile: Profile; tuning: FabioTuning; generation: number | null } {
  let data: { leader?: unknown; generation?: unknown; profiles?: Record<string, unknown> } | null = null;
  try {
    data = JSON.parse(String(text));
  } catch {
    data = null;
  }
  const trained = typeof data?.profiles === 'object' && data.profiles !== null ? data : null;
  const id = wanted === 'lider' ? String(trained?.leader ?? 'fabio') : wanted;
  const profile = profileById(id) ?? PROFILES[0];
  const saved = trained?.profiles?.[profile.id];
  return saved
    ? { profile, tuning: withinProfile(profile, sanitizeFabio(saved)), generation: Number(trained.generation) || 0 }
    : { profile, tuning: { ...profile.start }, generation: null };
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
