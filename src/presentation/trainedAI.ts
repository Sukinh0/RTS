import type { AIStrategy } from '../core/ai/AIStrategy';
import type { FabioTuning } from '../core/ai/FabioController';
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

/** `?ia=ia02`: the opponent plays the IA 0.2 champion, with platoons and the troop floors it was trained with. */
export const wantsIa02 = (search: string): boolean => {
  const params = new URLSearchParams(search);
  return params.get('ia') === 'ia02' && !params.has('noai');
};

/** The troop minimums the IA 0.2 trainings use (shieldbearers, archers, knights). */
export const IA02_FLOORS = { shieldbearer: 3, archer: 4, knight: 2 } as const;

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
