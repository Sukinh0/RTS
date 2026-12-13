import { raceEmblem } from './raceEmblems';
import { parseRace, RACE_CONFIG, RACE_NAMES, RACES, type Race } from '../core/races/races';

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

export interface RaceSheet {
  /** Epithet from the lore compendium. */
  epithet: string;
  /** The race bonus as figures, each beside an icon of the pack. */
  stats: { icon: string; glyph: string; value: string; label: string }[];
  unit: { kind: 'ambusher' | 'hypnotist' | 'strategist'; name: string; text: string };
  /** What a village gives: the colonised name and the allied name. */
  villages: { name: string; text: string }[];
}

const signed = (ratio: number) => `${ratio >= 0 ? '+' : '−'}${percent(Math.abs(ratio))}`;

/** What the player compares before choosing; percentages come from config/races.v1.json. */
export const RACE_SHEETS: Record<Race, RaceSheet> = {
  raffitz: {
    epithet: 'Herdeiros da sobrevivência',
    stats: [{ icon: 'gold', glyph: '✦', value: signed(RACE_CONFIG.raffitz.economyMultiplier - 1), label: 'coleta e mina' }],
    unit: { kind: 'ambusher', name: 'Emboscador', text: 'Se esconde e golpeia em dobro' },
    villages: [{ name: 'Escavação', text: 'mais renda' }, { name: 'Bando', text: 'mais tropas' }],
  },
  tengui: {
    epithet: 'Exilados da paz',
    stats: [
      { icon: 'shield', glyph: '♥', value: signed(RACE_CONFIG.tengui.hpMultiplier - 1), label: 'vida das tropas' },
      { icon: 'gold', glyph: '✦', value: signed(RACE_CONFIG.tengui.costMultiplier - 1), label: 'custo das tropas' },
    ],
    unit: { kind: 'hypnotist', name: 'Hipnotizador', text: 'Toma um inimigo para sempre' },
    villages: [{ name: 'Santuário', text: 'cura em área' }, { name: 'Discípulos', text: 'poucos e fortes' }],
  },
  puggnas: {
    epithet: 'Arquitetos da guerra',
    stats: [
      { icon: 'hammer', glyph: '⚒', value: signed(RACE_CONFIG.puggnas.buildingCostMultiplier - 1), label: 'custo das obras' },
      { icon: 'info', glyph: '◉', value: signed(RACE_CONFIG.puggnas.buildingVisionMultiplier - 1), label: 'visão das obras' },
    ],
    unit: { kind: 'strategist', name: 'Estrategista', text: 'Aliados próximos atacam mais rápido' },
    villages: [{ name: 'Tributo', text: 'mais ouro' }, { name: 'Vassalos', text: 'veem mais longe' }],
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
export function openRacePicker(onPick: (race: Race | null) => void, onBack?: () => void): () => void {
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
      // On a phone the first tap on a race only selects it; the confirm button starts the match.
      if (twoSteps && race) select(race, button);
      else pick(race);
    });
    return button;
  };
  const twoSteps = window.matchMedia?.('(pointer: coarse) and (max-height: 520px)').matches ?? false;
  const pick = (race: Race | null) => {
    overlay.remove();
    onPick(race);
  };
  // Spans only: a button may not hold block elements.
  for (const race of RACES) {
    const sheet = RACE_SHEETS[race];
    const button = option(list, race, 'race-option');
    button.dataset.race = race;
    const banner = add(button, 'span', 'race-banner');
    banner.append(raceEmblem(race));
    add(banner, 'strong', 'race-name', RACE_NAMES[race]);
    add(banner, 'span', 'race-motto', sheet.epithet);
    const stats = add(button, 'span', 'race-stats');
    for (const stat of sheet.stats) {
      const item = add(stats, 'span', 'race-stat');
      const icon = add(item, 'span', 'race-icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.dataset.glyph = stat.glyph;
      icon.style.setProperty('--art', `var(--art-${stat.icon})`);
      add(item, 'strong', 'race-value', stat.value);
      add(item, 'span', 'race-label', stat.label);
    }
    const unit = add(button, 'span', 'race-unit');
    const portrait = add(unit, 'span', 'race-icon race-portrait');
    portrait.setAttribute('aria-hidden', 'true');
    portrait.dataset.glyph = sheet.unit.name.charAt(0);
    // hudArt.ts publishes this variable when the pack is installed.
    portrait.style.setProperty('--art', `var(--art-blue-${sheet.unit.kind})`);
    const about = add(unit, 'span', 'race-unit-text');
    add(about, 'span', 'race-heading', sheet.unit.name);
    add(about, 'span', 'race-text', sheet.unit.text);
    const villages = add(button, 'span', 'race-villages');
    for (const village of sheet.villages) {
      const chip = add(villages, 'span', 'race-chip');
      add(chip, 'strong', 'race-chip-name', village.name);
      add(chip, 'span', 'race-chip-text', village.text);
    }
    add(button, 'span', 'race-choose', `Jogar de ${RACE_NAMES[race]}`);
  }
  const detail = twoSteps ? add(card, 'div', 'race-detail') : null;
  if (detail) {
    detail.setAttribute('aria-live', 'polite');
    detail.textContent = 'Toque numa raça para ver os detalhes.';
  }
  const footer = add(card, 'div', 'race-footer');
  if (onBack) {
    const back = add(footer, 'button', 'race-none', '← Menu');
    back.type = 'button';
    back.id = 'btn-race-back';
    back.addEventListener('click', () => {
      overlay.remove();
      onBack();
    });
  }
  option(footer, null, 'race-none').textContent = 'Jogar sem raça (o jogo como era antes)';
  let selected: Race | null = null;
  const confirm = twoSteps ? add(footer, 'button', 'race-confirm', 'Escolha uma raça') : null;
  if (confirm) {
    confirm.type = 'button';
    confirm.id = 'btn-race-confirm';
    confirm.disabled = true;
    confirm.addEventListener('click', () => { if (selected) pick(selected); });
  }
  function select(race: Race, button: HTMLButtonElement) {
    selected = race;
    for (const other of Array.from(list.children)) other.setAttribute('aria-pressed', String(other === button));
    if (!detail || !confirm) return;
    detail.dataset.race = race;
    // The full sheet of the selected race, copied from its card.
    detail.replaceChildren(...['.race-motto', '.race-stats', '.race-unit', '.race-villages']
      .map((part) => button.querySelector(part)!.cloneNode(true)));
    confirm.disabled = false;
    confirm.textContent = `Jogar como ${RACE_NAMES[race]}`;
  }
  overlay.append(card);
  document.body.append(overlay);
  return () => overlay.remove();
}
