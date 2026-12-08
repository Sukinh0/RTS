import { describe, expect, it } from 'vitest';
import { RAFFITZ_SKIN, skinKey, skinOf, skinPixels } from './raceSkin';

const pixels = (...colours: number[][]) => new Uint8ClampedArray(colours.flatMap(([r, g, b, a = 255]) => [r, g, b, a]));
const at = (data: Uint8ClampedArray, index: number) => Array.from(data.slice(index * 4, index * 4 + 4));

describe('pele de raça', () => {
  it('repinta só o material neutro e deixa time, pele e contorno como estão', () => {
    const stone = [150, 152, 156];
    const steel = [200, 205, 210];
    const teamRoof = [220, 170, 70];
    const teamRed = [231, 97, 97];
    const skin = [239, 225, 171];
    const outline = [22, 28, 46];
    const data = pixels(stone, steel, teamRoof, teamRed, skin, outline);
    expect(skinPixels(data, RAFFITZ_SKIN)).toBe(2);
    expect(at(data, 0).slice(0, 3)).not.toEqual(stone);
    expect(at(data, 1).slice(0, 3)).not.toEqual(steel);
    expect(at(data, 2).slice(0, 3)).toEqual(teamRoof);
    expect(at(data, 3).slice(0, 3)).toEqual(teamRed);
    expect(at(data, 4).slice(0, 3)).toEqual(skin);
    expect(at(data, 5).slice(0, 3)).toEqual(outline);
  });

  it('não toca em pixel transparente ou meio transparente', () => {
    const data = pixels([150, 152, 156, 0], [150, 152, 156, 128]);
    expect(skinPixels(data, RAFFITZ_SKIN)).toBe(0);
    expect(Array.from(data)).toEqual([150, 152, 156, 0, 150, 152, 156, 128]);
  });

  it('mantém a ordem de claro e escuro e dá tom quente de cobre', () => {
    const data = pixels([40, 40, 40], [120, 120, 120], [230, 230, 230]);
    skinPixels(data, RAFFITZ_SKIN);
    const light = [0, 1, 2].map((i) => at(data, i)[0] * 0.299 + at(data, i)[1] * 0.587 + at(data, i)[2] * 0.114);
    expect(light[0]).toBeLessThan(light[1]);
    expect(light[1]).toBeLessThan(light[2]);
    for (let i = 0; i < 3; i += 1) expect(at(data, i)[0]).toBeGreaterThan(at(data, i)[2]);
  });

  it('só os Raffitz têm pele por enquanto', () => {
    expect(skinOf('raffitz')).toBe(RAFFITZ_SKIN);
    expect(skinOf('tengui')).toBeNull();
    expect(skinOf(null)).toBeNull();
    expect(skinKey('tiny-building-blue-house', 'raffitz')).toBe('tiny-building-blue-house-skin-raffitz');
  });
});
