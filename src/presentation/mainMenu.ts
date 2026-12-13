import { RACE_NAMES, RACES, type Race } from '../core/races/races';
import { raceEmblem } from './raceEmblems';
import { RACE_SHEETS } from './racePicker';
import { newRoomCode, roomAddress, wantedRoom } from './versus';

export type MenuPage = 'home' | 'friend' | 'races' | 'help' | 'credits';

/** Short texts taken from the lore compendium. Legends stay told as legends. */
export const RACE_STORIES: Record<Race, { story: string; question: string }> = {
  raffitz: {
    story: 'Nascidos da união entre Orcs sobreviventes e ratos semi-humanos rejeitados. '
      + 'Mineradores e ferreiros astutos, carregam a esperança de retomar as terras dos ancestrais.',
    question: 'Até onde ir para sobreviver e reconquistar?',
  },
  tengui: {
    story: 'Majins encarnados que vieram deter a guerra e foram corrompidos por ela. '
      + 'No exílio, a raposa Rama lhes deu um nome, uma doutrina e o controle dos impulsos.',
    question: 'A paz imposta pela violência ainda é paz?',
  },
  puggnas: {
    story: 'Dizem-se filhos deixados pelos antigos deuses. Sua força está na estratégia: '
      + 'fabricaram a Primeira Guerra Primordial, e a verdade veio à tona quase duzentos anos depois.',
    question: 'A ordem construída pela manipulação é legítima?',
  },
};

const HELP: [string, string][] = [
  ['Objetivo', 'Destrua a base inimiga e proteja a sua.'],
  ['Selecionar', 'Clique ou arraste; Shift adiciona à seleção.'],
  ['Ordenar', 'Botão direito para mover, atacar ou coletar. A ativa o ataque em movimento.'],
  ['Posturas', 'Z alerta, X manter posição, C passivo.'],
  ['Câmera', 'WASD ou setas para andar; roda do mouse para zoom.'],
  ['Pausa', 'Esc ou o botão ⏸ do topo pausa a partida; Esc de novo continua.'],
  ['Cancelar', 'Esc cancela o comando atual e limpa a seleção.'],
  ['Ajuda na partida', 'O botão ? do topo abre o guia completo de comandos.'],
];

const CREDITS: [string, string][] = [
  ['Arte', 'Tiny Swords, de Pixel Frog.'],
  ['Motor', 'Phaser 3.'],
  ['Universo e raças', 'Compêndio de lore do projeto.'],
];

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

const TOUCH_HELP: [string, string][] = [
  ['Objetivo', 'Destrua a base inimiga e proteja a sua.'],
  ['Selecionar', 'Toque na unidade; o botão ⬚ seleciona várias arrastando.'],
  ['Ordenar', 'Com tropas selecionadas, toque para mover, atacar ou coletar.'],
  ['Câmera', 'Arraste para andar; pinça para zoom; toque no minimapa para ampliar.'],
  ['Cancelar', 'O botão ✕ cancela o comando e limpa a seleção.'],
  ['Pausa', 'O botão ⏸ do topo pausa a partida.'],
];

/** Title screen shown over the paused match. `onPlay` leads to the race choice. */
export function openMainMenu(onPlay: () => void): () => void {
  const overlay = add(document.body, 'section', '');
  overlay.id = 'main-menu';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Menu principal');

  const scenery = add(overlay, 'div', 'menu-scenery');
  scenery.setAttribute('aria-hidden', 'true');
  for (const piece of ['cloud one', 'cloud two', 'ground']) add(scenery, 'span', `menu-${piece.replace(' ', ' menu-')}`);
  // hudArt.ts publishes these variables; without the pack the pieces stay invisible.
  for (const art of ['blue-tower', 'blue-base', 'blue-soldier', 'blue-archer', 'red-soldier', 'red-base', 'red-tower']) {
    add(scenery, 'span', `menu-piece menu-${art}`).style.setProperty('--art', `var(--art-${art})`);
  }

  const stage = add(overlay, 'div', 'menu-stage');
  const button = (parent: HTMLElement, id: string, text: string, className: string, onClick: () => void) => {
    const element = add(parent, 'button', className, text);
    element.type = 'button';
    element.id = id;
    element.addEventListener('click', onClick);
    return element;
  };

  const show = (page: MenuPage, focus?: string) => {
    stage.replaceChildren();
    overlay.dataset.page = page;
    if (page === 'home') {
      const title = add(stage, 'header', 'menu-title');
      add(title, 'h1', '', 'Ermalém');
      add(title, 'h2', '', 'Terras Abandonadas');
      add(title, 'p', '', 'Três povos. Uma verdade revelada. Uma nova disputa.');
      const emblems = add(stage, 'div', 'menu-emblems');
      emblems.setAttribute('aria-hidden', 'true');
      for (const race of RACES) emblems.append(raceEmblem(race));
      const actions = add(stage, 'nav', 'menu-actions');
      button(actions, 'btn-menu-play', 'Jogar', 'menu-button menu-primary', () => {
        overlay.remove();
        onPlay();
      });
      for (const [target, text] of [['friend', 'Jogar com um amigo'], ['races', 'As raças'], ['help', 'Como jogar'], ['credits', 'Créditos']] as const) {
        button(actions, `btn-menu-${target}`, text, 'menu-button', () => show(target));
      }
      (stage.querySelector<HTMLButtonElement>(`#${focus ?? 'btn-menu-play'}`))?.focus();
      return;
    }
    const panel = add(stage, 'article', 'menu-panel');
    add(panel, 'h2', '', page === 'friend' ? 'Jogar com um amigo'
      : page === 'races' ? 'As raças' : page === 'help' ? 'Como jogar' : 'Créditos');
    if (page === 'friend') {
      const enter = (code: string, side: 'blue' | 'red') => window.location.assign(roomAddress(window.location.href, code, side));
      add(panel, 'p', '', 'Quem cria a sala joga de azul e envia o convite. Quem entra joga de vermelho.');
      button(panel, 'btn-room-create', 'Criar sala', 'menu-button menu-primary', () => enter(newRoomCode(), 'blue'));
      const form = add(panel, 'form', 'menu-join');
      const input = add(form, 'input', 'menu-code');
      input.id = 'room-code';
      input.placeholder = 'Código da sala';
      input.setAttribute('aria-label', 'Código da sala');
      input.autocomplete = 'off';
      input.maxLength = 32;
      add(form, 'button', 'menu-button', 'Entrar').id = 'btn-room-join';
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const code = wantedRoom(`?sala=${encodeURIComponent(input.value)}`);
        if (code) enter(code, 'red');
      });
    } else if (page === 'races') {
      const list = add(panel, 'div', 'menu-races');
      for (const race of RACES) {
        const item = add(list, 'section', 'menu-race');
        item.dataset.race = race;
        item.append(raceEmblem(race));
        add(item, 'h3', '', RACE_NAMES[race]);
        add(item, 'p', 'menu-epithet', RACE_SHEETS[race].epithet);
        add(item, 'p', '', RACE_STORIES[race].story);
        add(item, 'p', 'menu-question', RACE_STORIES[race].question);
      }
    } else {
      const list = add(panel, 'dl', 'menu-list');
      for (const [term, text] of page !== 'help' ? CREDITS : window.matchMedia?.('(pointer: coarse)').matches ? TOUCH_HELP : HELP) {
        add(list, 'dt', '', term);
        add(list, 'dd', '', text);
      }
    }
    button(panel, 'btn-menu-back', '← Voltar', 'menu-button', () => show('home', `btn-menu-${page}`)).focus();
  };

  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && overlay.dataset.page !== 'home') show('home', `btn-menu-${overlay.dataset.page}`);
  });
  show('home');
  return () => overlay.remove();
}
