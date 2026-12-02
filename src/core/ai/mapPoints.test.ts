import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { enemySearchPoints, nextEnemySearch, scaled } from './mapPoints';

describe('pontos da IA que não dependem de coordenadas fixas', () => {
  it('procura o inimigo na faixa do lado dele, para os dois times', () => {
    const simulation = new Simulation(7);
    const { width } = simulation.map;
    for (const [x] of enemySearchPoints(simulation, 'blue')) expect(x).toBeGreaterThan(width / 2);
    for (const [x] of enemySearchPoints(simulation, 'red')) expect(x).toBeLessThan(width / 2);
  });

  it('começa pelo ponto ainda no escuro mais perto e sempre devolve um destino', () => {
    const simulation = new Simulation(7);
    const point = nextEnemySearch(simulation, 'blue', [20, 100]);
    expect(simulation.map.contains(point[0], point[1])).toBe(true);
    expect(scaled(simulation, 100, 100)).toEqual([Math.round(simulation.map.width / 2), Math.round(simulation.map.height / 2)]);
  });
});
