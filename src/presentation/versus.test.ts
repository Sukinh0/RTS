import { describe, expect, it } from 'vitest';
import { newRoomCode, roomAddress, roomSeed, wantedRoom } from './versus';

describe('room addresses', () => {
  it('makes a short code that reads back from the address', () => {
    const code = newRoomCode();
    expect(code).toMatch(/^[a-z2-9]{6}$/);
    const invite = new URL(roomAddress('https://jogo.example/?debug=1#x', code, 'red'));
    expect(invite.search).toBe(`?sala=${code}&lado=vermelho`);
    expect(wantedRoom(invite.search)).toBe(code);
    expect(roomAddress('https://jogo.example/', code, 'blue')).toBe(`https://jogo.example/?sala=${code}`);
  });

  it('draws the same map for both sides of a room', () => {
    expect(roomSeed('abc234')).toBe(roomSeed(wantedRoom('?sala=ABC234')!));
    expect(wantedRoom('?sala=%20')).toBeNull();
  });
});
