import { tr } from '../i18n';
import type { Channel, RoomMessage, RoomStatus } from '../core/net/room';

/** `?sala=codigo` plays against whoever opens the same code on the other side. */
export function wantedRoom(search: string): string | null {
  const code = new URLSearchParams(search).get('sala')?.trim().toLowerCase().slice(0, 32);
  return code ? code : null;
}

/**
 * The room code in whatever was typed or pasted: the code alone, with spaces or capitals, or the whole
 * invitation link. Null when there is nothing that could be a code.
 */
export function parseRoomCode(text: string): string | null {
  const linked = /[?&]sala=([^&#\s]+)/i.exec(text);
  let raw = text;
  if (linked) {
    try { raw = decodeURIComponent(linked[1]); } catch { raw = linked[1]; }
  }
  const code = raw.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32);
  return code || null;
}

// Without letters and figures that are easily taken for one another.
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

export function newRoomCode(random: () => number = Math.random): string {
  return Array.from({ length: 6 }, () => CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)]).join('');
}

/** The address of a room on this server: blue for who creates it, red for who is invited. */
export function roomAddress(here: string, code: string, side: 'blue' | 'red'): string {
  const url = new URL(here);
  url.search = '';
  url.hash = '';
  url.searchParams.set('sala', code);
  if (side === 'red') url.searchParams.set('lado', 'vermelho');
  return url.toString();
}

/** Both sides have to draw the same map before they can talk: the room code gives the seed. */
export function roomSeed(code: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < code.length; index += 1) hash = Math.imul(hash ^ code.charCodeAt(index), 0x01000193);
  return (hash >>> 0) % 1_000_000;
}

/** Tells the server that a reloaded page is the same player, so it gets its side back. */
function pageKey(code: string, side: string): string {
  const name = `ermalem-sala-${code}-${side}`;
  const fresh = Math.random().toString(36).slice(2);
  try {
    // Kept beyond the tab: the installed app opened again is the same player.
    const saved = localStorage.getItem(name);
    if (saved) return saved;
    localStorage.setItem(name, fresh);
  } catch { /* without storage the old line has to die first */ }
  return fresh;
}

/** The server pings every 15 s: this long in silence means the line is dead. */
const SILENCE_MS = 40_000;
const RETRY_MS = [500, 1000, 2000, 4000, 5000];
/** The side may still look held by a line that is dead; the server frees it within seconds. */
const SIDE_RETRIES = 12;
const SIDE_RETRY_MS = 1500;

/**
 * The connection to the room server, on the same address the game came from. It comes back by
 * itself; what was said while it was down is lost, and the room asks for it again.
 */
export function serverChannel(base: string, code: string, side: 'blue' | 'red'): Channel {
  const url = new URL('salas', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = new URLSearchParams({ sala: code, lado: side, k: pageKey(code, side) }).toString();
  let socket: WebSocket;
  let receive: (message: RoomMessage) => void = () => {};
  let lost: (reason: 'side-taken' | 'offline') => void = () => {};
  let link: (up: boolean) => void = () => {};
  let retry: ReturnType<typeof setTimeout>;
  let silence: ReturnType<typeof setTimeout>;
  let failures = 0;
  let refused = 0;
  let over = false;

  const drop = () => {
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
    clearTimeout(silence);
  };
  const again = () => {
    drop();
    link(false);
    retry = setTimeout(connect, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
  };
  const watch = () => {
    clearTimeout(silence);
    silence = setTimeout(again, SILENCE_MS);
  };
  function connect(): void {
    socket = new WebSocket(url);
    socket.onopen = () => {
      failures = 0;
      link(true);
      watch();
    };
    socket.onmessage = (event) => {
      watch();
      const message = JSON.parse(String(event.data)) as RoomMessage | { type: 'ping' };
      if (message.type !== 'ping') receive(message);
    };
    socket.onclose = (event) => {
      if (event.code === 4001 && refused < SIDE_RETRIES) {
        // Maybe the line that holds the side is the one of this very player, from before the app closed.
        refused += 1;
        drop();
        link(false);
        retry = setTimeout(connect, SIDE_RETRY_MS);
      } else if (event.code >= 4000 && event.code < 5000) {
        // The server refused: trying again would not help.
        over = true;
        drop();
        lost(event.code === 4001 || event.code === 4003 ? 'side-taken' : 'offline');
      } else again();
    };
  }
  connect();
  return {
    post: (message) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); },
    listen: (handler) => { receive = handler; },
    lost: (report) => { lost = report; },
    link: (report) => { link = report; },
    close: () => {
      if (over) return;
      over = true;
      clearTimeout(retry);
      drop();
    },
  };
}

/**
 * Browsers slow the timers of a hidden tab to about one a second, which would freeze the match
 * for the other player. A worker's timer keeps its pace.
 */
export function steadyTimer(run: () => void, everyMs = 16): () => void {
  const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${everyMs});`], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onmessage = run;
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

export const ROOM_TEXT: Record<RoomStatus, string> = {
  choosing: tr('Escolha a sua raça para entrar na sala.', 'Choose your race to enter the room.'),
  waiting: tr('Esperando o outro jogador entrar na sala…', 'Waiting for the other player to join the room…'),
  playing: '',
  stalled: tr('Esperando o outro jogador…', 'Waiting for the other player…'),
  away: tr('O outro jogador caiu. Esperando ele voltar…', 'The other player dropped. Waiting for them to return…'),
  reconnecting: tr('Conexão perdida. Reconectando…', 'Connection lost. Reconnecting…'),
  resuming: tr('Voltando à partida…', 'Returning to the match…'),
  error: tr('O jogo encontrou um erro e a partida parou.', 'The game hit an error and the match stopped.'),
  'side-taken': tr('Esse lado da sala já está ocupado.', 'That side of the room is already taken.'),
  'other-map': tr('Os dois jogos não são iguais. Atualizem a página e criem uma sala nova.', 'The two games do not match. Reload the page and create a new room.'),
  offline: tr('O servidor de salas não aceitou a entrada. Tente mais tarde.', 'The room server refused the connection. Try again later.'),
  desync: tr('As duas partidas deixaram de ser iguais. Recarreguem as duas telas.', 'The two matches are no longer the same. Reload both screens.'),
};
