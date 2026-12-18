import { tr } from '../i18n';

/** How hard the computer plays when you start a solo match. */
export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

export const DIFFICULTY_KEY = 'rts-difficulty';

/** What the player is told, and what each level really plays. */
export const difficultyLabel = (level: Difficulty): { name: string; text: string } => ({
  easy: { name: tr('Tranquila', 'Easy'), text: tr('A IA de sempre, boa para começar', 'The usual AI, good to start with') },
  normal: { name: tr('Normal', 'Normal'), text: tr('Joga como o Fabio: equilibrada', 'Plays like Fabio: balanced') },
  hard: { name: tr('Implacável', 'Relentless'), text: tr('A campeã do treino, com pelotões e todas as tropas', 'The training champion, with platoons and every troop') },
})[level];

export const parseDifficulty = (value: unknown): Difficulty | null =>
  typeof value === 'string' && (DIFFICULTIES as readonly string[]).includes(value) ? (value as Difficulty) : null;

/** The address decides first: `?dificuldade=hard`, or `?ia=ia02`, which is the hard level. */
export function difficultyFromSearch(search: string): Difficulty | null {
  const params = new URLSearchParams(search);
  const asked = parseDifficulty(params.get('dificuldade'));
  if (asked) return asked;
  return params.get('ia') === 'ia02' ? 'hard' : null;
}

/** Another opponent named in the address (`?ia=treinada`, `?ia=fabio`, ...) means no difficulty choice. */
export function namesAnotherOpponent(search: string): boolean {
  const params = new URLSearchParams(search);
  const ia = params.get('ia');
  return ia !== null && ia !== 'ia02';
}

export interface DifficultyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const browserStorage = (): DifficultyStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

/** The last level chosen on this browser; the first time, the usual AI. */
export function loadDifficulty(storage: DifficultyStorage | null = browserStorage()): Difficulty {
  try {
    return parseDifficulty(storage?.getItem(DIFFICULTY_KEY)) ?? 'easy';
  } catch {
    return 'easy';
  }
}

export function saveDifficulty(level: Difficulty, storage: DifficultyStorage | null = browserStorage()): void {
  try {
    storage?.setItem(DIFFICULTY_KEY, level);
  } catch {
    // Private mode or a full disk: the choice then lasts only for this match.
  }
}

/**
 * Whether a solo match offers the choice: not in a room, not with another opponent in the address,
 * not without a computer, and not under automated browsers unless `?menu-dificuldade` asks for it
 * (they keep the screens and flow the tests expect).
 */
export function offersDifficulty(search: string, automated: boolean, inRoom: boolean): boolean {
  const params = new URLSearchParams(search);
  if (inRoom || params.has('noai') || namesAnotherOpponent(search)) return false;
  // Automated runs only get the choice (and the extra row it adds to the race screen) when they ask for it.
  return !automated || params.has('menu-dificuldade');
}

/**
 * The level the match starts with: the address, else what the player picks (or picked last time).
 * An automated browser that asks for nothing gets null: the opponent stays the usual AI.
 */
export function resolveDifficulty(search: string, automated: boolean, inRoom: boolean, stored: Difficulty): Difficulty | null {
  if (inRoom || new URLSearchParams(search).has('noai') || namesAnotherOpponent(search)) return null;
  const fromAddress = difficultyFromSearch(search);
  if (fromAddress) return fromAddress;
  return offersDifficulty(search, automated, inRoom) ? stored : null;
}
