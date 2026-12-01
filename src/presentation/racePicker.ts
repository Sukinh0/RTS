import { parseRace, RACE_CONFIG, RACE_NAMES, RACES, type Race } from '../core/races/races';

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

export interface RaceSheet {
  motto: string;
  bonus: string;
  /** Unique unit: its name, what it does and the HUD art it borrows. */
  unit: { kind: 'ambusher' | 'hypnotist' | 'strategist'; name: string; text: string };
  villages: string;
}

/** What the player compares before choosing; percentages come from config/races.v1.json. */
export const RACE_SHEETS: Record<Race, RaceSheet> = {
  raffitz: {
    motto: 'Economia',
    bonus: `Mineram e coletam ${percent(RACE_CONFIG.raffitz.economyMultiplier - 1)} mais rápido.`,
    unit: { kind: 'ambusher', name: 'Emboscador', text: 'Parado, se esconde; o primeiro golpe dá dano dobrado.' },
    villages: 'Escavação rende mais; Bando entrega mais tropas.',
  },
  tengui: {
    motto: 'Elite',
    bonus: `Tropas com ${percent(RACE_CONFIG.tengui.hpMultiplier - 1)} mais vida e `
      + `${percent(RACE_CONFIG.tengui.costMultiplier - 1)} mais caras.`,
    unit: { kind: 'hypnotist', name: 'Hipnotizador', text: 'Não ataca; toma um inimigo para sempre.' },
    villages: 'Santuário cura em área, sem renda; Discípulos são poucos e fortes.',
  },
  puggnas: {
    motto: 'Território',
    bonus: `Construções ${percent(1 - RACE_CONFIG.puggnas.buildingCostMultiplier)} mais baratas e com `
      + `${percent(RACE_CONFIG.puggnas.buildingVisionMultiplier - 1)} mais visão.`,
    unit: { kind: 'strategist', name: 'Estrategista', text: 'Não ataca; aliados próximos atacam mais rápido.' },
    villages: 'Tributo rende mais ouro; Vassalos enxergam mais longe.',
  },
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
  const add = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  };
  add(card, 'h1', 'race-title', 'Escolha sua raça');
  add(card, 'p', 'race-hint', 'A escolha vale para a partida inteira.');
  const list = add(card, 'div', 'race-list');
  const option = (parent: HTMLElement, race: Race | null, className: string) => {
    const button = add(parent, 'button', className);
    button.type = 'button';
    button.id = `btn-race-${race ?? 'none'}`;
    button.addEventListener('click', () => {
      overlay.remove();
      onPick(race);
    });
    return button;
  };
  // Spans only: a button may not hold block elements.
  for (const race of RACES) {
    const sheet = RACE_SHEETS[race];
    const button = option(list, race, 'race-option');
    button.dataset.race = race;
    const banner = add(button, 'span', 'race-banner');
    add(banner, 'strong', 'race-name', RACE_NAMES[race]);
    add(banner, 'span', 'race-motto', sheet.motto);
    const portrait = add(button, 'span', 'race-portrait');
    portrait.setAttribute('aria-hidden', 'true');
    portrait.dataset.glyph = RACE_NAMES[race].charAt(0);
    // hudArt.ts publishes this variable when the pack is installed.
    portrait.style.setProperty('--art', `var(--art-blue-${sheet.unit.kind})`);
    for (const [heading, text] of [
      ['Bônus', sheet.bonus],
      [`Unidade única: ${sheet.unit.name}`, sheet.unit.text],
      ['Vilas', sheet.villages],
    ]) {
      const block = add(button, 'span', 'race-block');
      add(block, 'span', 'race-heading', heading);
      add(block, 'span', 'race-text', text);
    }
    add(button, 'span', 'race-choose', `Jogar de ${RACE_NAMES[race]}`);
  }
  option(card, null, 'race-none').textContent = 'Jogar sem raça (o jogo como era antes)';
  overlay.append(card);
  document.body.append(overlay);
  return () => overlay.remove();
}
