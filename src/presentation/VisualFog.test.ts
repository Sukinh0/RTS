import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/game/Simulation';
import { VisualFog } from './VisualFog';

const LAKE = 20;

function lakeWorld() {
  const simulation = new Simulation(5);
  const { map } = simulation;
  // A clean square of plain ground, with a lake in the middle of it.
  const ox = 90;
  const oy = 60;
  for (let y = oy; y < oy + 40; y += 1) for (let x = ox; x < ox + 40; x += 1) map.setTerrain(x, y, 'plain');
  for (let y = oy + 10; y < oy + 10 + LAKE; y += 1) for (let x = ox + 10; x < ox + 10 + LAKE; x += 1) map.setTerrain(x, y, 'water');
  return { simulation, map, ox, oy, centre: [ox + 20, oy + 20] as const, fog: new VisualFog(map, simulation.entities, 'blue') };
}

/** Blue workers every few cells on a ring just outside the lake. */
function walkAround(simulation: Simulation, ox: number, oy: number, keep: (step: number) => boolean) {
  const ring: Array<[number, number]> = [];
  const lo = ox + 8;
  const hi = ox + 10 + LAKE + 1;
  for (let i = lo; i <= hi; i += 1) ring.push([i, oy + 8], [i, oy + 10 + LAKE + 1], [lo, oy + 8 + (i - lo)], [hi, oy + 8 + (i - lo)]);
  ring.forEach(([x, y], step) => {
    if (step % 5 === 0 && keep(step)) simulation.entities.spawnUnit('blue', 'worker', x, y);
  });
}

describe('fog over lakes and mountains', () => {
  it('stays on the middle of a lake while only part of the shore has been seen', () => {
    const { simulation, ox, oy, centre, fog } = lakeWorld();
    walkAround(simulation, ox, oy, (step) => step % 4 !== 0);
    fog.update(new Map(), true);
    expect(fog.rawState(centre[0], centre[1])).toBe(0);
  });

  it('clears the middle once the whole shore has been seen, as explored', () => {
    const { simulation, ox, oy, centre, fog } = lakeWorld();
    walkAround(simulation, ox, oy, () => true);
    fog.update(new Map(), true);
    expect(fog.rawState(centre[0], centre[1])).toBe(1);
    expect(fog.cellAt(centre[0], centre[1])?.terrain).toBe('water');
  });

  it('keeps it cleared after the units leave', () => {
    const { simulation, ox, oy, centre, fog } = lakeWorld();
    walkAround(simulation, ox, oy, () => true);
    fog.update(new Map(), true);
    for (const unit of simulation.entities.all()) if (unit.team === 'blue' && unit.category === 'unit') simulation.entities.remove(unit.id);
    fog.update(new Map(), true);
    expect(fog.rawState(centre[0], centre[1])).toBe(1);
  });

  it('does not touch the simulation fog the computer reads', () => {
    const { simulation, ox, oy, centre, fog } = lakeWorld();
    walkAround(simulation, ox, oy, () => true);
    simulation.fog.update();
    fog.update(new Map(), true);
    expect(simulation.fog.stateAt('blue', centre[0], centre[1])).toBe('unknown');
  });
});

describe('drawn fog and hiding in the forest', () => {
  it('hides a still enemy in a forest, like the simulation does, until someone comes close', () => {
    const simulation = new Simulation(5);
    simulation.forestCover.enabled = true;
    for (let y = 60; y < 80; y += 1) for (let x = 90; x < 112; x += 1) simulation.map.setTerrain(x, y, 'plain');
    simulation.map.setTerrain(100, 70, 'forest');
    const red = simulation.entities.spawnUnit('red', 'soldier', 100, 70);
    red.stance = 'passive';
    simulation.entities.spawnUnit('blue', 'worker', 104, 70);
    const fog = new VisualFog(simulation.map, simulation.entities, 'blue');
    for (let i = 0; i < 70; i += 1) simulation.advance(100);
    fog.update(new Map(), true);
    expect(simulation.fog.isEntityVisible('blue', red)).toBe(false);
    expect(fog.isEntityVisible(red)).toBe(false);
    simulation.entities.spawnUnit('blue', 'worker', 100, 68);
    fog.update(new Map(), true);
    expect(fog.isEntityVisible(red)).toBe(true);
  });
});

describe('fog bookkeeping used by the renderer', () => {
  it('bumps unknownRevision only when new ground is discovered, not when sight merely shifts', () => {
    const simulation = new Simulation(5);
    const fog = new VisualFog(simulation.map, simulation.entities, 'blue');
    fog.update(new Map(), true);
    const first = fog.unknownRevision;
    expect(first).toBeGreaterThan(0);
    // Nothing changed: no new cells.
    fog.update(new Map(), true);
    expect(fog.unknownRevision).toBe(first);
    // Moving a worker onto never-seen ground reveals cells.
    const worker = simulation.entities.all().find((e) => e.category === 'unit' && e.team === 'blue')!;
    const moved = new Map([[worker.id, { x: worker.x + 40, y: worker.y }]]);
    fog.update(moved, true);
    const second = fog.unknownRevision;
    expect(second).toBeGreaterThan(first);
    // Going back only turns visible cells into explored ones.
    fog.update(new Map(), true);
    fog.update(moved, true);
    expect(fog.unknownRevision).toBe(second);
  });

  it('counts visible and explored cells from its state array', () => {
    const simulation = new Simulation(5);
    const fog = new VisualFog(simulation.map, simulation.entities, 'blue');
    fog.update(new Map(), true);
    const counts = fog.countStates();
    let visible = 0, explored = 0;
    for (let y = 0; y < simulation.map.height; y += 1) {
      for (let x = 0; x < simulation.map.width; x += 1) {
        const state = fog.rawState(x, y);
        if (state === 2) visible += 1;
        else if (state === 1) explored += 1;
      }
    }
    expect(counts).toEqual({ visible, explored });
    fog.revealAll = true;
    expect(fog.countStates().visible).toBe(simulation.map.width * simulation.map.height);
  });

  it('forget() wipes memory and invalidates the mask', () => {
    const simulation = new Simulation(5);
    const fog = new VisualFog(simulation.map, simulation.entities, 'blue');
    fog.update(new Map(), true);
    const before = fog.unknownRevision;
    fog.forget();
    expect(fog.unknownRevision).toBeGreaterThan(before);
    expect(fog.countStates()).toEqual({ visible: 0, explored: 0 });
  });
});

describe('classic fog: unknown / explored / visible', () => {
  function stage() {
    const simulation = new Simulation(5);
    for (let y = 60; y < 80; y += 1) for (let x = 90; x < 130; x += 1) simulation.map.setTerrain(x, y, 'plain');
    const fog = new VisualFog(simulation.map, simulation.entities, 'blue');
    return { simulation, fog };
  }

  it('shows an enemy troop only on live cells, never on explored ground', () => {
    const { simulation, fog } = stage();
    const lookout = simulation.entities.spawnUnit('blue', 'scout', 100, 70);
    const enemy = simulation.entities.spawnUnit('red', 'soldier', 102, 70);
    fog.update(new Map(), true);
    expect(fog.rawState(102, 70)).toBe(2);
    expect(fog.isEntityVisible(enemy)).toBe(true);
    simulation.entities.remove(lookout.id);
    fog.update(new Map(), true);
    expect(fog.rawState(102, 70)).toBe(1);
    expect(fog.isEntityVisible(enemy)).toBe(false);
  });

  it('freezes the last building seen on explored cells and ghosts it without leaking changes', () => {
    const { simulation, fog } = stage();
    const lookout = simulation.entities.spawnUnit('blue', 'scout', 100, 70);
    const house = simulation.entities.createBuilding('red', 'house', 102, 70);
    fog.update(new Map(), true);
    expect(fog.isEntityVisible(house)).toBe(true);
    expect(fog.ghostBuildings()).toHaveLength(0);
    const seenHp = house.hp;
    simulation.entities.remove(lookout.id);
    house.hp -= 10;
    fog.update(new Map(), true);
    expect(fog.isEntityVisible(house)).toBe(false);
    expect(fog.cellAt(102, 70)?.building?.hp).toBe(seenHp);
    expect(fog.ghostBuildings().map((ghost) => ghost.id)).toEqual([house.id]);
    simulation.entities.remove(house.id);
    fog.update(new Map(), true);
    expect(fog.ghostBuildings().map((ghost) => ghost.id)).toEqual([house.id]);
    simulation.entities.spawnUnit('blue', 'scout', 100, 70);
    fog.update(new Map(), true);
    expect(fog.ghostBuildings()).toHaveLength(0);
  });

  it('bumps stateRevision on explored <-> visible changes, not only on first sight', () => {
    const { simulation, fog } = stage();
    const unit = simulation.entities.spawnUnit('blue', 'worker', 100, 70);
    fog.update(new Map(), true);
    const afterFirst = fog.stateRevision;
    fog.update(new Map(), true);
    expect(fog.stateRevision).toBe(afterFirst);
    simulation.entities.remove(unit.id);
    fog.update(new Map(), true);
    expect(fog.stateRevision).toBeGreaterThan(afterFirst);
    const afterLeave = fog.stateRevision;
    fog.forget();
    expect(fog.stateRevision).toBeGreaterThan(afterLeave);
  });
});
