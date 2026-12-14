import { tr } from '../i18n';
/**
 * "Primeiros passos": a small card with icons that walks a new player through the first
 * minutes (select a worker, gather, build, train, win a fight) and ticks each step by itself.
 * Presentation only: it reads match numbers and never sends commands or changes the game.
 */

export type StepId = 'select' | 'gather' | 'build' | 'train' | 'fight';

export interface Step {
  id: StepId;
  /** Name of the `--art-*` icon published by hudArt.ts, with a glyph for when there is no pack. */
  icon: string;
  glyph: string;
  title: string;
  hint: string;
}

export const STEPS: readonly Step[] = [
  { id: 'select', icon: 'blue-worker', glyph: '☝', title: tr('Selecione um operário', 'Select a worker'), hint: tr('Clique nele no mapa.', 'Click it on the map.') },
  { id: 'gather', icon: 'gold', glyph: '✦', title: tr('Colete ouro ou madeira', 'Gather gold or wood'), hint: tr('Botão direito no recurso.', 'Right-click the resource.') },
  { id: 'build', icon: 'hammer', glyph: '⚒', title: tr('Construa um quartel', 'Build a barracks'), hint: tr('Escolha um construtor e use as ações.', 'Pick a builder and use the actions.') },
  { id: 'train', icon: 'blue-soldier', glyph: '⚔', title: tr('Treine tropas', 'Train troops'), hint: tr('Selecione o quartel e treine.', 'Select the barracks and train.') },
  { id: 'fight', icon: 'shield', glyph: '♜', title: tr('Vença um combate', 'Win a fight'), hint: tr('Mande as tropas contra o inimigo.', 'Send your troops at the enemy.') },
];

/** What the card looks at; every field comes straight from the running match. */
export interface Progress {
  everSelectedWorker: boolean;
  coinsCollected: number;
  woodCollected: number;
  /** Own buildings that are not the base or a village (so a barracks, house or tower counts). */
  ownBuildings: number;
  troopsProduced: number;
  troopsKilled: number;
}

export function completed(progress: Progress): Record<StepId, boolean> {
  return {
    select: progress.everSelectedWorker,
    gather: progress.coinsCollected > 0 || progress.woodCollected > 0,
    build: progress.ownBuildings > 0,
    train: progress.troopsProduced > 0,
    fight: progress.troopsKilled > 0,
  };
}

/** The first step still open, which is the one the card highlights. */
export function currentStep(done: Record<StepId, boolean>): StepId | null {
  return STEPS.find((step) => !done[step.id])?.id ?? null;
}

const STORAGE_KEY = 'rts-first-steps-dismissed';

/**
 * Only plain games get the card: test, training, sandbox and effects-preview pages
 * (and anything opened with ?dicas=0) stay clean. `?dicas=1` forces it on.
 */
export function shouldShow(search: string, dismissed: boolean): boolean {
  const query = new URLSearchParams(search);
  if (query.get('dicas') === '1') return true;
  if (dismissed) return false;
  if (query.get('dicas') === '0') return false;
  return !['noai', 'sandbox', 'fxdebug'].some((flag) => query.has(flag));
}

export function wasDismissed(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

/** Lets the player bring the card back after closing it (used by the help guide). */
export function resetDismissed(): void {
  try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* nothing to undo */ }
}

function remember(): void {
  try { window.localStorage.setItem(STORAGE_KEY, '1'); } catch { /* storage can be blocked; the card just comes back */ }
}

export interface FirstStepsCard {
  update(progress: Progress): void;
  remove(): void;
}

/** Builds the card inside `parent` and returns the handle that ticks it. */
export function mountFirstSteps(parent: HTMLElement): FirstStepsCard {
  parent.querySelector('#first-steps')?.remove();
  const root = document.createElement('aside');
  root.id = 'first-steps';
  root.setAttribute('aria-label', tr('Primeiros passos', 'First steps'));

  const head = document.createElement('div');
  head.className = 'first-steps-head';
  const title = document.createElement('strong');
  title.textContent = tr('Primeiros passos', 'First steps');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'first-steps-close';
  close.setAttribute('aria-label', tr('Fechar primeiros passos', 'Close first steps'));
  close.title = tr('Fechar (não aparece de novo)', 'Close (will not show again)');
  close.textContent = '×';
  const minimize = document.createElement('button');
  minimize.type = 'button';
  minimize.className = 'first-steps-min';
  minimize.setAttribute('aria-label', tr('Minimizar primeiros passos', 'Minimize first steps'));
  minimize.setAttribute('aria-expanded', 'true');
  minimize.title = tr('Minimizar', 'Minimize');
  minimize.textContent = '–';
  const actions = document.createElement('div');
  actions.className = 'first-steps-actions';
  actions.append(minimize, close);
  head.append(title, actions);

  const list = document.createElement('ol');
  list.className = 'first-steps-list';
  const items = new Map<StepId, HTMLLIElement>();
  for (const step of STEPS) {
    const item = document.createElement('li');
    item.dataset.step = step.id;
    const art = document.createElement('span');
    art.className = 'first-steps-icon';
    art.setAttribute('aria-hidden', 'true');
    art.dataset.glyph = step.glyph;
    art.style.setProperty('--art', `var(--art-${step.icon})`);
    const text = document.createElement('span');
    text.className = 'first-steps-text';
    const name = document.createElement('b');
    name.textContent = step.title;
    const hint = document.createElement('small');
    hint.textContent = step.hint;
    text.append(name, hint);
    const mark = document.createElement('span');
    mark.className = 'first-steps-check';
    mark.setAttribute('aria-hidden', 'true');
    item.append(art, text, mark);
    list.append(item);
    items.set(step.id, item);
  }
  root.append(head, list);
  parent.append(root);

  let finished = false;
  const remove = (): void => { root.remove(); finished = true; };
  close.addEventListener('click', () => { remember(); remove(); });
  minimize.addEventListener('click', () => {
    const minimized = root.classList.toggle('is-minimized');
    minimize.textContent = minimized ? '+' : '–';
    minimize.title = minimized ? 'Expandir' : 'Minimizar';
    minimize.setAttribute('aria-label', minimized ? 'Expandir primeiros passos' : 'Minimizar primeiros passos');
    minimize.setAttribute('aria-expanded', String(!minimized));
  });

  return {
    update(progress) {
      if (finished) return;
      const done = completed(progress);
      const current = currentStep(done);
      for (const step of STEPS) {
        const item = items.get(step.id)!;
        item.classList.toggle('is-done', done[step.id]);
        item.classList.toggle('is-current', step.id === current);
        item.setAttribute('aria-current', step.id === current ? 'step' : 'false');
      }
      if (current === null) {
        // Everything done: let the last tick show for a moment, then step aside for good.
        root.classList.add('is-complete');
        window.setTimeout(() => { remember(); remove(); }, 3500);
        finished = true;
      }
    },
    remove,
  };
}
