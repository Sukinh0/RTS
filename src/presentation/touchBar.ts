import { tr } from '../i18n';
export interface TouchBar {
  /** While on, taps and boxes add to the selection, like Shift. */
  readonly additive: boolean;
  /** While on, one finger drags a selection box. Turns off after one box. */
  readonly box: boolean;
  endBox(): void;
  endAdd(): void;
  dispose(): void;
}

/** On-screen stand-ins for Esc and Shift. Only mounted where the pointer is a finger. */
export function mountTouchBar(parent: HTMLElement, onCancel: () => void): TouchBar {
  const bar = document.createElement('div');
  bar.id = 'touch-bar';
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = '＋';
  add.setAttribute('aria-label', tr('Somar à seleção', 'Add to selection'));
  add.setAttribute('aria-pressed', 'false');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = '✕';
  cancel.setAttribute('aria-label', tr('Cancelar ou limpar a seleção', 'Cancel or clear the selection'));
  const area = document.createElement('button');
  area.type = 'button';
  area.textContent = '⬚';
  area.setAttribute('aria-label', tr('Selecionar várias arrastando', 'Select several by dragging'));
  area.setAttribute('aria-pressed', 'false');
  let additive = false;
  let box = false;
  const setBox = (on: boolean) => {
    box = on;
    area.setAttribute('aria-pressed', String(on));
  };
  area.addEventListener('click', () => setBox(!box));
  const endAdd = () => {
    additive = false;
    add.setAttribute('aria-pressed', 'false');
  };
  add.addEventListener('click', () => {
    additive = !additive;
    add.setAttribute('aria-pressed', String(additive));
  });
  cancel.addEventListener('click', () => {
    endAdd();
    setBox(false);
    onCancel();
  });
  bar.append(area, add, cancel);
  parent.append(bar);
  return {
    get additive() { return additive; },
    get box() { return box; },
    endBox: () => setBox(false),
    endAdd,
    dispose: () => bar.remove(),
  };
}
