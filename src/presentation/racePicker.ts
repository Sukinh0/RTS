import { parseRace, RACE_NAMES, RACES, type Race } from '../core/races/races';

const SUMMARY: Record<Race, string> = {
  raffitz: 'Mineram e coletam 25% mais rápido.',
  tengui: 'Tropas com 20% mais vida e 20% mais caras.',
  puggnas: 'Construções 25% mais baratas e com 25% mais visão.',
};

/** `?raca=puggnas` picks at once; `?raca=nenhuma` plays without a race. */
export function wantedRace(search: string): Race | null | undefined {
  const value = new URLSearchParams(search).get('raca');
  return value === null ? undefined : parseRace(value);
}

/** The screen stays out of automated browser runs unless they ask for it with `?escolher`. */
export function shouldAskRace(search: string, automated: boolean): boolean {
  const params = new URLSearchParams(search);
  return !params.has('raca') && (params.has('escolher') || !automated);
}

/** Covers the match until the player picks a race. */
export function openRacePicker(onPick: (race: Race | null) => void): () => void {
  const overlay = document.createElement('section');
  overlay.id = 'race-picker';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Escolha sua raça');
  const card = document.createElement('div');
  card.className = 'race-card';
  const title = document.createElement('h1');
  title.textContent = 'Escolha sua raça';
  card.append(title);
  const option = (race: Race | null, name: string, text: string) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `btn-race-${race ?? 'none'}`;
    const label = document.createElement('strong');
    label.textContent = name;
    const detail = document.createElement('span');
    detail.textContent = text;
    button.append(label, detail);
    button.addEventListener('click', () => {
      overlay.remove();
      onPick(race);
    });
    card.append(button);
  };
  for (const race of RACES) option(race, RACE_NAMES[race], SUMMARY[race]);
  option(null, 'Sem raça', 'O jogo como era antes.');
  overlay.append(card);
  document.body.append(overlay);
  return () => overlay.remove();
}
