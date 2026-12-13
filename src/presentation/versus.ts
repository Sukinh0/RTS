import type { Channel, RoomMessage, RoomStatus } from '../core/net/room';

/** `?sala=codigo` plays against another tab that opened the same code on the other side. */
export function wantedRoom(search: string): string | null {
  const code = new URLSearchParams(search).get('sala')?.trim().toLowerCase();
  return code ? code : null;
}

/** Both tabs have to draw the same map before they can talk: the room code gives the seed. */
export function roomSeed(code: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < code.length; index += 1) hash = Math.imul(hash ^ code.charCodeAt(index), 0x01000193);
  return (hash >>> 0) % 1_000_000;
}

/** Tabs of one browser on the same address. */
export function tabChannel(code: string): Channel {
  const channel = new BroadcastChannel(`ermalem-sala-${code}`);
  return {
    post: (message) => channel.postMessage(message),
    listen: (receive) => { channel.onmessage = (event: MessageEvent<RoomMessage>) => receive(event.data); },
    close: () => channel.close(),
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
  'side-taken': 'Esse lado já está ocupado. Abra a outra aba com o outro lado.',
  'other-map': 'As duas abas abriram mapas diferentes. Use o mesmo endereço, mudando só o lado.',
  desync: 'As duas partidas deixaram de ser iguais. Recarreguem as duas abas.',
};
