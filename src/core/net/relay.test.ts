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
/** The next message from the other player, past what the server says by itself. */
const next = (socket: WebSocket) => new Promise<string>((done) => {
  const hear = (data: unknown) => {
    const text = String(data);
    if (text.startsWith('{"type":"peer"')) return;
    socket.off('message', hear);
    done(text);
  };
  socket.on('message', hear);
});
const closed = (socket: WebSocket) => new Promise<number>((done) => socket.once('close', done));

describe('room server', () => {
  it('passes messages between the two sides of one room only', async () => {
    const [blue, red, other] = await Promise.all(
      [open('sala=a&lado=blue'), open('sala=a&lado=red'), open('sala=b&lado=red')]);
    const heard: string[] = [];
    other.on('message', (data) => { if (!String(data).includes('"peer"')) heard.push(String(data)); });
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

  it('gives a returning page its side back and tells the other who is there', async () => {
    const red = await open('sala=d&lado=red&k=r');
    const said: string[] = [];
    red.on('message', (data) => said.push(String(data)));
    const first = await open('sala=d&lado=blue&k=abc');
    const gone = closed(first);
    const again = await open('sala=d&lado=blue&k=abc');
    expect(await gone).toBe(4003);
    again.close();
    await new Promise((done) => setTimeout(done, 100));
    // The replaced line leaving says nothing: only the last one does.
    expect(said.filter((text) => text.includes('false'))).toHaveLength(1);
    red.close();
  });

  it('carries the history of a long match in one message', async () => {
    const [blue, red] = await Promise.all([open('sala=e&lado=blue'), open('sala=e&lado=red')]);
    const history = 'x'.repeat(1_000_000);
    const atRed = next(red);
    blue.send(history);
    expect((await atRed).length).toBe(history.length);
    blue.close();
    red.close();
  });

  it('lets a page take the side of a connection that no longer answers', async () => {
    // The app was closed: the old line is still open on the server, and the new page has another key.
    const ghost = await new Promise<WebSocket>((done) => {
      const socket = new WebSocket(`${address}?sala=f&lado=blue&k=old`, { autoPong: false });
      socket.on('open', () => done(socket));
    });
    const gone = closed(ghost);
    const fresh = await open('sala=f&lado=blue&k=new');
    await new Promise((done) => setTimeout(done, 5000));
    expect(fresh.readyState).toBe(WebSocket.OPEN);
    await gone;
    fresh.close();
  }, 15_000);

  it('still refuses a side whose owner is there', async () => {
    const owner = await open('sala=g&lado=blue&k=one');
    const other = await open('sala=g&lado=blue&k=two');
    expect(await closed(other)).toBe(4001);
    expect(owner.readyState).toBe(WebSocket.OPEN);
    owner.close();
  }, 15_000);
});
