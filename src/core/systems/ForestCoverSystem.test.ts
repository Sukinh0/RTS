import { describe, expect, it } from 'vitest';
import { Simulation } from '../game/Simulation';
import { FOREST_COVER, ForestCoverSystem } from './ForestCoverSystem';

const FOREST: [number, number] = [100, 70];

/** A clean square of ground with one forest cell, a red unit on it and a blue one watching from afar. */
function setup(onForest = true, enabled = true) {
  const simulation = new Simulation(5);
  simulation.forestCover.enabled = enabled;
  for (let y = 60; y < 80; y += 1) for (let x = 90; x < 112; x += 1) simulation.map.setTerrain(x, y, 'plain');
  if (onForest) simulation.map.setTerrain(FOREST[0], FOREST[1], 'forest');
  const red = simulation.entities.spawnUnit('red', 'soldier', FOREST[0], FOREST[1]);
  red.stance = 'passive';
  simulation.entities.spawnUnit('blue', 'worker', FOREST[0] + 4, FOREST[1]);
  simulation.fog.update();
  const seen = () => simulation.fog.isEntityVisible('blue', red);
  const wait = (seconds: number) => { for (let i = 0; i < seconds * 10; i += 1) simulation.advance(100); };
  return { simulation, red, seen, wait };
}

describe('hiding in the forest', () => {
  it('shows a unit that has just stopped, and hides it after the rest time', () => {
    const { seen, wait } = setup();
    wait(1);
    expect(seen()).toBe(true);
    wait(FOREST_COVER.restSeconds);
    expect(seen()).toBe(false);
  });

  it('never hides a unit on open ground', () => {
    const { seen, wait } = setup(false);
    wait(FOREST_COVER.restSeconds + 3);
    expect(seen()).toBe(true);
  });

  it('shows a unit that is walking, and hides it again once it stops', () => {
    const { red, simulation, seen, wait } = setup();
    wait(FOREST_COVER.restSeconds + 1);
    expect(seen()).toBe(false);
    simulation.issueCommand({ type: 'move', team: 'red', unitId: red.id, destination: [FOREST[0], FOREST[1] + 3] });
    wait(0.5);
    expect(seen()).toBe(true);
  });

  it('shows a hidden unit when an enemy is within two cells, not three', () => {
    const { simulation, seen, wait } = setup();
    wait(FOREST_COVER.restSeconds + 1);
    expect(seen()).toBe(false);
    simulation.entities.spawnUnit('blue', 'worker', FOREST[0], FOREST[1] + FOREST_COVER.revealDistance + 1);
    expect(seen()).toBe(false);
    simulation.entities.spawnUnit('blue', 'worker', FOREST[0], FOREST[1] - FOREST_COVER.revealDistance);
    expect(seen()).toBe(true);
  });

  it('keeps a unit that struck in sight a little longer than one that only stopped', () => {
    const { red, seen, wait } = setup();
    wait(FOREST_COVER.restSeconds + 1);
    expect(seen()).toBe(false);
    red.cooldownUntilTick += 90; // it struck: the cooldown moves forward
    wait(0.5);
    wait(FOREST_COVER.afterActionSeconds - 1);
    expect(seen()).toBe(true);
    wait(2);
    expect(seen()).toBe(false);
  });

  it('does nothing while it is switched off', () => {
    const { seen, wait } = setup(true, false);
    wait(FOREST_COVER.restSeconds + 3);
    expect(seen()).toBe(true);
  });

  it('does not hide a unit that is working', () => {
    const simulation = new Simulation(5);
    for (let y = 60; y < 80; y += 1) for (let x = 90; x < 112; x += 1) simulation.map.setTerrain(x, y, 'plain');
    simulation.map.setTerrain(FOREST[0], FOREST[1], 'forest');
    const worker = simulation.entities.spawnUnit('red', 'worker', FOREST[0], FOREST[1]);
    const cover = new ForestCoverSystem(simulation.entities, simulation.map, () => true);
    cover.enabled = true;
    for (let tick = 0; tick < 300; tick += 1) cover.update(tick);
    expect(worker.inCover).toBe(false);
  });
});

describe('a hypnotist in the forest', () => {
  it('is in sight while it channels, and hides again after the rest time', () => {
    const { simulation, wait } = setup(true, true);
    simulation.map.setTerrain(FOREST[0], FOREST[1], 'plain');
    simulation.map.setTerrain(FOREST[0] + 8, FOREST[1], 'forest');
    const base = simulation.entities.get('red-base')!;
    for (let dx = -20; dx < 20; dx += 1) {
      if (simulation.entities.isAreaFreeForBuilding(base.x + dx, base.y + 8, 3, 3)) {
        simulation.entities.createBuilding('red', 'barracks', base.x + dx, base.y + 8);
        break;
      }
    }
    const hypnotist = simulation.entities.spawnUnit('red', 'hypnotist', FOREST[0] + 8, FOREST[1]);
    hypnotist.stance = 'passive';
    const target = simulation.entities.spawnUnit('blue', 'soldier', FOREST[0] + 11, FOREST[1]);
    target.damage = 0;
    simulation.fog.update();
    wait(FOREST_COVER.restSeconds + 1);
    expect(simulation.fog.isEntityVisible('blue', hypnotist)).toBe(false);
    const result = simulation.issueCommand({ type: 'hypnotize', team: 'red', unitId: hypnotist.id, targetId: target.id });
    expect(result).toEqual({ accepted: true });
    wait(0.3);
    expect(simulation.abilities.channelOf(hypnotist.id, simulation.clock.ticks)).not.toBeNull();
    expect(simulation.fog.isEntityVisible('blue', hypnotist)).toBe(true);
  });
});
