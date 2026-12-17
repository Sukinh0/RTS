import { tr } from '../i18n';

/**
 * The quick tutorial offered after "Jogar" and before the race choice, in games against the
 * computer only (rooms never go through the title screen). Presentation only: a few cards of text,
 * nothing here touches the match.
 */

export interface TutorialSlide {
  /** Name of the `--art-*` icon published by hudArt.ts, with a glyph for when there is no pack. */
  icon: string;
  glyph: string;
  title: string;
  text: string;
}

const touch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/** Built on demand so the texts follow the device: keys on a computer, taps on a phone. */
export function tutorialSlides(coarsePointer = touch()): TutorialSlide[] {
  return [
    {
      icon: 'red-base', glyph: '♜',
      title: tr('O objetivo', 'The goal'),
      text: tr('Destrua a base inimiga e proteja a sua. Quem derrubar a base do outro vence a partida.',
        'Destroy the enemy base and protect yours. Whoever brings down the other base wins the match.'),
    },
    {
      icon: 'gold', glyph: '✦',
      title: tr('Coletar e construir', 'Gather and build'),
      text: coarsePointer
        ? tr('Toque num operário e depois no ouro, na madeira ou na pedra para coletar. Toque na sua vila para construir: casas dão vagas de operários e quartéis, vagas de tropas.',
          'Tap a worker, then gold, wood or stone to gather. Tap your village to build: houses give worker slots and barracks give troop slots.')
        : tr('Selecione um operário e clique com o botão direito no ouro, na madeira ou na pedra. Clique na sua vila para construir: casas dão vagas de operários e quartéis, vagas de tropas.',
          'Select a worker and right-click gold, wood or stone. Click your village to build: houses give worker slots and barracks give troop slots.'),
    },
    {
      icon: 'blue-soldier', glyph: '⚔',
      title: tr('Treinar tropas', 'Train troops'),
      text: tr('Selecione o quartel e escolha a tropa. As tropas se organizam em pelotões de até 12, e um pelotão só sai da base com pelo menos 6.',
        'Select the barracks and pick a troop. Troops form platoons of up to 12, and a platoon only leaves the base with at least 6.'),
    },
    {
      icon: 'shield', glyph: '☝',
      title: tr('Dar ordens', 'Give orders'),
      text: coarsePointer
        ? tr('Toque nas tropas e depois no destino para mover, atacar ou coletar. Arraste para andar pelo mapa, use a pinça para zoom e toque no minimapa para ampliá-lo.',
          'Tap your troops, then the destination to move, attack or gather. Drag to pan, pinch to zoom and tap the minimap to enlarge it.')
        : tr('Clique ou arraste para selecionar e use o botão direito para mover, atacar ou coletar. A ativa o ataque em movimento; WASD anda pelo mapa e a roda do mouse dá zoom.',
          'Click or drag to select and right-click to move, attack or gather. A turns on attack move; WASD pans the map and the mouse wheel zooms.'),
    },
    {
      icon: 'info', glyph: '!',
      title: tr('Fique de olho', 'Keep watch'),
      text: coarsePointer
        ? tr('Botões no topo avisam de operários ociosos e de quartel parado, e uma faixa vermelha avisa de ataques. O botão ? abre o guia completo.',
          'Buttons at the top warn of idle workers and an idle barracks, and a red banner warns of attacks. The ? button opens the full guide.')
        : tr('Os botões no topo avisam de operários ociosos (.) e de quartel parado (,). A faixa vermelha avisa de ataques, e Espaço leva até lá. O botão ? abre o guia completo.',
          'The buttons at the top warn of idle workers (.) and an idle barracks (,). The red banner warns of attacks, and Space takes you there. The ? button opens the full guide.'),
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
    add(card, 'p', 'tutorial-text', tr('Leva menos de um minuto e explica o objetivo e o básico para começar.', 'It takes under a minute and covers the goal and the basics to get started.'));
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
    add(card, 'p', 'tutorial-text', current.text);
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
