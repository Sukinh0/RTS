import { describe, expect, it } from 'vitest';
import { VILLAGE_CANVAS, villagePlacements, villageTextureKey, weather, type VillageLook } from './villageArt';

const look = (over: Partial<VillageLook>): VillageLook => ({ owner: 'blue', choice: null, race: null, ...over });

describe('village art', () => {
  it('gives each race its own colonized village and a different allied one', () => {
    const layouts = (['raffitz', 'tengui', 'puggnas'] as const)
      .map((race) => JSON.stringify(villagePlacements(look({ choice: 'colonize', race }))));
    expect(new Set(layouts).size).toBe(3);
    const allied = JSON.stringify(villagePlacements(look({ choice: 'ally', race: 'tengui' })));
    expect(layouts).not.toContain(allied);
  });

  it('keys every state apart and ignores race and choice while neutral', () => {
    const keys = [look({}), look({ choice: 'ally' }), look({ choice: 'colonize' }),
      look({ choice: 'ally', owner: 'red' }), look({ choice: 'ally', race: 'puggnas' })].map(villageTextureKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(villageTextureKey(look({ owner: 'neutral', race: 'tengui' }))).toBe('village-art-neutral');
  });

  it('keeps every piece anchored inside the canvas', () => {
    for (const choice of [null, 'ally', 'colonize'] as const) {
      for (const race of [null, 'raffitz', 'tengui', 'puggnas'] as const) {
        for (const { x, y } of villagePlacements(look({ choice, race }))) {
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(VILLAGE_CANVAS.width);
          expect(y).toBeLessThanOrEqual(VILLAGE_CANVAS.height);
        }
      }
    }
  });

  it('weathers the neutral village towards grey without touching transparency', () => {
    const pixel = new Uint8ClampedArray([220, 170, 70, 128]);
    weather(pixel);
    expect(pixel[0]! - pixel[2]!).toBeLessThan(40);
    expect(pixel[3]).toBe(128);
  });
});
