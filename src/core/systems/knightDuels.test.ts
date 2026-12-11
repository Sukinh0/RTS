/** The knight: fast, strong against archers, weak against shieldbearers. Duels run headless. */
import { describe, expect, it } from 'vitest';
import { FIXED_STEP_MS } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { getMilitaryRole, isMilitaryKind } from '../formations/FormationGeometry';
import { Simulation } from '../game/Simulation';

const ticks = (simulation: Simulation, count: number) => {
  for (let i = 0; i < count; i += 1) simulation.advance(FIXED_STEP_MS);
};

function ground() {
  const simulation = new Simulation(1);
  for (let y = 5; y < 190; y++) {
    for (let x = 45; x < 140; x++) {
      if (simulation.entities.isAreaFreeForBuilding(x, y, 24, 7)) {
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

interface Side { kind: UnitKind; dx: number }

/** Blue attacks red's units; returns the survivors of each side after the clock runs out. */
function fight(blue: Side[], red: Side[], seconds = 90) {
  const { simulation, put } = ground();
  const blues = blue.map((s, i) => put('blue', s.kind, s.dx, i));
  const reds = red.map((s, i) => put('red', s.kind, s.dx, i));
  ticks(simulation, seconds * 30);
  return {
    blue: blues.filter((u) => u.hp > 0 && simulation.entities.get(u.id)).length,
    red: reds.filter((u) => u.hp > 0 && simulation.entities.get(u.id)).length,
  };
}

describe('knight duels (alert stance, 5 cells apart)', () => {
  it('beats an archer, which it closes on quickly', () => {
    expect(fight([{ kind: 'knight', dx: 0 }], [{ kind: 'archer', dx: 5 }])).toEqual({ blue: 1, red: 0 });
  });

  it('loses to a shieldbearer, who returns the blows', () => {
    const result = fight([{ kind: 'knight', dx: 0 }], [{ kind: 'shieldbearer', dx: 5 }]);
    expect(result).toEqual({ blue: 0, red: 1 });
  });

  it('is a fair fight against a soldier, a bit ahead', () => {
    expect(fight([{ kind: 'knight', dx: 0 }], [{ kind: 'soldier', dx: 5 }]).blue).toBe(1);
  });

  it('cannot take two archers alone', () => {
    const result = fight([{ kind: 'knight', dx: 0 }], [{ kind: 'archer', dx: 5 }, { kind: 'archer', dx: 6 }]);
    expect(result.red).toBeGreaterThanOrEqual(1);
  });

  it('shieldbearer plus soldier hold off a knight that rides into them', () => {
    const result = fight([{ kind: 'knight', dx: 0 }], [{ kind: 'shieldbearer', dx: 5 }, { kind: 'soldier', dx: 6 }]);
    expect(result.blue).toBe(0);
  });

  it('crosses the same ground faster than a soldier', () => {
    const { simulation, put } = ground();
    const knight = put('blue', 'knight', 0, 0);
    const soldier = put('blue', 'soldier', 0, 2);
    for (const unit of [knight, soldier]) simulation.issueCommand({ type: 'move', team: 'blue', unitId: unit.id, destination: [unit.x + 18, unit.y] });
    ticks(simulation, 90);
    expect(knight.x - soldier.x).toBeGreaterThanOrEqual(3);
  });
});

describe('knight in the game systems', () => {
  it('is a military flank unit with the alert stance', () => {
    expect(isMilitaryKind('knight')).toBe(true);
    expect(getMilitaryRole('knight')).toBe('flank');
    const { put } = ground();
    expect(put('blue', 'knight', 0, 0).stance).toBe('alert');
  });

  it('is trained at the barracks', () => {
    const simulation = new Simulation(1);
    const barracks = simulation.entities.createBuilding('blue', 'barracks', 60, 60);
    simulation.teams.blue.coins = 1000;
    const result = simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks.id, unitKind: 'knight' });
    expect(result).toEqual({ accepted: true });
  });
});
