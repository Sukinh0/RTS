import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { attachRooms } from '../../../server/relay.mjs';

const server = createServer();
let stop = () => {};
let address = '';

beforeAll(async () => {
  stop = attachRooms(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  address = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/salas`;
});
afterAll(() => {
  stop();
  server.close();
});

const open = (query: string) => new Promise<WebSocket>((done) => {
  const socket = new WebSocket(`${address}?${query}`);
  socket.on('open', () => done(socket));
});
const next = (socket: WebSocket) => new Promise<string>((done) => socket.once('message', (data) => done(String(data))));
const closed = (socket: WebSocket) => new Promise<number>((done) => socket.once('close', done));

describe('room server', () => {
  it('passes messages between the two sides of one room only', async () => {
    const [blue, red, other] = await Promise.all(
      [open('sala=a&lado=blue'), open('sala=a&lado=red'), open('sala=b&lado=red')]);
    const heard: string[] = [];
    other.on('message', (data) => heard.push(String(data)));
    const atRed = next(red);
    blue.send('ola');
    expect(await atRed).toBe('ola');
    const atBlue = next(blue);
    red.send('oi');
    expect(await atBlue).toBe('oi');
    expect(heard).toEqual([]);
    for (const socket of [blue, red, other]) socket.close();
  });

  it('refuses a second player on a side, and frees the side when its owner leaves', async () => {
    const first = await open('sala=c&lado=blue');
    const second = await open('sala=c&lado=blue');
    expect(await closed(second)).toBe(4001);
    first.close();
    await closed(first);
    await new Promise((done) => setTimeout(done, 50));
    const third = await open('sala=c&lado=blue');
    await new Promise((done) => setTimeout(done, 50));
    expect(third.readyState).toBe(WebSocket.OPEN);
    third.close();
  });
});
