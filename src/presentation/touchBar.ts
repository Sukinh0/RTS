export interface TouchBar {
  /** While on, taps and boxes add to the selection, like Shift. */
  readonly additive: boolean;
  dispose(): void;
}

/** On-screen stand-ins for Esc and Shift. Only mounted where the pointer is a finger. */
export function mountTouchBar(parent: HTMLElement, onCancel: () => void): TouchBar {
  const bar = document.createElement('div');
  bar.id = 'touch-bar';
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = '＋';
  add.setAttribute('aria-label', 'Somar à seleção');
  add.setAttribute('aria-pressed', 'false');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = '✕';
  cancel.setAttribute('aria-label', 'Cancelar ou limpar a seleção');
  let additive = false;
  add.addEventListener('click', () => {
    additive = !additive;
    add.setAttribute('aria-pressed', String(additive));
  });
  cancel.addEventListener('click', () => {
    additive = false;
    add.setAttribute('aria-pressed', 'false');
    onCancel();
  });
  bar.append(add, cancel);
  parent.append(bar);
  return { get additive() { return additive; }, dispose: () => bar.remove() };
}
