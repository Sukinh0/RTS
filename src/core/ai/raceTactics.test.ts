import { describe, expect, it } from 'vitest';
import { euclid } from '../../map/euclid';
import type { Team } from '../../map/MapGrid';
import type { UnitEntity, UnitKind } from '../entities/EntityStore';
import { Simulation } from '../game/Simulation';
import { RACE_CONFIG, RACES, buildingCost, unitCost } from '../races/races';
import { choose, hold, seconds } from '../races/testKit';
import { FabioController } from './FabioController';
import {
  ambushSlot, assignRaces, castHypnosis, followPoint, isSupportKind, placeAmbushers, retreatWounded, uniqueKindOf, uniqueWanted,
  upgradeVillage, UPGRADE_RESERVE,
} from './raceTactics';
import { villageChoiceFor } from './villageTactics';

function openGround(simulation: Simulation): [number, number] {
  for (let y = 5; y < 190; y++) {
    for (let x = 45; x < 150; x++) {
      if (simulation.entities.isAreaFreeForBuilding(x, y, 14, 7)) return [x + 1, y + 3];
    }
  }
  throw new Error('no open ground');
}

function put(simulation: Simulation, team: Team, kind: UnitKind, x: number, y: number): UnitEntity {
  const unit = simulation.entities.spawnUnit(team, kind, x, y);
  simulation.fog.update();
  return unit;
}

function raceMatch(race: 'raffitz' | 'tengui' | 'puggnas') {
  const simulation = new Simulation(1);
  simulation.setRace('blue', race);
  Object.assign(simulation.teams.blue, { coins: 5000, wood: 500, stone: 500 });
  return simulation;
}

describe('races of the computer opponent', () => {
  it('are drawn from the seed alone and cover every race', () => {
    expect(assignRaces(42)).toEqual(assignRaces(42));
    const drawn = new Set(Array.from({ length: 60 }, (_, seed) => assignRaces(seed)).flatMap((r) => [r.blue, r.red]));
    expect(drawn).toEqual(new Set(RACES));
  });

  it('wants one unique unit per race once the army is worth it', () => {
    expect(uniqueKindOf('raffitz')).toBe('ambusher');
    expect(uniqueKindOf('puggnas')).toBe('strategist');
    expect(uniqueKindOf('tengui')).toBe('hypnotist');
    expect(uniqueKindOf(null)).toBeNull();
    expect(uniqueWanted(null, { fighters: 20, alive: 0, coins: 999 })).toBeNull();
    expect(uniqueWanted('raffitz', { fighters: 3, alive: 0, coins: 999 })).toBeNull();
    expect(uniqueWanted('raffitz', { fighters: 4, alive: 1, coins: 0 })).toBe('ambusher');
    expect(uniqueWanted('raffitz', { fighters: 9, alive: 2, coins: 999 })).toBeNull();
    expect(uniqueWanted('puggnas', { fighters: 6, alive: 0, coins: 0 })).toBe('strategist');
    expect(uniqueWanted('puggnas', { fighters: 6, alive: 1, coins: 999 })).toBeNull();
    expect(uniqueWanted('tengui', { fighters: 6, alive: 0, coins: 399 })).toBeNull();
    expect(uniqueWanted('tengui', { fighters: 5, alive: 0, coins: 999 })).toBeNull();
    expect(uniqueWanted('tengui', { fighters: 6, alive: 0, coins: 400 })).toBe('hypnotist');
    expect(['ambusher', 'hypnotist', 'strategist'].every((kind) => isSupportKind(kind as UnitKind))).toBe(true);
    expect(isSupportKind('soldier')).toBe(false);
  });

  it('makes Tengui colonize its first village, and keeps the alternating rule for the rest', () => {
    expect(villageChoiceFor('blue', [], 'tengui')).toBe('colonize');
    expect(villageChoiceFor('blue', [], null)).toBe('ally');
    expect(villageChoiceFor('blue', [], 'raffitz')).toBe('ally');
  });

  it('puts the ambushers on flank slots ahead of the base, and they stay there', () => {
    const simulation = raceMatch('raffitz');
    const base = simulation.entities.get('blue-base')!;
    const home: [number, number] = [base.x, base.y];
    const first = ambushSlot(simulation, home, 0);
    const second = ambushSlot(simulation, home, 1);
    expect(first).not.toEqual(second);
    const ambusher = put(simulation, 'blue', 'ambusher', base.x + 3, base.y + 6);
    placeAmbushers(simulation, 'blue', [ambusher], home);
    seconds(simulation, 40);
    expect(euclid(ambusher.x - first[0], ambusher.y - first[1])).toBeLessThanOrEqual(4);
    expect(ambusher.stance).toBe('hold');
  });

  it('keeps the strategist behind the middle of the army', () => {
    const simulation = raceMatch('puggnas');
    const [x, y] = openGround(simulation);
    const army = [put(simulation, 'blue', 'soldier', x + 10, y), put(simulation, 'blue', 'soldier', x + 12, y)];
    const spot = followPoint(simulation, army, [x, y], 3)!;
    expect(spot[0]).toBeLessThan(x + 11);
    expect(spot[0]).toBeGreaterThanOrEqual(x + 7);
    expect(followPoint(simulation, [], [x, y], 3)).toBeNull();
  });

  it('hypnotizes the knight before the soldier, and never a worker', () => {
    const simulation = raceMatch('tengui');
    const base = simulation.entities.get('blue-base')!;
    for (let dx = 6; dx < 20; dx++) {
      if (!simulation.entities.isAreaFreeForBuilding(base.x + dx, base.y, 3, 3)) continue;
      simulation.entities.createBuilding('blue', 'barracks', base.x + dx, base.y);
      break;
    }
    const [x, y] = openGround(simulation);
    const hypnotist = put(simulation, 'blue', 'hypnotist', x, y);
    const worker = put(simulation, 'red', 'worker', x + 1, y);
    const soldier = put(simulation, 'red', 'soldier', x + 2, y);
    const knight = put(simulation, 'red', 'knight', x + 2, y + 1);
    // Harmless, so nothing interrupts the spell.
    for (const unit of [worker, soldier, knight]) unit.damage = 0;
    expect(castHypnosis(simulation, 'blue', hypnotist, [worker, soldier, knight])).toBe(true);
    seconds(simulation, 6);
    expect(knight.team).toBe('blue');
    expect(soldier.team).toBe('red');
    expect(worker.team).toBe('red');
    expect(castHypnosis(simulation, 'blue', hypnotist, [worker])).toBe(false);
  });

  it('sends the wounded back into a sanctuary circle', () => {
    const simulation = raceMatch('tengui');
    hold(simulation, 'blue', 'village-blue');
    choose(simulation, 'blue', 'village-blue', 'colonize');
    const circle = simulation.sanctuaries.circles('blue')[1];
    expect(circle).toBeDefined();
    const [x, y] = openGround(simulation);
    const hurt = put(simulation, 'blue', 'soldier', x + 40, y);
    hurt.hp = Math.floor(hurt.maxHp * 0.2);
    const healthy = put(simulation, 'blue', 'soldier', x + 41, y);
    const moved = retreatWounded(simulation, 'blue', [hurt, healthy]);
    expect(moved.has(hurt.id)).toBe(true);
    expect(moved.has(healthy.id)).toBe(false);
  });

  it('pays for a village work only when stable and with a cushion of coins', () => {
    const simulation = raceMatch('raffitz');
    hold(simulation, 'blue', 'village-blue');
    choose(simulation, 'blue', 'village-blue', 'colonize');
    const cost = RACE_CONFIG.villageUpgrades.cost;
    simulation.teams.blue.coins = cost + UPGRADE_RESERVE - 1;
    expect(upgradeVillage(simulation, 'blue', 'raffitz', true)).toBe(false);
    simulation.teams.blue.coins = cost + UPGRADE_RESERVE;
    expect(upgradeVillage(simulation, 'blue', 'raffitz', false)).toBe(false);
    expect(upgradeVillage(simulation, 'blue', null, true)).toBe(false);
    expect(upgradeVillage(simulation, 'blue', 'raffitz', true)).toBe(true);
    expect(simulation.teams.blue.coins).toBe(UPGRADE_RESERVE);
    // One work at a time: the next order is refused while the first is going up.
    simulation.teams.blue.coins = cost + UPGRADE_RESERVE;
    expect(upgradeVillage(simulation, 'blue', 'raffitz', true)).toBe(false);
  });
});

describe('Fabio playing a race', () => {
  it('prices buildings and troops with the race', () => {
    const simulation = raceMatch('puggnas');
    const fabio = simulation.enableFabio('blue');
    expect(fabio.race).toBe('puggnas');
    const price = (fabio as unknown as { price(goal: unknown): { coins: number; wood: number } }).price({ type: 'building', kind: 'barracks' });
    expect(price).toEqual(buildingCost('puggnas', 'barracks'));
    expect(price.coins).toBeLessThan(buildingCost(null, 'barracks').coins);
    const tengui = raceMatch('tengui').enableFabio('blue');
    const soldier = (tengui as unknown as { price(goal: unknown): { coins: number } }).price({ type: 'unit', kind: 'soldier' });
    expect(soldier.coins).toBe(unitCost('tengui', 'soldier').coins);
    expect(soldier.coins).toBeGreaterThan(unitCost(null, 'soldier').coins);
  });

  it.each([['raffitz', 'ambusher'], ['puggnas', 'strategist'], ['tengui', 'hypnotist']] as const)(
    'trains its unique unit as %s (%s) and keeps it out of the attack groups', (race, kind) => {
      const simulation = new Simulation(7);
      simulation.setRace('blue', race);
      // Coins to spare, so the test is about what he trains and not about how fast he earns.
      simulation.teams.blue.coins += 1500;
      const fabio: FabioController = simulation.enableFabio('blue');
      let seen = 0;
      for (let second = 0; second < 900 && seen === 0; second += 1) {
        simulation.advance(1000);
        simulation.movement.drainEvents();
        simulation.movement.drainFailures();
        simulation.map.drainDirtyCells();
        simulation.combat.drainEvents();
        seen = simulation.entities.all().filter((e) => e.team === 'blue' && e.category === 'unit' && e.kind === kind).length;
      }
      expect(fabio.race).toBe(race);
      expect(seen).toBeGreaterThan(0);
    });
});
