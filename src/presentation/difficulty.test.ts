import { describe, expect, it } from 'vitest';
import {
  DIFFICULTY_KEY, difficultyFromSearch, loadDifficulty, namesAnotherOpponent, offersDifficulty, parseDifficulty,
  resolveDifficulty, saveDifficulty, type DifficultyStorage,
} from './difficulty';

const memory = (initial: Record<string, string> = {}): DifficultyStorage & { data: Record<string, string> } => {
  const data = { ...initial };
  return { data, getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
};

describe('difficulty from the address', () => {
  it('reads ?dificuldade= and treats ?ia=ia02 as hard', () => {
    expect(difficultyFromSearch('?dificuldade=normal')).toBe('normal');
    expect(difficultyFromSearch('?ia=ia02')).toBe('hard');
    expect(difficultyFromSearch('?dificuldade=impossivel')).toBeNull();
    expect(difficultyFromSearch('')).toBeNull();
    expect(parseDifficulty('hard')).toBe('hard');
    expect(parseDifficulty(3)).toBeNull();
  });

  it('keeps every other ?ia= opponent out of the choice', () => {
    for (const ia of ['treinada', 'fabio', 'fabio-treinado', 'lider']) {
      expect(namesAnotherOpponent(`?ia=${ia}`)).toBe(true);
      expect(resolveDifficulty(`?ia=${ia}`, false, false, 'hard')).toBeNull();
    }
    expect(namesAnotherOpponent('?ia=ia02')).toBe(false);
  });
});

describe('remembering the choice', () => {
  it('starts on easy, keeps what was saved and ignores junk or a broken store', () => {
    const store = memory();
    expect(loadDifficulty(store)).toBe('easy');
    saveDifficulty('hard', store);
    expect(store.data[DIFFICULTY_KEY]).toBe('hard');
    expect(loadDifficulty(store)).toBe('hard');
    expect(loadDifficulty(memory({ [DIFFICULTY_KEY]: 'x' }))).toBe('easy');
    const broken: DifficultyStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadDifficulty(broken)).toBe('easy');
    expect(() => saveDifficulty('normal', broken)).not.toThrow();
    expect(loadDifficulty(null)).toBe('easy');
  });
});

describe('which level a match starts with', () => {
  it('offers the choice to people, not to rooms, ?noai or automated browsers', () => {
    expect(offersDifficulty('', false, false)).toBe(true);
    expect(offersDifficulty('', true, false)).toBe(false);
    expect(offersDifficulty('?escolher', true, false)).toBe(false);
    expect(offersDifficulty('?escolher&menu-dificuldade', true, false)).toBe(true);
    expect(offersDifficulty('', false, true)).toBe(false);
    expect(offersDifficulty('?noai', false, false)).toBe(false);
  });

  it('lets the address win over the stored choice', () => {
    expect(resolveDifficulty('?dificuldade=hard', false, false, 'easy')).toBe('hard');
    expect(resolveDifficulty('?ia=ia02', true, false, 'easy')).toBe('hard');
    expect(resolveDifficulty('', false, false, 'normal')).toBe('normal');
  });

  it('keeps the usual AI for automated runs that ask for nothing, and for rooms', () => {
    expect(resolveDifficulty('', true, false, 'hard')).toBeNull();
    expect(resolveDifficulty('?sala=abc', false, true, 'hard')).toBeNull();
    expect(resolveDifficulty('?noai', false, false, 'hard')).toBeNull();
  });
});
