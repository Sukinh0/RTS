export interface PauseActions {
  onResume: () => void;
  onHelp: () => void;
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
  overlay.setAttribute('aria-label', 'Jogo pausado');

  const card = add(overlay, 'div', 'pause-card');
  add(card, 'h2', 'pause-title', 'Jogo pausado');
  add(card, 'p', 'pause-note', 'A partida está parada. Nada acontece até você continuar.');
  const list = add(card, 'div', 'pause-actions');

  const button = (id: string, text: string, className: string, onClick: () => void) => {
    const element = add(list, 'button', `pause-btn ${className}`, text);
    element.type = 'button';
    element.id = id;
    element.addEventListener('click', onClick);
    return element;
  };

  const resume = button('pause-resume', 'Continuar', 'primary', actions.onResume);
  button('pause-help', 'Comandos', '', actions.onHelp);
  button('pause-sound', 'Som ligado/desligado', '', actions.onToggleSound);
  const restart = button('pause-restart', 'Reiniciar partida', 'danger', () => {
    if (restart.dataset.confirm === 'true') {
      actions.onRestart();
      return;
    }
    restart.dataset.confirm = 'true';
    restart.textContent = 'Confirmar: perder esta partida';
  });
  add(card, 'p', 'pause-foot', 'Esc continua o jogo.');
  resume.focus();
  return () => overlay.remove();
}
