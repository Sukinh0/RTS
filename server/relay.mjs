// Rooms for two players. The server knows nothing about the game: it passes each message of one
// side to the other. Used by the production server (index.mjs) and by the Vite dev server.
import { WebSocketServer } from 'ws';

const MAX_ROOMS = 500;
const HEARTBEAT_MS = 15_000;
// How long the holder of a side has to answer before another page may take it.
const PROBE_MS = 2500;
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
    const key = query.get('k');
    const since = Date.now();
    client.on('error', (error) => { log(`sala ${code} ${side}: erro ${error.message}`); client.terminate(); });
    if (!code || code.length > 32 || (side !== 'blue' && side !== 'red')) return client.close(4000, 'bad-request');
    if (!rooms.has(code) && rooms.size >= MAX_ROOMS) return client.close(4002, 'server-full');
    const room = rooms.get(code) ?? {};
    const old = room[side];
    // What a page says while it waits for its side is kept, and goes through once it has it.
    const early = [];
    const hold = (data) => early.push(data);
    client.on('message', hold);
    // The same page coming back takes its place again, without waiting for the old line to die.
    if (!old || (key && old.key === key)) return seat();
    // Somebody else seems to hold the side. A line that went dead (the app was closed, the phone
    // changed network) would keep it for half a minute, so the old one is asked to answer first.
    old.alive = false;
    old.ping();
    setTimeout(() => {
      if (client.readyState !== client.OPEN) return;
      if (room[side] === old && old.alive) {
        log(`sala ${code} ${side}: lado ocupado, recusado`);
        return client.close(4001, 'side-taken');
      }
      if (room[side] === old) {
        log(`sala ${code} ${side}: conexão antiga sem resposta, trocada`);
        delete room[side];
        old.terminate();
      }
      if (room[side]) return client.close(4001, 'side-taken'); // somebody else got there first
      seat();
    }, PROBE_MS);

    function seat() {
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
      const receive = (data) => {
        const text = data.toString();
        // What a page reports about itself goes to the log, not to the other player.
        if (text.startsWith('{"type":"report"')) log(`sala ${code} ${side}: ${text.slice(0, 1500)}`);
        else tell(room[opposite], text);
      };
      client.off('message', hold);
      client.on('message', receive);
      for (const data of early) receive(data);
      client.on('close', (status) => {
        // The code and the time tell a proxy cutting the line from a phone that went to sleep.
        log(`sala ${code} ${side}: saiu (código ${status}) após ${((Date.now() - since) / 60_000).toFixed(1)} min`);
        if (room[side] !== client) return;
        delete room[side];
        tell(room[opposite], presence(false));
        if (!room.blue && !room.red && rooms.get(code) === room) rooms.delete(code);
      });
    }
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
