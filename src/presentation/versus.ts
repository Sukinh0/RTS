import type { Channel, RoomMessage, RoomStatus } from '../core/net/room';

/** `?sala=codigo` plays against whoever opens the same code on the other side. */
export function wantedRoom(search: string): string | null {
  const code = new URLSearchParams(search).get('sala')?.trim().toLowerCase().slice(0, 32);
  return code ? code : null;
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

/** The connection to the room server, on the same address the game came from. */
export function serverChannel(base: string, code: string, side: 'blue' | 'red'): Channel {
  const url = new URL('salas', base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = new URLSearchParams({ sala: code, lado: side }).toString();
  const socket = new WebSocket(url);
  const early: string[] = [];
  socket.onopen = () => { for (const text of early.splice(0)) socket.send(text); };
  return {
    post: (message) => {
      const text = JSON.stringify(message);
      if (socket.readyState === WebSocket.CONNECTING) early.push(text);
      else if (socket.readyState === WebSocket.OPEN) socket.send(text);
    },
    listen: (receive) => { socket.onmessage = (event) => receive(JSON.parse(String(event.data)) as RoomMessage); },
    lost: (report) => { socket.onclose = (event) => report(event.code === 4001 ? 'side-taken' : 'offline'); },
    close: () => {
      socket.onclose = null;
      socket.close();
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
  choosing: 'Escolha a sua raça para entrar na sala.',
  waiting: 'Esperando o outro jogador entrar na sala…',
  playing: '',
  stalled: 'Esperando o outro jogador…',
  'side-taken': 'Esse lado da sala já está ocupado.',
  'other-map': 'Os dois jogos não são iguais. Atualizem a página e criem uma sala nova.',
  offline: 'Sem conexão com o servidor de salas. Recarregue a página.',
  desync: 'As duas partidas deixaram de ser iguais. Recarreguem as duas telas.',
};
