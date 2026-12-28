import { tr } from '../i18n';
import { RACE_NAMES, RACES, type Race } from '../core/races/races';
import { languagePicker } from './languagePicker';
import { raceEmblem } from './raceEmblems';
import { RACE_SHEETS } from './racePicker';
import { loadMatch } from './savedMatch';
import { newRoomCode, parseRoomCode, roomAddress } from './versus';

export type MenuPage = 'home' | 'friend' | 'races' | 'help' | 'credits';

/** Short texts taken from the lore compendium. Legends stay told as legends. */
export const RACE_STORIES: Record<Race, { story: string; question: string }> = {
  raffitz: {
    story: tr('Nascidos da união entre Orcs sobreviventes e ratos semi-humanos rejeitados. ', 'Born from the union of surviving Orcs and outcast half-human rats. ')
      + tr('Mineradores e ferreiros astutos, carregam a esperança de retomar as terras dos ancestrais.', 'Shrewd miners and smiths, they carry the hope of reclaiming their ancestors\' lands.'),
    question: tr('Até onde ir para sobreviver e reconquistar?', 'How far would you go to survive and reconquer?'),
  },
  tengui: {
    story: tr('Majins encarnados que vieram deter a guerra e foram corrompidos por ela. ', 'Incarnate Majins who came to stop the war and were corrupted by it. ')
      + tr('No exílio, a raposa Rama lhes deu um nome, uma doutrina e o controle dos impulsos.', 'In exile, the fox Rama gave them a name, a doctrine and control over their impulses.'),
    question: tr('A paz imposta pela violência ainda é paz?', 'Is peace imposed by violence still peace?'),
  },
  puggnas: {
    story: tr('Dizem-se filhos deixados pelos antigos deuses. Sua força está na estratégia: ', 'They call themselves children left behind by the old gods. Their strength is strategy: ')
      + tr('fabricaram a Primeira Guerra Primordial, e a verdade veio à tona quase duzentos anos depois.', 'they engineered the First Primordial War, and the truth surfaced almost two hundred years later.'),
    question: tr('A ordem construída pela manipulação é legítima?', 'Is an order built on manipulation legitimate?'),
  },
};

const HELP: [string, string][] = [
  [tr('Objetivo', 'Goal'), tr('Destrua a base inimiga e proteja a sua.', 'Destroy the enemy base and protect yours.')],
  [tr('Selecionar', 'Select'), tr('Clique ou arraste; Shift adiciona à seleção.', 'Click or drag; Shift adds to the selection.')],
  [tr('Ordenar', 'Orders'), tr('Botão direito para mover, atacar ou coletar. A ativa o ataque em movimento.', 'Right-click to move, attack or gather. A turns on attack move.')],
  [tr('Posturas', 'Stances'), tr('Z alerta, X manter posição, C passivo.', 'Z alert, X hold position, C passive.')],
  [tr('Câmera', 'Camera'), tr('WASD ou setas para andar; roda do mouse para zoom.', 'WASD or arrows to pan; mouse wheel to zoom.')],
  [tr('Pausa', 'Pause'), tr('Esc ou o botão ⏸ do topo pausa a partida; Esc de novo continua.', 'Esc or the ⏸ button on top pauses; Esc again resumes.')],
  [tr('Cancelar', 'Cancel'), tr('Esc cancela o comando atual e limpa a seleção.', 'Esc cancels the current command and clears the selection.')],
  [tr('Ajuda na partida', 'In-match help'), tr('O botão ? do topo abre o guia completo de comandos.', 'The ? button on top opens the full command guide.')],
];

const CREDITS: [string, string][] = [
  [tr('Arte', 'Art'), tr('Tiny Swords, de Pixel Frog.', 'Tiny Swords, by Pixel Frog.')],
  [tr('Motor', 'Engine'), 'Phaser 3.'],
  [tr('Universo e raças', 'World and races'), tr('Compêndio de lore do projeto.', 'The project\'s lore compendium.')],
];

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

const TOUCH_HELP: [string, string][] = [
  [tr('Objetivo', 'Goal'), tr('Destrua a base inimiga e proteja a sua.', 'Destroy the enemy base and protect yours.')],
  [tr('Selecionar', 'Select'), tr('Toque na unidade; o botão ⬚ seleciona várias arrastando.', 'Tap a unit; the ⬚ button selects several by dragging.')],
  [tr('Ordenar', 'Orders'), tr('Com tropas selecionadas, toque para mover, atacar ou coletar.', 'With troops selected, tap to move, attack or gather.')],
  [tr('Câmera', 'Camera'), tr('Arraste para andar; pinça para zoom; toque no minimapa para ampliar.', 'Drag to pan; pinch to zoom; tap the minimap to enlarge it.')],
  [tr('Cancelar', 'Cancel'), tr('O botão ✕ cancela o comando e limpa a seleção.', 'The ✕ button cancels the command and clears the selection.')],
  [tr('Pausa', 'Pause'), tr('O botão ⏸ do topo pausa a partida.', 'The ⏸ button on top pauses the match.')],
];

/** Title screen shown over the paused match. `onPlay` leads to the race choice. */
export function openMainMenu(onPlay: () => void): () => void {
  const overlay = add(document.body, 'section', '');
  overlay.id = 'main-menu';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tr('Menu principal', 'Main menu'));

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
      add(title, 'h2', '', tr('Terras Abandonadas', 'Abandoned Lands'));
      add(title, 'p', '', tr('Três povos. Uma verdade revelada. Uma nova disputa.', 'Three peoples. One truth revealed. A new struggle.'));
      const emblems = add(stage, 'div', 'menu-emblems');
      emblems.setAttribute('aria-hidden', 'true');
      for (const race of RACES) emblems.append(raceEmblem(race));
      const actions = add(stage, 'nav', 'menu-actions');
      const saved = loadMatch();
      if (saved) {
        button(actions, 'btn-menu-resume', tr('Retomar partida online', 'Resume online match'), 'menu-button menu-primary', () => {
          window.location.assign(roomAddress(window.location.href, saved.code, saved.side));
        });
      }
      button(actions, 'btn-menu-play', tr('Jogar', 'Play'), 'menu-button menu-primary', () => {
        overlay.remove();
        onPlay();
      });
      for (const [target, text] of [['friend', tr('Jogar com um amigo', 'Play with a friend')], ['races', tr('As raças', 'The races')], ['help', tr('Como jogar', 'How to play')], ['credits', tr('Créditos', 'Credits')]] as const) {
        button(actions, `btn-menu-${target}`, text, 'menu-button', () => show(target));
      }
      stage.append(languagePicker());
      (stage.querySelector<HTMLButtonElement>(`#${focus ?? 'btn-menu-play'}`))?.focus();
      return;
    }
    const panel = add(stage, 'article', 'menu-panel');
    add(panel, 'h2', '', page === 'friend' ? tr('Jogar com um amigo', 'Play with a friend')
      : page === 'races' ? tr('As raças', 'The races') : page === 'help' ? tr('Como jogar', 'How to play') : tr('Créditos', 'Credits'));
    if (page === 'friend') {
      const enter = (code: string, side: 'blue' | 'red') => window.location.assign(roomAddress(window.location.href, code, side));
      add(panel, 'p', '', tr('Quem cria a sala joga de azul e envia o convite. Quem entra joga de vermelho.', 'Whoever creates the room plays blue and sends the invite. Whoever joins plays red.'));
      button(panel, 'btn-room-create', tr('Criar sala', 'Create room'), 'menu-button menu-primary', () => enter(newRoomCode(), 'blue'));
      const form = add(panel, 'form', 'menu-join');
      const input = add(form, 'input', 'menu-code');
      input.id = 'room-code';
      input.placeholder = tr('Código da sala', 'Room code');
      input.setAttribute('aria-label', tr('Código da sala', 'Room code'));
      input.autocomplete = 'off';
      input.autocapitalize = 'off';
      input.spellcheck = false;
      input.setAttribute('autocorrect', 'off');
      input.enterKeyHint = 'go';
      // An invitation link pasted whole is longer than a code.
      input.maxLength = 200;
      // The game listens to the keyboard on the whole window and cancels the keys of the camera (W, A, S, D,
      // arrows) and uses others as commands. A field must keep its keys to itself; only Esc goes on, to go back.
      for (const type of ['keydown', 'keyup', 'keypress'] as const) {
        input.addEventListener(type, (event) => { if (event.key !== 'Escape') event.stopPropagation(); });
      }
      add(form, 'button', 'menu-button', tr('Entrar', 'Join')).id = 'btn-room-join';
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const code = parseRoomCode(input.value);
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
    button(panel, 'btn-menu-back', tr('← Voltar', '← Back'), 'menu-button', () => show('home', `btn-menu-${page}`)).focus();
  };

  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && overlay.dataset.page !== 'home') show('home', `btn-menu-${overlay.dataset.page}`);
  });
  show('home');
  return () => overlay.remove();
}
