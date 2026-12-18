import { tr } from '../i18n';

/**
 * The quick tutorial offered after "Jogar" and before the race choice, in games against the
 * computer only (rooms never go through the title screen). Presentation only: a few cards of text,
 * nothing here touches the match.
 */

/** One picture in a card: a game icon, a key, a mouse or a tap, with a word or two beneath. */
export interface TutorialTile {
  /** Name of the `--art-*` icon published by hudArt.ts, with a glyph for when there is no pack. */
  art?: string;
  glyph?: string;
  /** How many copies of the icon to draw side by side (a platoon). */
  count?: number;
  key?: string;
  mouse?: 'left' | 'right' | 'wheel';
  /** A dashed selection box, for dragging over the troops. */
  box?: boolean;
  /** A finger on the screen, for phones. */
  tap?: string;
  label: string;
}

export type TutorialItem = TutorialTile | 'arrow' | 'versus';

const STORAGE_KEY = 'rts-tutorial-skip';

export function tutorialSkipped(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

export function rememberSkip(): void {
  // Only this browser can be remembered; storage can also be blocked, and then the question comes back.
  try { window.localStorage.setItem(STORAGE_KEY, '1'); } catch { /* nothing to keep */ }
}

/**
 * `?tutorial=1` always asks and `?tutorial=0` never does. Otherwise it asks unless the player chose
 * not to see it again; automated browser runs are left alone so they reach the race choice.
 */
export function shouldOfferTutorial(search: string, automated: boolean, skipped: boolean): boolean {
  const flag = new URLSearchParams(search).get('tutorial');
  if (flag === '1') return true;
  if (flag === '0') return false;
  return !automated && !skipped;
}

const INVITE_PICTURES: TutorialItem[] = [
  { art: 'blue-worker', glyph: '☺', label: '' }, { art: 'blue-soldier', glyph: '⚔', label: '' }, { art: 'blue-archer', glyph: '➶', label: '' },
  'versus', { art: 'red-soldier', glyph: '⚔', label: '' }, { art: 'red-base', glyph: '♜', label: '' },
];

function span(className: string, text = ''): HTMLSpanElement {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

/** One picture of a card. Everything here is decoration for the eye; the label says it in words. */
export function itemElement(item: TutorialItem): HTMLElement {
  if (item === 'arrow') return span('tutorial-arrow', '➜');
  if (item === 'versus') return span('tutorial-versus', '⚔');
  const tile = span('tutorial-tile');
  const picture = span('tutorial-picture');
  picture.setAttribute('aria-hidden', 'true');
  if (item.art) {
    for (let copy = 0; copy < (item.count ?? 1); copy += 1) {
      const icon = span('tutorial-art');
      icon.dataset.glyph = item.glyph ?? '';
      icon.style.setProperty('--art', `var(--art-${item.art})`);
      picture.append(icon);
    }
    if (item.count && item.count > 1) picture.classList.add('is-group');
  } else if (item.mouse) {
    const mouse = span('tutorial-mouse');
    mouse.dataset.button = item.mouse;
    picture.append(mouse);
  } else if (item.box) {
    picture.append(span('tutorial-box'));
  } else if (item.tap) {
    picture.append(span('tutorial-tap', item.tap));
  } else if (item.key) {
    picture.append(span('tutorial-key', item.key));
  }
  if (item.key && (item.art || item.mouse || item.tap)) picture.append(span('tutorial-key tutorial-key-small', item.key));
  tile.append(picture);
  if (item.label) tile.append(span('tutorial-label', item.label));
  return tile;
}

/** Covers the match with the invitation, then the cards; `onDone` runs when the player moves on. */
export function openTutorial(onDone: (practice: boolean) => void, onBack?: () => void): () => void {
  const overlay = document.createElement('section');
  overlay.id = 'tutorial';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tr('Breve tutorial', 'Quick tutorial'));
  const card = document.createElement('div');
  card.className = 'tutorial-card';
  overlay.append(card);

  const add = <K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  };
  const button = (parent: HTMLElement, id: string, text: string, className: string, onClick: () => void) => {
    const element = add(parent, 'button', className, text);
    element.type = 'button';
    element.id = id;
    element.addEventListener('click', onClick);
    return element;
  };
  const finish = (practice: boolean) => {
    overlay.remove();
    onDone(practice);
  };

  let dontShow = false;

  const invite = () => {
    card.replaceChildren();
    add(card, 'h1', 'tutorial-title', tr('Você deseja um breve tutorial?', 'Would you like a quick tutorial?'));
    const strip = add(card, 'div', 'tutorial-row tutorial-strip');
    for (const item of INVITE_PICTURES) strip.append(itemElement(item));
    add(card, 'p', 'tutorial-caption', tr('Uma partida rápida e guiada: você aprende jogando, sem inimigo atacando.', 'A short guided match: you learn by playing, with no enemy attacking.'));
    const actions = add(card, 'div', 'tutorial-actions');
    const yes = button(actions, 'btn-tutorial-yes', tr('Sim, mostrar', 'Yes, show me'), 'tutorial-button tutorial-primary', () => {
      if (dontShow) rememberSkip();
      finish(true);
    });
    button(actions, 'btn-tutorial-no', tr('Não, já sei jogar', 'No, I know how to play'), 'tutorial-button', () => {
      if (dontShow) rememberSkip();
      finish(false);
    });
    const label = add(card, 'label', 'tutorial-skip');
    const box = add(label, 'input', '');
    box.type = 'checkbox';
    box.id = 'tutorial-skip';
    box.checked = dontShow;
    box.addEventListener('change', () => { dontShow = box.checked; });
    add(label, 'span', '', tr('Não mostrar novamente', 'Do not show again'));
    if (onBack) {
      button(card, 'btn-tutorial-back', tr('← Menu', '← Menu'), 'tutorial-link', () => {
        overlay.remove();
        onBack();
      });
    }
    yes.focus();
  };

  invite();
  document.body.append(overlay);
  return () => overlay.remove();
}
