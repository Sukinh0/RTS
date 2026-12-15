import type { MatchSnapshot } from '../core/net/room';
import { wantedRoom } from './versus';

/** The last online match of this device, kept so it can be taken up again after the game is closed. */
export interface SavedMatch extends MatchSnapshot {
  code: string;
  side: 'blue' | 'red';
  map: string;
  savedAt: number;
}

const KEY = 'ermalem-partida';
const KEPT_MS = 12 * 60 * 60 * 1000;

export function loadMatch(now = Date.now()): SavedMatch | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedMatch | null;
    if (!saved || !wantedRoom(`?sala=${saved.code}`) || now - saved.savedAt > KEPT_MS) return null;
    return saved;
  } catch {
    return null;
  }
}

export function storeMatch(match: SavedMatch): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(match));
  } catch { /* without storage the match only lasts as long as one of the pages */ }
}

export function forgetMatch(code: string): void {
  try {
    if (loadMatch()?.code === code) localStorage.removeItem(KEY);
  } catch { /* nothing kept, nothing to forget */ }
}
