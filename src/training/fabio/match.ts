import { DEFAULT_STRATEGY } from '../../core/ai/AIStrategy';
import type { FabioTuning } from '../../core/ai/FabioController';
import { SeededRng } from '../../core/game/SeededRng';
import { Simulation } from '../../core/game/Simulation';
import type { Team } from '../../map/MapGrid';
import { points, quality, type SideFacts } from './score';

export interface FabioJob {
  challenger: Readonly<FabioTuning>;
  opponent: Readonly<FabioTuning>;
  seed: number;
  side: Team;
  maxSeconds: number;
  /** Play against the game's older AI instead of `opponent`: an outside yardstick. */
  externalAI?: boolean;
}

export interface FabioOutcome {
  result: 'win' | 'loss' | 'draw';
  side: Team;
  seconds: number;
  quality: number;
  points: number;
}

/** One headless match between two Fabios, seen from the challenger. */
export function playFabioMatch({ challenger, opponent, seed, side, maxSeconds, externalAI }: FabioJob): FabioOutcome {
  const simulation = new Simulation(seed);
  // Small timing differences, tied to the colour, so seeds give different matches.
  const timing = new SeededRng((seed ^ 0x5ca1ab1e) >>> 0);
  for (const team of ['blue', 'red'] as const) {
    const startDelayTicks = Math.floor(timing.next() * 151);
    const intervalTicks = 24 + Math.floor(timing.next() * 13);
    if (externalAI && team !== side) simulation.enableAI(team, DEFAULT_STRATEGY);
    else simulation.enableFabio(team, { tuning: team === side ? challenger : opponent, startDelayTicks, intervalTicks });
  }
  const standing = new Set<string>();
  const lost = { blue: 0, red: 0 };
  const teamOf = new Map<string, Team>();
  let seconds = 0;
  for (; seconds < maxSeconds && !simulation.result; seconds += 1) {
    simulation.advance(1000);
    simulation.movement.drainEvents();
    simulation.movement.drainFailures();
    simulation.map.drainDirtyCells();
    simulation.combat.drainEvents();
    const alive = new Set<string>();
    for (const entity of simulation.entities.all()) {
      if (entity.category !== 'building' || entity.kind === 'barricade' || entity.team === 'neutral') continue;
      alive.add(entity.id);
      standing.add(entity.id);
      teamOf.set(entity.id, entity.team);
    }
    for (const id of standing) {
      if (alive.has(id)) continue;
      lost[teamOf.get(id)!] += 1;
      standing.delete(id);
    }
  }

  const stats = simulation.stats.snapshot();
  const facts = (team: Team): SideFacts => {
    const other = team === 'blue' ? 'red' : 'blue';
    const buildings = simulation.entities.all().flatMap((e) => (
      e.team === team && e.category === 'building' && e.kind !== 'barricade' ? [e] : []));
    const health = buildings.reduce((sum, b) => sum + b.maxHp, 0);
    let explored = 0;
    let cells = 0;
    // A sample of the map is enough to compare how much each side has seen.
    for (let y = 0; y < simulation.map.height; y += 5) {
      for (let x = 0; x < simulation.map.width; x += 5) {
        cells += 1;
        if (simulation.fog.stateAt(team, x, y) !== 'unknown') explored += 1;
      }
    }
    const stock = simulation.teams[team];
    return {
      workersLost: stats[other].workersKilled,
      troopsLost: stats[other].troopsKilled,
      troopsKilled: stats[team].troopsKilled,
      buildingsLost: lost[team],
      buildingDamage: health > 0 ? buildings.reduce((sum, b) => sum + b.maxHp - b.hp, 0) / health : 1,
      buildings: buildings.length,
      collected: stats[team].coinsCollected + stats[team].woodCollected + stats[team].stoneCollected,
      stock: stock.coins + stock.wood + stock.stone,
      explored: explored / cells,
    };
  };

  const winner = simulation.result?.winner;
  const result = !winner ? 'draw' : winner === side ? 'win' : 'loss';
  const matchQuality = quality(facts(side), facts(side === 'blue' ? 'red' : 'blue'));
  return { result, side, seconds, quality: matchQuality, points: points(result, matchQuality) };
}
