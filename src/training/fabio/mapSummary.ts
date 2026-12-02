import { Simulation } from '../../core/game/Simulation';

export type MapKind = 'aberto' | 'gargalo' | 'agua';

export interface MapSummary {
  waterRatio: number;
  mountainRatio: number;
  /** Share of the passable rows in the narrowest column of the middle band (1 = fully open). */
  narrowest: number;
  villages: number;
  baseDistance: number;
  kind: MapKind;
}

/** Water above this share of the map makes it a "water" map. */
export const WATER_KIND = 0.22;
/** A middle column with less than this share of its rows passable is a bottleneck. */
export const CHOKE_KIND = 0.3;

/** A cheap description of the map a seed makes, enough to balance training and to read results. */
export function summarizeMap(simulation: Simulation): MapSummary {
  const { map } = simulation;
  let water = 0;
  let mountain = 0;
  for (let i = 0; i < map.width * map.height; i += 1) {
    const terrain = map.terrainAtIndex(i);
    if (terrain === 'water') water += 1;
    else if (terrain === 'mountain') mountain += 1;
  }
  const total = map.width * map.height;
  let narrowest = 1;
  for (let x = Math.floor(map.width * 0.3); x <= Math.floor(map.width * 0.7); x += 2) {
    let open = 0;
    for (let y = 0; y < map.height; y += 1) if (map.isPassable(x, y)) open += 1;
    narrowest = Math.min(narrowest, open / map.height);
  }
  const { blue, red } = map.definition.teamStarts;
  const waterRatio = water / total;
  return {
    waterRatio: Math.round(waterRatio * 1000) / 1000,
    mountainRatio: Math.round((mountain / total) * 1000) / 1000,
    narrowest: Math.round(narrowest * 1000) / 1000,
    villages: map.definition.villages?.length ?? 0,
    baseDistance: Math.round(Math.hypot(blue.base[0] - red.base[0], blue.base[1] - red.base[1])),
    kind: waterRatio >= WATER_KIND ? 'agua' : narrowest < CHOKE_KIND ? 'gargalo' : 'aberto',
  };
}

export function summarizeSeed(seed: number): MapSummary {
  return summarizeMap(new Simulation(seed));
}
