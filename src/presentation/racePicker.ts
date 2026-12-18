import { tr } from '../i18n';
import { DIFFICULTIES, difficultyLabel, type Difficulty } from './difficulty';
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
    epithet: tr('Herdeiros da sobrevivência', 'Heirs of survival'),
    stats: [{ icon: 'gold', glyph: '✦', value: signed(RACE_CONFIG.raffitz.economyMultiplier - 1), label: tr('coleta e mina', 'gathering and mining') }],
    unit: { kind: 'ambusher', name: tr('Emboscador', 'Ambusher'), text: tr('Se esconde e golpeia em dobro', 'Hides and strikes for double') },
    villages: [{ name: tr('Escavação', 'Excavation'), text: tr('mais renda', 'more income') }, { name: tr('Bando', 'Gang'), text: tr('mais tropas', 'more troops') }],
  },
  tengui: {
    epithet: tr('Exilados da paz', 'Exiles of peace'),
    stats: [
      { icon: 'shield', glyph: '♥', value: signed(RACE_CONFIG.tengui.hpMultiplier - 1), label: tr('vida das tropas', 'troop health') },
      { icon: 'gold', glyph: '✦', value: signed(RACE_CONFIG.tengui.costMultiplier - 1), label: tr('custo das tropas', 'troop cost') },
    ],
    unit: { kind: 'hypnotist', name: tr('Hipnotizador', 'Hypnotist'), text: tr('Toma um inimigo para sempre', 'Takes an enemy for good') },
    villages: [{ name: tr('Santuário', 'Sanctuary'), text: tr('cura em área', 'area healing') }, { name: tr('Discípulos', 'Disciples'), text: tr('poucos e fortes', 'few and strong') }],
  },
  puggnas: {
    epithet: tr('Arquitetos da guerra', 'Architects of war'),
    stats: [
      { icon: 'hammer', glyph: '⚒', value: signed(RACE_CONFIG.puggnas.buildingCostMultiplier - 1), label: tr('custo das obras', 'building cost') },
      { icon: 'info', glyph: '◉', value: signed(RACE_CONFIG.puggnas.buildingVisionMultiplier - 1), label: tr('visão das obras', 'building vision') },
    ],
    unit: { kind: 'strategist', name: tr('Estrategista', 'Strategist'), text: tr('Aliados próximos atacam mais rápido', 'Nearby allies attack faster') },
    villages: [{ name: tr('Tributo', 'Tribute'), text: tr('mais ouro', 'more gold') }, { name: tr('Vassalos', 'Vassals'), text: tr('veem mais longe', 'see farther') }],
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
export function openRacePicker(
  onPick: (race: Race | null) => void,
  onBack?: () => void,
  /** Solo matches also choose how hard the computer plays; the caller saves and applies it. */
  difficulty?: { value: Difficulty; onChange: (level: Difficulty) => void },
): () => void {
  const overlay = document.createElement('section');
  overlay.id = 'race-picker';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tr('Escolha sua raça', 'Choose your race'));
  const card = document.createElement('div');
  card.className = 'race-card';
  const add = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  };
  add(card, 'h1', 'race-title', tr('Escolha sua raça', 'Choose your race'));
  add(card, 'p', 'race-hint', tr('A escolha vale para a partida inteira.', 'The choice lasts the whole match.'));
  if (difficulty) {
    const row = add(card, 'div', 'difficulty-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', tr('Dificuldade', 'Difficulty'));
    add(row, 'span', 'difficulty-title', tr('Dificuldade', 'Difficulty'));
    for (const level of DIFFICULTIES) {
      const info = difficultyLabel(level);
      const button = add(row, 'button', 'difficulty-option');
      button.type = 'button';
      button.id = `btn-difficulty-${level}`;
      button.dataset.difficulty = level;
      button.title = info.text;
      add(button, 'strong', 'difficulty-name', info.name);
      add(button, 'span', 'difficulty-text', info.text);
      button.setAttribute('aria-pressed', String(level === difficulty.value));
      button.addEventListener('click', () => {
        difficulty.onChange(level);
        for (const other of Array.from(row.querySelectorAll('.difficulty-option'))) {
          other.setAttribute('aria-pressed', String(other === button));
        }
      });
    }
  }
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
    add(button, 'span', 'race-choose', tr(`Jogar de ${RACE_NAMES[race]}`, `Play as ${RACE_NAMES[race]}`));
  }
  const detail = twoSteps ? add(card, 'div', 'race-detail') : null;
  if (detail) {
    detail.setAttribute('aria-live', 'polite');
    detail.textContent = tr('Toque numa raça para ver os detalhes.', 'Tap a race to see the details.');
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
  option(footer, null, 'race-none').textContent = tr('Jogar sem raça (o jogo como era antes)', 'Play without a race (the game as it was)');
  let selected: Race | null = null;
  const confirm = twoSteps ? add(footer, 'button', 'race-confirm', tr('Escolha uma raça', 'Choose a race')) : null;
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
    confirm.textContent = tr(`Jogar como ${RACE_NAMES[race]}`, `Play as ${RACE_NAMES[race]}`);
  }
  overlay.append(card);
  document.body.append(overlay);
  return () => overlay.remove();
}
