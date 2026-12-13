// Rooms for two players. The server knows nothing about the game: it passes each message of one
// side to the other. Used by the production server (index.mjs) and by the Vite dev server.
import { WebSocketServer } from 'ws';

const MAX_ROOMS = 500;
const HEARTBEAT_MS = 15_000;

export function attachRooms(httpServer) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (!url.pathname.endsWith('/salas')) return; // the dev server has upgrades of its own
    wss.handleUpgrade(request, socket, head, (client) => join(client, url.searchParams));
  });

  function join(client, query) {
    const code = query.get('sala');
    const side = query.get('lado');
    client.on('error', () => client.terminate());
    if (!code || code.length > 32 || (side !== 'blue' && side !== 'red')) return client.close(4000, 'bad-request');
    if (!rooms.has(code) && rooms.size >= MAX_ROOMS) return client.close(4002, 'server-full');
    const room = rooms.get(code) ?? {};
    if (room[side]) return client.close(4001, 'side-taken');
    room[side] = client;
    rooms.set(code, room);
    client.alive = true;
    client.on('pong', () => { client.alive = true; });
    client.on('message', (data) => {
      const other = room[side === 'blue' ? 'red' : 'blue'];
      if (other?.readyState === other?.OPEN) other?.send(data.toString());
    });
    client.on('close', () => {
      delete room[side];
      if (!room.blue && !room.red && rooms.get(code) === room) rooms.delete(code);
    });
  }

  // A connection that died without saying so would hold its side of the room for ever.
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client.alive) client.terminate();
      else {
        client.alive = false;
        client.ping();
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return () => {
    clearInterval(heartbeat);
    for (const client of wss.clients) client.terminate();
    wss.close();
  };
}
