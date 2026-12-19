/** The counter cycle: who beats whom, one against one and in groups. Duels run headless. */
import { describe, expect, it } from 'vitest';
import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { BALANCE } from '../../config/balance';
import { Simulation } from '../game/Simulation';

function ground() {
  const simulation = new Simulation(1);
  for (let y = 5; y < 190; y++) {
    for (let x = 45; x < 140; x++) {
      if (simulation.entities.isAreaFreeForBuilding(x, y, 24, 14)) {
        const put = (team: Team, kind: UnitKind, px: number, py: number): UnitEntity => {
          const unit = simulation.entities.spawnUnit(team, kind, px + x, py + y + 3);
          simulation.fog.update();
          return unit;
        };
        return { simulation, put };
      }
    }
  }
  throw new Error('no open ground');
}

/** Two lines five cells apart in alert stance; returns who is left standing after the clock runs out. */
export function fight(blue: UnitKind[], red: UnitKind[], seconds = 120) {
  const { simulation, put } = ground();
  const blues = blue.map((kind, i) => put('blue', kind, 0, i));
  const reds = red.map((kind, i) => put('red', kind, 5, i));
  for (let i = 0; i < seconds * 30; i += 1) simulation.advance(FIXED_STEP_MS);
  const alive = (units: UnitEntity[]) => units.filter((u) => u.hp > 0 && simulation.entities.get(u.id)).length;
  return { blue: alive(blues), red: alive(reds) };
}

/** Who wins one against one (alert stance, five cells apart). */
const BEATS: Array<[UnitKind, UnitKind]> = [
  ['archer', 'shieldbearer'], ['archer', 'lancer'], ['archer', 'soldier'],
  ['knight', 'archer'], ['knight', 'soldier'],
  ['shieldbearer', 'knight'], ['shieldbearer', 'soldier'],
  ['lancer', 'knight'], ['lancer', 'soldier'],
];

describe('counter cycle, one against one', () => {
  it.each(BEATS)('%s beats %s', (winner, loser) => {
    expect(fight([winner], [loser])).toEqual({ blue: 1, red: 0 });
    expect(fight([loser], [winner])).toEqual({ blue: 0, red: 1 });
  });

  it.each(['archer', 'knight', 'shieldbearer', 'lancer'] as UnitKind[])('a lone soldier loses to a %s', (other) => {
    expect(fight(['soldier'], [other]).blue).toBe(0);
  });

  it('the cycle closes: archer > shieldbearer > knight > archer, and lancer > knight but < archer', () => {
    expect(fight(['knight'], ['shieldbearer']).blue).toBe(0);
    expect(fight(['lancer'], ['archer']).blue).toBe(0);
  });
});

describe('the soldier wins by numbers', () => {
  it('two soldiers beat a lancer, an archer and a soldier', () => {
    for (const other of ['lancer', 'archer', 'soldier'] as UnitKind[]) {
      const r = fight(['soldier', 'soldier'], [other]);
      expect(r.red).toBe(0);
      expect(r.blue).toBeGreaterThan(0);
    }
  });

  it('three soldiers beat a knight with room to spare', () => {
    const r = fight(['soldier', 'soldier', 'soldier'], ['knight']);
    expect(r.red).toBe(0);
    expect(r.blue).toBeGreaterThanOrEqual(2);
  });

});

describe('costs', () => {
  it('the soldier is the cheapest military troop', () => {
    for (const kind of ['archer', 'shieldbearer', 'knight', 'lancer', 'scout'] as const) {
      expect(BALANCE.units.soldier.coins).toBeLessThan(BALANCE.units[kind].coins);
    }
  });
});

describe('a mixed army beats armies of one troop', () => {
  const mixed4: UnitKind[] = ['shieldbearer', 'archer', 'lancer', 'knight'];
  const mixed8: UnitKind[] = ['shieldbearer', 'shieldbearer', 'archer', 'archer', 'lancer', 'knight', 'soldier', 'soldier'];
  const many = (kind: UnitKind, n: number): UnitKind[] => Array(n).fill(kind);

  it.each([['soldier', 5], ['archer', 3], ['knight', 3]] as Array<[UnitKind, number]>)('4 mixed troops beat %s x%i', (kind, n) => {
    const r = fight(mixed4, many(kind, n));
    expect(r.red).toBe(0);
    expect(r.blue).toBeGreaterThan(0);
  });

  it.each([['soldier', 9], ['archer', 6], ['knight', 5], ['lancer', 6]] as Array<[UnitKind, number]>)('8 mixed troops beat %s x%i', (kind, n) => {
    const r = fight(mixed8, many(kind, n));
    expect(r.red).toBe(0);
    expect(r.blue).toBeGreaterThan(0);
  });
});
