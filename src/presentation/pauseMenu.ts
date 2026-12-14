import { tr } from '../i18n';
export interface PauseActions {
  onResume: () => void;
  onToggleSound: () => void;
  onRestart: () => void;
}

/** Game speed to use while paused, and the one to give back on resume. */
export function pausedSpeed(current: number): { paused: number; restore: number } {
  return { paused: 0, restore: current > 0 ? current : 1 };
}

export function isPauseOpen(): boolean {
  return document.querySelector('#pause-menu') !== null;
}

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

/** Pause card over the match. Returns a function that removes it without calling onResume. */
export function openPauseMenu(actions: PauseActions): () => void {
  const overlay = add(document.body, 'section', '');
  overlay.id = 'pause-menu';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tr('Jogo pausado', 'Game paused'));

  const card = add(overlay, 'div', 'pause-card');
  add(card, 'h2', 'pause-title', tr('Jogo pausado', 'Game paused'));
  add(card, 'p', 'pause-note', tr('A partida está parada. Nada acontece até você continuar.', 'The match is stopped. Nothing happens until you continue.'));
  const list = add(card, 'div', 'pause-actions');

  const button = (id: string, text: string, className: string, onClick: () => void) => {
    const element = add(list, 'button', `pause-btn ${className}`, text);
    element.type = 'button';
    element.id = id;
    element.addEventListener('click', onClick);
    return element;
  };

  const resume = button('pause-resume', tr('Continuar', 'Continue'), 'primary', actions.onResume);
  button('pause-sound', tr('Som ligado/desligado', 'Sound on/off'), '', actions.onToggleSound);
  const restart = button('pause-restart', tr('Reiniciar partida', 'Restart match'), 'danger', () => {
    if (restart.dataset.confirm === 'true') {
      actions.onRestart();
      return;
    }
    restart.dataset.confirm = 'true';
    restart.textContent = tr('Confirmar: perder esta partida', 'Confirm: lose this match');
  });
  add(card, 'p', 'pause-foot', tr('Esc continua o jogo.', 'Esc resumes the game.'));
  resume.focus();
  return () => overlay.remove();
}
