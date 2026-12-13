import type { Simulation } from '../game/Simulation';

/** Maps, sets and objects written in one stable order. */
function stable(_key: string, value: unknown): unknown {
  if (value instanceof Map) return [...value].sort(([a], [b]) => String(a).localeCompare(String(b), 'en'));
  if (value instanceof Set) return [...value].sort();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  return value;
}

/**
 * A short fingerprint of the match (FNV-1a). Two machines running the same match compare it every
 * few seconds: a different value at the same tick means they are no longer playing the same game.
 */
export function stateHash(simulation: Simulation): string {
  const entities = [...simulation.entities.all()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const text = JSON.stringify({
    tick: simulation.clock.ticks,
    rng: simulation.rng.snapshot(),
    teams: simulation.teams,
    races: simulation.races,
    entities,
    platoons: simulation.platoons.all(),
    villages: simulation.villages.all().map((village) => simulation.villages.stateOf(village.id)),
    formations: simulation.formations.getAllGroups(),
    winner: simulation.result?.winner ?? null,
  }, stable);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
