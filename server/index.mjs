import { createServer } from 'node:http';
import { attachRooms } from './relay.mjs';

const port = Number(process.env.ROOMS_PORT ?? 8081);
const server = createServer((_request, response) => response.writeHead(404).end());
attachRooms(server);
server.listen(port, '127.0.0.1', () => console.log(`Salas em 127.0.0.1:${port}`));
