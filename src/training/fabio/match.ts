import { DEFAULT_STRATEGY } from '../../core/ai/AIStrategy';
import type { CompositionFloors, FabioTuning } from '../../core/ai/FabioController';
import { assignRaces } from '../../core/ai/raceTactics';
import { SeededRng } from '../../core/game/SeededRng';
import { Simulation } from '../../core/game/Simulation';
import type { Team } from '../../map/MapGrid';
import { summarizeMap, type MapSummary } from './mapSummary';
import { points, qualityOf, qualityParts, type Quality, type SideFacts } from './score';

export interface FabioJob {
  challenger: Readonly<FabioTuning>;
  opponent: Readonly<FabioTuning>;
  seed: number;
  side: Team;
  maxSeconds: number;
  /** Play against the game's older AI instead of `opponent`: an outside yardstick. */
  externalAI?: boolean;
  /** The Fabios play with platoons: a group of six or more to leave the base. The old AI never does. */
  platoons?: boolean;
  /** Minimums of each troop the Fabios keep, whatever the genes say. */
  floors?: CompositionFloors;
  /** Each side plays a race drawn from the seed (the same for both Fabios of a swapped pair). */
  races?: boolean;
  /** Who is playing, for the league's records; not used by the match itself. */
  labels?: { challenger: string; opponent: string };
}

/** What happened in one match, in a form that is cheap to store and read later. */
export interface MatchTelemetry {
  seed: number;
  map: MapSummary;
  /** Resources the challenger collected, and what it lost to the other side. */
  collected: number;
  workersLost: number;
  troopsLost: number;
  buildingsLost: number;
  /** Troops the challenger had on the field at some point, by kind. */
  made: Record<string, number>;
}

export interface FabioOutcome {
  result: 'win' | 'loss' | 'draw';
  side: Team;
  seconds: number;
  quality: number;
  points: number;
  /** What the quality is made of, so a profile can be scored by its own priorities later. */
  parts?: Quality;
  telemetry?: MatchTelemetry;
}

/** One headless match between two Fabios, seen from the challenger. */
export function playFabioMatch({ challenger, opponent, seed, side, maxSeconds, externalAI, platoons, floors, races }: FabioJob): FabioOutcome {
  const simulation = new Simulation(seed);
  // The game hides still units in forests; the Fabios train under the same rule.
  simulation.forestCover.enabled = true;
  if (races) {
    const drawn = assignRaces(seed);
    for (const team of ['blue', 'red'] as const) {
      // The old AI plays without a race.
      if (!(externalAI && team !== side)) simulation.setRace(team, drawn[team]);
    }
  }
  const map = summarizeMap(simulation);
  // Small timing differences, tied to the colour, so seeds give different matches.
  const timing = new SeededRng((seed ^ 0x5ca1ab1e) >>> 0);
  for (const team of ['blue', 'red'] as const) {
    const startDelayTicks = Math.floor(timing.next() * 151);
    const intervalTicks = 24 + Math.floor(timing.next() * 13);
    if (externalAI && team !== side) simulation.enableAI(team, DEFAULT_STRATEGY);
    else simulation.enableFabio(team, { tuning: team === side ? challenger : opponent, startDelayTicks, intervalTicks, platoons, floors });
  }
  const standing = new Set<string>();
  const madeIds = new Set<string>();
  const made: Record<string, number> = {};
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
      if (entity.category === 'unit' && entity.team === side && !madeIds.has(entity.id)) {
        madeIds.add(entity.id);
        made[entity.kind] = (made[entity.kind] ?? 0) + 1;
      }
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
  const own = facts(side);
  const parts = qualityParts(own, facts(side === 'blue' ? 'red' : 'blue'), { seconds, maxSeconds, won: result === 'win' });
  const matchQuality = qualityOf(parts);
  return {
    result, side, seconds, quality: matchQuality, points: points(result, matchQuality), parts,
    telemetry: { seed, map, collected: own.collected, workersLost: own.workersLost, troopsLost: own.troopsLost, buildingsLost: own.buildingsLost, made },
  };
}
