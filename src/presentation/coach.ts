import { tr } from '../i18n';
import { itemElement, type TutorialItem } from './tutorial';

/**
 * The practice match: a short guided game against nobody, where speech balloons ask the player to
 * do each basic thing once (select, gather wood, gather gold, build, train, explore, destroy the enemy base). Each step ticks
 * by itself when the match numbers show it was done. Presentation only: it reads and never commands.
 */

export type CoachId = 'select' | 'wood' | 'gold' | 'build' | 'train' | 'explore' | 'attack' | 'done';

export interface CoachStep {
  id: Exclude<CoachId, 'done'>;
  /** Name of the `--art-*` icon published by hudArt.ts, with a glyph for when there is no pack. */
  icon: string;
  glyph: string;
  title: string;
  /** Why it matters, in a line or two. */
  text: string;
  /** What to press, as pictures. */
  hint: (coarsePointer: boolean) => TutorialItem[];
}

const click = (coarse: boolean, side: 'left' | 'right', label: string): TutorialItem =>
  coarse ? { tap: '☝', label } : { mouse: side, label };

export const COACH_STEPS: readonly CoachStep[] = [
  {
    id: 'select', icon: 'blue-worker', glyph: '☝', title: tr('Selecione um operário', 'Select a worker'),
    text: tr('Os operários são a sua economia. Tudo começa por eles.', 'Workers are your economy. Everything starts with them.'),
    hint: (coarse) => [{ art: 'blue-worker', glyph: '☺', label: tr('Operário', 'Worker') }, 'arrow', click(coarse, 'left', tr('Clique nele', 'Click it'))],
  },
  {
    id: 'wood', icon: 'wood', glyph: '▰', title: tr('Mande coletar madeira', 'Send it to gather wood'),
    text: tr('Você precisa de madeira para construir. Basta uns 5 segundos.', 'You need wood to build. Just 5 seconds.'),
    hint: (coarse) => [{ art: 'blue-worker', glyph: '☺', label: tr('Operário', 'Worker') }, 'arrow', click(coarse, 'right', tr('Na árvore', 'On a tree')), 'arrow', { art: 'wood', glyph: '▰', label: tr('Madeira', 'Wood') }],
  },
  {
    id: 'gold', icon: 'gold', glyph: '✦', title: tr('Agora, ouro', 'Now, gold'),
    text: tr('O ouro é o seu recurso mais valioso: paga as tropas e deixa você evoluir. Basta uns 5 segundos.', 'Gold is your most valuable resource: it pays for troops and lets you grow. Just 5 seconds.'),
    hint: (coarse) => [{ art: 'blue-worker', glyph: '☺', label: tr('Outro operário', 'Another worker') }, 'arrow', click(coarse, 'right', tr('Na mina', 'On the mine')), 'arrow', { art: 'gold', glyph: '✦', label: tr('Ouro', 'Gold') }],
  },
  {
    id: 'build', icon: 'hammer', glyph: '⚒', title: tr('Construa um quartel', 'Build a barracks'),
    text: tr('Clique na sua base, escolha o quartel e posicione perto dela. Um dos seus operários vai construir.', 'Click your base, choose the barracks and place it close by. One of your workers will build it.'),
    hint: (coarse) => [{ art: 'blue-base', glyph: '♜', label: tr('Sua base', 'Your base') }, click(coarse, 'left', tr('Clique', 'Click')), 'arrow',
      { art: 'blue-barracks', glyph: '⚔', label: tr('Quartel', 'Barracks') }, 'arrow', click(coarse, 'left', tr('Posicione', 'Place it'))],
  },
  {
    id: 'train', icon: 'blue-soldier', glyph: '⚔', title: tr('Treine um soldado', 'Train a soldier'),
    text: tr('Quando o quartel ficar pronto, selecione-o e treine. Aqui o treino é instantâneo.', 'When the barracks is ready, select it and train. Training is instant here.'),
    hint: (coarse) => [{ art: 'blue-barracks', glyph: '⚔', label: tr('Quartel', 'Barracks') }, 'arrow', click(coarse, 'left', tr('Selecione', 'Select')), 'arrow', { art: 'blue-soldier', glyph: '⚔', label: tr('Treinar', 'Train') }],
  },
  {
    id: 'explore', icon: 'blue-scout', glyph: '?', title: tr('Explore para achar o inimigo', 'Explore to find the enemy'),
    text: tr('O mapa está escuro: é preciso explorar. Mande suas tropas para o leste até avistar a base inimiga.', 'The map is dark: you have to explore. Send your troops east until you spot the enemy base.'),
    hint: (coarse) => [{ art: 'blue-soldier', glyph: '⚔', count: 2, label: tr('Tropas', 'Troops') }, 'arrow', click(coarse, 'right', tr('Para o leste', 'Go east')), 'arrow', { art: 'red-base', glyph: '♜', label: tr('Base inimiga', 'Enemy base') }],
  },
  {
    id: 'attack', icon: 'sword', glyph: '⚔', title: tr('Destrua a base inimiga', 'Destroy the enemy base'),
    text: tr('Este é o seu objetivo: derrubar a base dele. Selecione todas as tropas e mande atacar.', 'This is your goal: bring his base down. Select all your troops and send them in.'),
    hint: (coarse) => [coarse ? { tap: '⬚', label: tr('Botão de seleção', 'Select button') } : { box: true, label: tr('Arraste sobre as tropas', 'Drag over your troops') }, 'arrow',
      click(coarse, 'right', tr('Na base inimiga', 'On the enemy base')), 'arrow', { art: 'red-base', glyph: '♜', label: tr('Destruir', 'Destroy') }],
  },
];

/** What the coach looks at; every field comes straight from the running match. */
export interface CoachProgress {
  selectedWorker: boolean;
  woodCollected: number;
  coinsCollected: number;
  /** An own barracks that has finished building. */
  barracksReady: boolean;
  /** Any own barracks, even if still being built. */
  barracksPlaced: boolean;
  troopsProduced: number;
  /** The enemy base has been in sight at least once. */
  enemyFound: boolean;
  /** The enemy base has fallen: the match is won. */
  enemyBaseDown: boolean;
}

export function coachDone(progress: CoachProgress): Record<Exclude<CoachId, 'done'>, boolean> {
  return {
    select: progress.selectedWorker,
    wood: progress.woodCollected > 0,
    gold: progress.coinsCollected > 0,
    build: progress.barracksPlaced,
    train: progress.troopsProduced > 0,
    explore: progress.enemyFound,
    attack: progress.enemyBaseDown,
  };
}

/** The first step still open; `done` once every one is. */
export function currentCoachStep(progress: CoachProgress): CoachId {
  const done = coachDone(progress);
  return COACH_STEPS.find((step) => !done[step.id])?.id ?? 'done';
}

export interface Coach {
  update(progress: CoachProgress): CoachId;
  remove(): void;
}

const touch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/** The shortcuts shown when the practice is over. */
export function closingShortcuts(coarse = touch()): TutorialItem[] {
  if (coarse) return [];
  return [
    { key: '.', art: 'hammer', glyph: '⚒', label: tr('Operário ocioso', 'Idle worker') },
    { key: ',', art: 'blue-barracks', glyph: '⚔', label: tr('Quartel parado', 'Idle barracks') },
    { key: tr('Espaço', 'Space'), art: 'sword', glyph: '⚠', label: tr('Ir ao ataque', 'Jump to attack') },
    { key: 'A', art: 'blue-soldier', glyph: '⚔', label: tr('Ataque em movimento', 'Attack move') },
  ];
}

/** Mounts the balloon in `parent`. `onLeave(finished)` runs when the player leaves the practice. */
export function mountCoach(parent: HTMLElement, onLeave: (finished: boolean) => void): Coach {
  parent.querySelector('#coach')?.remove();
  const root = document.createElement('aside');
  root.id = 'coach';
  root.setAttribute('aria-live', 'polite');
  parent.append(root);
  let shown: CoachId | null = null;

  const add = <K extends keyof HTMLElementTagNameMap>(to: HTMLElement, tag: K, className = '', text = '') => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    to.append(element);
    return element;
  };
  const art = (to: HTMLElement, icon: string, glyph: string) => {
    const element = add(to, 'span', 'coach-icon');
    element.setAttribute('aria-hidden', 'true');
    element.dataset.glyph = glyph;
    element.style.setProperty('--art', `var(--art-${icon})`);
  };

  const render = (id: CoachId) => {
    root.replaceChildren();
    root.dataset.step = id;
    const balloon = add(root, 'div', 'coach-balloon');
    if (id === 'done') {
      art(balloon, 'shield', '♜');
      const body = add(balloon, 'div', 'coach-body');
      add(body, 'strong', 'coach-title', tr('Base destruída! Treino concluído!', 'Base destroyed! Practice complete!'));
      add(body, 'p', 'coach-text', tr('Você sabe o essencial: coletar, construir, treinar, explorar e vencer. Estes atalhos ajudam nas partidas de verdade:', 'You know the essentials: gather, build, train, explore and win. These shortcuts help in real matches:'));
      const row = add(body, 'div', 'coach-hint');
      for (const item of closingShortcuts()) row.append(itemElement(item));
      const play = add(body, 'button', 'coach-play', tr('Jogar de verdade', 'Play for real'));
      play.type = 'button';
      play.id = 'btn-coach-finish';
      play.addEventListener('click', () => onLeave(true));
      return;
    }
    const step = COACH_STEPS.find((candidate) => candidate.id === id)!;
    art(balloon, step.icon, step.glyph);
    const body = add(balloon, 'div', 'coach-body');
    const index = COACH_STEPS.indexOf(step);
    add(body, 'small', 'coach-count', tr(`Passo ${index + 1} de ${COACH_STEPS.length}`, `Step ${index + 1} of ${COACH_STEPS.length}`));
    add(body, 'strong', 'coach-title', step.title);
    add(body, 'p', 'coach-text', step.text);
    const row = add(body, 'div', 'coach-hint');
    for (const item of step.hint(touch())) row.append(itemElement(item));
    const dots = add(body, 'div', 'coach-dots');
    COACH_STEPS.forEach((_, position) => add(dots, 'span', position < index ? 'is-done' : position === index ? 'is-current' : ''));
    const leave = add(body, 'button', 'coach-leave', tr('Sair do treino', 'Leave practice'));
    leave.type = 'button';
    leave.id = 'btn-coach-leave';
    leave.addEventListener('click', () => onLeave(false));
  };

  return {
    update(progress) {
      const id = currentCoachStep(progress);
      if (id !== shown) {
        shown = id;
        render(id);
      }
      return id;
    },
    remove() { root.remove(); },
  };
}
