// Rooms for two players. The server knows nothing about the game: it passes each message of one
// side to the other. Used by the production server (index.mjs) and by the Vite dev server.
import { WebSocketServer } from 'ws';

const MAX_ROOMS = 500;
const HEARTBEAT_MS = 15_000;
// A reloaded page gets every order of the match in one message, which grows with the match.
const MAX_MESSAGE = 4 * 1024 * 1024;

export function attachRooms(httpServer, log = () => {}) {
  const rooms = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (!url.pathname.endsWith('/salas')) return; // the dev server has upgrades of its own
    wss.handleUpgrade(request, socket, head, (client) => join(client, url.searchParams));
  });

  function join(client, query) {
    const code = query.get('sala');
    const side = query.get('lado');
    const since = Date.now();
    client.on('error', (error) => { log(`sala ${code} ${side}: erro ${error.message}`); client.terminate(); });
    if (!code || code.length > 32 || (side !== 'blue' && side !== 'red')) return client.close(4000, 'bad-request');
    if (!rooms.has(code) && rooms.size >= MAX_ROOMS) return client.close(4002, 'server-full');
    const room = rooms.get(code) ?? {};
    const key = query.get('k');
    const old = room[side];
    // The same page coming back takes its place again, without waiting for the old line to die.
    if (old && (!key || old.key !== key)) return client.close(4001, 'side-taken');
    old?.close(4003, 'replaced');
    client.key = key;
    room[side] = client;
    rooms.set(code, room);
    client.alive = true;
    client.on('pong', () => { client.alive = true; });
    const opposite = side === 'blue' ? 'red' : 'blue';
    const tell = (to, message) => { if (to && to.readyState === to.OPEN) to.send(message); };
    const presence = (present) => JSON.stringify({ type: 'peer', present });
    tell(client, presence(Boolean(room[opposite])));
    tell(room[opposite], presence(true));
    client.on('message', (data) => {
      const text = data.toString();
      // What a page reports about itself goes to the log, not to the other player.
      if (text.startsWith('{"type":"report"')) log(`sala ${code} ${side}: ${text.slice(0, 1500)}`);
      else tell(room[opposite], text);
    });
    client.on('close', (status) => {
      // The code and the time tell a proxy cutting the line from a phone that went to sleep.
      log(`sala ${code} ${side}: saiu (código ${status}) após ${((Date.now() - since) / 60_000).toFixed(1)} min`);
      if (room[side] !== client) return;
      delete room[side];
      tell(room[opposite], presence(false));
      if (!room.blue && !room.red && rooms.get(code) === room) rooms.delete(code);
    });
  }

  // A connection that died without saying so would hold its side of the room for ever.
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client.alive) {
        log('conexão sem resposta: encerrada');
        client.terminate();
      }
      else {
        client.alive = false;
        client.ping();
        // The browser does not see pings: this is how it notices that its own line went dead.
        if (client.readyState === client.OPEN) client.send('{"type":"ping"}');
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
