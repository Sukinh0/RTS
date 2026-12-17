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
  /** A finger on the screen, for phones. */
  tap?: string;
  label: string;
}

export type TutorialItem = TutorialTile | 'arrow' | 'versus';

export interface TutorialSlide {
  icon: string;
  glyph: string;
  title: string;
  /** Rows of pictures; the words are kept to a short caption. */
  rows: TutorialItem[][];
  caption: string;
}

const touch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/** Built on demand so the pictures follow the device: keys and mouse on a computer, taps on a phone. */
export function tutorialSlides(coarsePointer = touch()): TutorialSlide[] {
  const point: TutorialTile = coarsePointer
    ? { tap: '☝', label: tr('Toque', 'Tap') }
    : { mouse: 'right', label: tr('Botão direito', 'Right-click') };
  const pick: TutorialTile = coarsePointer
    ? { tap: '☝', label: tr('Toque', 'Tap') }
    : { mouse: 'left', label: tr('Clique', 'Click') };
  const withKey = (tile: TutorialTile, key: string): TutorialTile => (coarsePointer ? tile : { ...tile, key });
  return [
    {
      icon: 'red-base', glyph: '♜', title: tr('O objetivo', 'The goal'),
      rows: [[
        { art: 'blue-base', glyph: '♜', label: tr('Proteja a sua', 'Protect yours') },
        'versus',
        { art: 'red-base', glyph: '♜', label: tr('Destrua a inimiga', 'Destroy theirs') },
      ]],
      caption: tr('Quem derrubar a base do outro vence.', 'Whoever brings down the other base wins.'),
    },
    {
      icon: 'gold', glyph: '✦', title: tr('Coletar e construir', 'Gather and build'),
      rows: [
        [{ art: 'blue-worker', glyph: '☺', label: tr('Operário', 'Worker') }, 'arrow', point, 'arrow',
          { art: 'gold', glyph: '✦', label: tr('Ouro', 'Gold') }, { art: 'wood', glyph: '▰', label: tr('Madeira', 'Wood') },
          { art: 'stone', glyph: '◆', label: tr('Pedra', 'Stone') }],
        [{ art: 'blue-base', glyph: '♜', label: tr('Sua vila', 'Your village') }, 'arrow', pick, 'arrow',
          { art: 'blue-house', glyph: '⌂', label: tr('Casa: operários', 'House: workers') },
          { art: 'blue-barracks', glyph: '⚔', label: tr('Quartel: tropas', 'Barracks: troops') },
          { art: 'blue-tower', glyph: '♜', label: tr('Torre', 'Tower') }],
      ],
      caption: tr('Colete para ter recursos e construa para crescer.', 'Gather for resources and build to grow.'),
    },
    {
      icon: 'blue-soldier', glyph: '⚔', title: tr('Treinar tropas', 'Train troops'),
      rows: [
        [{ art: 'blue-barracks', glyph: '⚔', label: tr('Quartel', 'Barracks') }, 'arrow',
          { art: 'blue-soldier', glyph: '⚔', label: tr('Soldado', 'Soldier') },
          { art: 'blue-archer', glyph: '➶', label: tr('Arqueiro', 'Archer') },
          { art: 'blue-shieldbearer', glyph: '⛨', label: tr('Escudeiro', 'Shieldbearer') }],
        [{ art: 'blue-soldier', glyph: '⚔', count: 3, label: tr('Pelotão de 6 a 12', 'Platoon of 6 to 12') }, 'arrow',
          { art: 'rally', glyph: '⚑', label: tr('Sai da base com 6 ou mais', 'Leaves base with 6 or more') }],
      ],
      caption: tr('Tropas novas se juntam em pelotões sozinhas.', 'New troops join platoons by themselves.'),
    },
    {
      icon: 'shield', glyph: '☝', title: tr('Dar ordens', 'Give orders'),
      rows: coarsePointer
        ? [
          [{ art: 'blue-soldier', glyph: '⚔', label: tr('Tropas', 'Troops') }, 'arrow', { tap: '☝', label: tr('Toque na tropa', 'Tap a troop') }, 'arrow',
            { tap: '☝', label: tr('Toque no destino', 'Tap the destination') }],
          [{ tap: '✥', label: tr('Arraste: câmera', 'Drag: camera') }, { tap: '⤢', label: tr('Pinça: zoom', 'Pinch: zoom') },
            { art: 'blue-base', glyph: '▣', label: tr('Toque no minimapa', 'Tap the minimap') }],
        ]
        : [
          [{ mouse: 'left', label: tr('Selecionar', 'Select') }, { mouse: 'right', label: tr('Mover / atacar', 'Move / attack') },
            { key: 'A', label: tr('Ataque em movimento', 'Attack move') }],
          [{ key: 'WASD', label: tr('Câmera', 'Camera') }, { mouse: 'wheel', label: tr('Zoom', 'Zoom') }, { key: 'Esc', label: tr('Cancelar / pausa', 'Cancel / pause') }],
        ],
      caption: tr('Selecione as tropas e mande-as para onde quiser.', 'Select your troops and send them where you want.'),
    },
    {
      icon: 'info', glyph: '!', title: tr('Fique de olho', 'Keep watch'),
      rows: [[
        withKey({ art: 'hammer', glyph: '⚒', label: tr('Operário ocioso', 'Idle worker') }, '.'),
        withKey({ art: 'blue-barracks', glyph: '⚔', label: tr('Quartel parado', 'Idle barracks') }, ','),
        withKey({ art: 'sword', glyph: '⚠', label: tr('Sob ataque', 'Under attack') }, tr('Espaço', 'Space')),
        withKey({ art: 'info', glyph: '?', label: tr('Guia completo', 'Full guide') }, '?'),
      ]],
      caption: coarsePointer ? tr('Os botões no topo avisam o que precisa de você.', 'The buttons at the top warn you what needs attention.')
        : tr('Os avisos no topo dizem o que precisa de você.', 'The warnings at the top tell you what needs attention.'),
    },
  ];
}

const STORAGE_KEY = 'rts-tutorial-skip';

export function tutorialSkipped(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

function rememberSkip(): void {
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
export function openTutorial(onDone: () => void, onBack?: () => void): () => void {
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
  const finish = () => {
    overlay.remove();
    onDone();
  };

  let dontShow = false;

  const invite = () => {
    card.replaceChildren();
    add(card, 'h1', 'tutorial-title', tr('Você deseja um breve tutorial?', 'Would you like a quick tutorial?'));
    const strip = add(card, 'div', 'tutorial-row tutorial-strip');
    for (const item of INVITE_PICTURES) strip.append(itemElement(item));
    add(card, 'p', 'tutorial-caption', tr('Menos de um minuto, só com imagens e o básico.', 'Under a minute, mostly pictures and the basics.'));
    const actions = add(card, 'div', 'tutorial-actions');
    const yes = button(actions, 'btn-tutorial-yes', tr('Sim, mostrar', 'Yes, show me'), 'tutorial-button tutorial-primary', () => {
      if (dontShow) rememberSkip();
      slide(0);
    });
    button(actions, 'btn-tutorial-no', tr('Não, já sei jogar', 'No, I know how to play'), 'tutorial-button', () => {
      if (dontShow) rememberSkip();
      finish();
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

  const slide = (index: number) => {
    const slides = tutorialSlides();
    const current = slides[index];
    const last = index === slides.length - 1;
    card.replaceChildren();
    const head = add(card, 'div', 'tutorial-head');
    const icon = add(head, 'span', 'tutorial-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.dataset.glyph = current.glyph;
    icon.style.setProperty('--art', `var(--art-${current.icon})`);
    const heading = add(head, 'h1', 'tutorial-title', current.title);
    heading.id = 'tutorial-step-title';
    const scene = add(card, 'div', 'tutorial-scene');
    for (const row of current.rows) {
      const line = add(scene, 'div', 'tutorial-row');
      for (const item of row) line.append(itemElement(item));
    }
    add(card, 'p', 'tutorial-caption', current.caption);
    const dots = add(card, 'div', 'tutorial-dots', '');
    dots.setAttribute('aria-label', tr(`Passo ${index + 1} de ${slides.length}`, `Step ${index + 1} of ${slides.length}`));
    slides.forEach((_, position) => add(dots, 'span', position === index ? 'tutorial-dot is-current' : 'tutorial-dot'));
    const actions = add(card, 'div', 'tutorial-actions');
    if (index > 0) button(actions, 'btn-tutorial-prev', tr('Voltar', 'Back'), 'tutorial-button', () => slide(index - 1));
    const next = button(actions, 'btn-tutorial-next', last ? tr('Entendi, escolher a raça', 'Got it, choose a race') : tr('Próximo', 'Next'),
      'tutorial-button tutorial-primary', () => (last ? finish() : slide(index + 1)));
    if (!last) button(card, 'btn-tutorial-skip', tr('Pular tutorial', 'Skip tutorial'), 'tutorial-link', finish);
    next.focus();
  };

  invite();
  document.body.append(overlay);
  return () => overlay.remove();
}
