/** Shortcuts shared by the race tests. */
import { TICKS_PER_SECOND } from '../../config/runtime';
import type { Team } from '../../map/MapGrid';
import type { VillageChoice } from '../commands/MoveCommand';
import type { BuildingEntity } from '../entities/EntityStore';
import type { Simulation } from '../game/Simulation';

export const seconds = (simulation: Simulation, count: number): void => {
  for (let tick = 0; tick < Math.round(count * TICKS_PER_SECOND) && !simulation.result; tick += 1) {
    simulation.advance(1000 / TICKS_PER_SECOND);
  }
};

/** Hands a village to a side as if its life bar had just run out. */
export function hold(simulation: Simulation, team: Team, villageId: string): void {
  const village = simulation.entities.get(villageId) as BuildingEntity;
  simulation.villages.fall(village, team, simulation.clock.ticks);
  simulation.fog.update();
}

export function choose(simulation: Simulation, team: Team, villageId: string, choice: VillageChoice): void {
  const result = simulation.issueCommand({ type: 'village-choice', team, villageId, choice });
  if (!result.accepted) throw new Error(result.reason);
}
