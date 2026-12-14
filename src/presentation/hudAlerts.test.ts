import { describe, expect, it } from 'vitest';
import { FIXED_STEP_MS, TICKS_PER_SECOND } from '../config/runtime';
import type { BuildingEntity } from '../core/entities/EntityStore';
import { Simulation } from '../core/game/Simulation';
import type { TeamCapacity } from '../core/systems/ProductionSystem';
import {
  AttackAlerts, HUD_ALERTS, IdleBarracks, PopulationWatcher, alertKindOf, compass, idleCivilians, nextAfter,
  populationBlocks, type AlertHit,
} from './hudAlerts';

const sec = (seconds: number) => seconds * TICKS_PER_SECOND;
const hit = (tick: number, x: number, y: number, over: Partial<AlertHit> = {}): AlertHit => ({
  tick, x, y, targetId: 'blue-soldier-1', targetCategory: 'unit', targetKind: 'soldier', ...over,
});
const advance = (simulation: Simulation, seconds: number) => simulation.advance(FIXED_STEP_MS * TICKS_PER_SECOND * seconds);

describe('attack alerts', () => {
  it('classifies what was hit', () => {
    expect(alertKindOf(hit(0, 0, 0, { targetId: 'blue-base', targetCategory: 'building', targetKind: 'village' }), 'blue')).toBe('base');
    expect(alertKindOf(hit(0, 0, 0, { targetId: 'v1', targetCategory: 'building', targetKind: 'village' }), 'blue')).toBe('village');
    expect(alertKindOf(hit(0, 0, 0, { targetId: 'b1', targetCategory: 'building', targetKind: 'house' }), 'blue')).toBe('building');
    expect(alertKindOf(hit(0, 0, 0), 'blue')).toBe('units');
  });

  it('merges nearby hits that follow each other into one alert', () => {
    const alerts = new AttackAlerts('blue');
    expect(alerts.record(hit(sec(1), 50, 50)).isNew).toBe(true);
    expect(alerts.record(hit(sec(5), 55, 52)).isNew).toBe(false);
    expect(alerts.recent(sec(6))).toHaveLength(1);
  });

  it('opens a new alert for a far place or after a quiet spell', () => {
    const alerts = new AttackAlerts('blue');
    alerts.record(hit(sec(1), 50, 50));
    expect(alerts.record(hit(sec(2), 50 + HUD_ALERTS.mergeRadius + 5, 50)).isNew).toBe(true);
    expect(alerts.record(hit(sec(2 + HUD_ALERTS.mergeSeconds + 1), 50, 50)).isNew).toBe(true);
  });

  it('keeps the most important kind when hits merge', () => {
    const alerts = new AttackAlerts('blue');
    alerts.record(hit(sec(1), 50, 50));
    const merged = alerts.record(hit(sec(2), 51, 50, { targetId: 'blue-base', targetCategory: 'building', targetKind: 'village' }));
    expect(merged.alert.kind).toBe('base');
  });

  it('shows the banner only while the attack is recent', () => {
    const alerts = new AttackAlerts('blue');
    alerts.record(hit(sec(10), 50, 50));
    expect(alerts.banner(sec(12))).not.toBeNull();
    expect(alerts.banner(sec(10 + HUD_ALERTS.bannerSeconds + 1))).toBeNull();
  });

  it('walks from the newest alert to older ones, then around', () => {
    const alerts = new AttackAlerts('blue');
    const first = alerts.record(hit(sec(1), 10, 10)).alert;
    const second = alerts.record(hit(sec(2), 100, 100)).alert;
    const now = sec(5);
    expect(alerts.jump(now)?.id).toBe(second.id);
    expect(alerts.jump(now)?.id).toBe(first.id);
    expect(alerts.jump(now)?.id).toBe(second.id);
  });

  it('starts again from the newest after a fresh alert', () => {
    const alerts = new AttackAlerts('blue');
    alerts.record(hit(sec(1), 10, 10));
    alerts.jump(sec(2));
    const fresh = alerts.record(hit(sec(3), 100, 100)).alert;
    expect(alerts.jump(sec(4))?.id).toBe(fresh.id);
  });

  it('forgets alerts after a while and has nothing to jump to', () => {
    const alerts = new AttackAlerts('blue');
    alerts.record(hit(sec(1), 10, 10));
    expect(alerts.jump(sec(1 + HUD_ALERTS.keepSeconds + 1))).toBeNull();
  });

  it('keeps only the latest few alerts', () => {
    const alerts = new AttackAlerts('blue');
    for (let i = 0; i < HUD_ALERTS.maxAlerts + 3; i += 1) alerts.record(hit(sec(1), i * 30, 0));
    expect(alerts.recent(sec(2))).toHaveLength(HUD_ALERTS.maxAlerts);
  });
});

describe('compass', () => {
  it('names the side of the map', () => {
    expect(compass(100, 10, 200, 200)).toBe('north');
    expect(compass(190, 100, 200, 200)).toBe('east');
    expect(compass(100, 190, 200, 200)).toBe('south');
    expect(compass(10, 100, 200, 200)).toBe('west');
    expect(compass(180, 20, 200, 200)).toBe('northeast');
    expect(compass(20, 180, 200, 200)).toBe('southwest');
    expect(compass(105, 98, 200, 200)).toBe('center');
  });
});

describe('idle workers', () => {
  function ground() {
    const simulation = new Simulation(5);
    for (let y = 60; y < 90; y += 1) for (let x = 90; x < 130; x += 1) simulation.map.setTerrain(x, y, 'plain');
    return simulation;
  }

  it('counts a worker or builder standing still, and nobody else', () => {
    const s = ground();
    const before = idleCivilians(s, 'blue').length;
    const worker = s.entities.spawnUnit('blue', 'worker', 100, 70);
    s.entities.spawnUnit('blue', 'builder', 101, 70);
    s.entities.spawnUnit('blue', 'soldier', 102, 70);
    s.entities.spawnUnit('red', 'worker', 103, 70);
    const idle = idleCivilians(s, 'blue');
    expect(idle).toHaveLength(before + 2);
    expect(idle.some((unit) => unit.id === worker.id)).toBe(true);
  });

  it('skips one that is walking', () => {
    const s = ground();
    const worker = s.entities.spawnUnit('blue', 'worker', 100, 70);
    worker.moveTarget = [110, 70];
    expect(idleCivilians(s, 'blue').some((unit) => unit.id === worker.id)).toBe(false);
  });

  it('skips one that is building', () => {
    const s = new Simulation(1);
    s.teams.blue.coins = 500;
    s.teams.blue.wood = 500;
    const builderId = 'blue-worker-1';
    s.issueCommand({ type: 'build', team: 'blue', builderId, buildingKind: 'house', position: [24, 96] });
    expect(s.construction.taskFor(builderId)).not.toBeNull();
    expect(idleCivilians(s, 'blue').map((unit) => unit.id)).not.toContain(builderId);
  });

  it('goes to the next one and around', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(nextAfter(list, null)?.id).toBe('a');
    expect(nextAfter(list, 'a')?.id).toBe('b');
    expect(nextAfter(list, 'c')?.id).toBe('a');
    expect(nextAfter(list, 'gone')?.id).toBe('a');
    expect(nextAfter([], null)).toBeNull();
  });
});

describe('idle barracks', () => {
  function withBarracks() {
    const simulation = new Simulation(1);
    simulation.teams.blue.coins = 800;
    simulation.teams.blue.wood = 500;
    simulation.issueCommand({ type: 'build', team: 'blue', builderId: 'blue-worker-1', buildingKind: 'barracks', position: [21, 96] });
    advance(simulation, 14);
    const barracks = simulation.entities.all().find((e): e is BuildingEntity => e.category === 'building' && e.kind === 'barracks' && e.team === 'blue')!;
    expect(barracks.underConstruction).toBe(false);
    return { simulation, barracks, tracker: new IdleBarracks() };
  }

  it('flags a barracks only after it has been idle for a while', () => {
    const { simulation, barracks, tracker } = withBarracks();
    expect(tracker.list(simulation, 'blue')).toHaveLength(0);
    advance(simulation, HUD_ALERTS.idleBarracksSeconds - 2);
    expect(tracker.list(simulation, 'blue')).toHaveLength(0);
    advance(simulation, 4);
    expect(tracker.list(simulation, 'blue').map((b) => b.id)).toEqual([barracks.id]);
  });

  it('does not flag one that is training', () => {
    const { simulation, barracks, tracker } = withBarracks();
    tracker.list(simulation, 'blue');
    for (let i = 0; i < 5; i += 1) simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks.id, unitKind: 'soldier' });
    advance(simulation, HUD_ALERTS.idleBarracksSeconds + 1);
    expect(simulation.production.queueFor(barracks.id).length).toBeGreaterThan(0);
    expect(tracker.list(simulation, 'blue')).toHaveLength(0);
  });

  it('does not flag one that has no gold or wood to train anything', () => {
    const { simulation, tracker } = withBarracks();
    tracker.list(simulation, 'blue');
    advance(simulation, HUD_ALERTS.idleBarracksSeconds + 1);
    simulation.teams.blue.coins = 0;
    expect(tracker.list(simulation, 'blue')).toHaveLength(0);
    simulation.teams.blue.coins = 800;
    expect(tracker.list(simulation, 'blue')).toHaveLength(1);
  });

  it('starts counting again after the barracks trained something', () => {
    const { simulation, barracks, tracker } = withBarracks();
    tracker.list(simulation, 'blue');
    advance(simulation, HUD_ALERTS.idleBarracksSeconds + 1);
    expect(tracker.list(simulation, 'blue')).toHaveLength(1);
    simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: barracks.id, unitKind: 'soldier' });
    tracker.list(simulation, 'blue');
    advance(simulation, 7);
    expect(simulation.production.queueFor(barracks.id)).toHaveLength(0);
    expect(tracker.list(simulation, 'blue')).toHaveLength(0);
  });
});

describe('population limits', () => {
  const cap = (over: Partial<TeamCapacity>): TeamCapacity => ({
    civilianUnits: 5, civilianQueued: 0, civilianCapacity: 10,
    militaryUnits: 5, militaryQueued: 0, militaryCapacity: 10,
    totalUnits: 10, totalQueued: 0, maxTotalUnits: 60, ...over,
  });

  it('names the limits that stop production, queue included', () => {
    expect(populationBlocks(cap({}))).toEqual([]);
    expect(populationBlocks(cap({ civilianUnits: 8, civilianQueued: 2 }))).toEqual(['civilian']);
    expect(populationBlocks(cap({ militaryUnits: 10 }))).toEqual(['military']);
    expect(populationBlocks(cap({ totalUnits: 60 }))).toEqual(['total']);
    expect(populationBlocks(cap({ civilianCapacity: 0, militaryCapacity: 0 }))).toEqual([]);
  });

  it('reports a limit only when it is first reached', () => {
    const watcher = new PopulationWatcher();
    expect(watcher.update(['civilian'])).toEqual([]);
    expect(watcher.update(['civilian'])).toEqual([]);
    expect(watcher.update([])).toEqual([]);
    expect(watcher.update(['civilian', 'military'])).toEqual(['civilian', 'military']);
    expect(watcher.update(['civilian', 'military'])).toEqual([]);
  });
});
