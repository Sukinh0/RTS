import type { GameCommand } from '../core/commands/MoveCommand';
import type { GameEntity } from '../core/entities/EntityStore';
import type { Simulation } from '../core/game/Simulation';
import { TICKS_PER_SECOND } from '../config/runtime';
import type { Team } from '../map/MapGrid';

export const RECORDING_VERSION = 1;
const SNAPSHOT_TICKS = 5 * TICKS_PER_SECOND;

export interface RecorderOptions {
  /** Receives one JSON line at a time, in order. */
  write: (line: string) => void;
  /** Header data only the page knows (opponent, start time...). */
  info?: Record<string, unknown>;
  /** What the player is looking at, in map cells. */
  view?: () => number[] | null;
}

/**
 * Records one match as the human player lived it: every order given and a picture of both sides
 * every few seconds. Only watches; it never changes what the simulation does.
 */
export function recordMatch(simulation: Simulation, player: Team, { write, info = {}, view }: RecorderOptions): void {
  const emit = (data: Record<string, unknown>) => write(JSON.stringify(data));
  const issueCommand = simulation.issueCommand.bind(simulation);
  const advance = simulation.advance.bind(simulation);
  let insideTick = false;
  let started = false;
  let ended = false;
  let nextSnapshot = 0;

  const brief = (entity: GameEntity) => entity.category === 'unit'
    ? [entity.id, entity.kind, entity.x, entity.y, entity.hp]
    : [entity.id, entity.kind, entity.x, entity.y, entity.hp, entity.underConstruction ? 1 : 0, entity.garrison ? 1 : 0];

  const side = (team: Team) => {
    const own = simulation.entities.all().filter((entity) => entity.team === team);
    return {
      ...simulation.teams[team],
      unidades: own.filter((entity) => entity.category === 'unit').map(brief),
      construcoes: own.filter((entity) => entity.category === 'building').map(brief),
    };
  };

  const snapshot = () => {
    const tick = simulation.clock.ticks;
    nextSnapshot = tick + SNAPSHOT_TICKS;
    emit({
      t: 'estado', tick, camera: view?.() ?? null, azul: side('blue'), vermelho: side('red'),
      inimigosVisiveis: simulation.entities.all()
        .filter((entity) => entity.team !== player && simulation.fog.isEntityVisible(player, entity))
        .map((entity) => entity.id),
    });
  };

  const start = () => {
    if (started) return;
    started = true;
    emit({ t: 'inicio', versao: RECORDING_VERSION, semente: simulation.seed, jogador: player, ticksPorSegundo: TICKS_PER_SECOND, racas: { azul: simulation.races.blue, vermelho: simulation.races.red }, ...info });
    snapshot();
  };

  simulation.issueCommand = (command: GameCommand) => {
    // Orders raised during a tick (rally points, the AI) are the game's, not the player's.
    if (insideTick || command.team !== player || ended || simulation.result) return issueCommand(command);
    start();
    const ids = command as { unitId?: string; builderId?: string; buildingId?: string; targetId?: string };
    const actor = simulation.entities.get(ids.unitId ?? ids.builderId ?? ids.buildingId ?? '');
    const target = simulation.entities.get(ids.targetId ?? (ids.builderId ? ids.buildingId ?? '' : ''));
    // Taken before the order runs, so the position is where the unit was when told.
    const quem = actor ? brief(actor) : null;
    const alvo = target ? brief(target) : null;
    const result = issueCommand(command);
    emit({
      t: 'ordem', tick: simulation.clock.ticks, comando: command, quem, alvo,
      aceita: result.accepted, ...(result.accepted ? {} : { motivo: result.reason }),
    });
    return result;
  };

  simulation.advance = (deltaMs: number, maxSteps?: number) => {
    insideTick = true;
    let ticks: number;
    try {
      ticks = advance(deltaMs, maxSteps);
    } finally {
      insideTick = false;
    }
    // A match is only worth keeping once the player has given an order.
    if (started && !ended) {
      if (simulation.result) {
        ended = true;
        snapshot();
        emit({ t: 'fim', resultado: simulation.result });
      } else if (simulation.clock.ticks >= nextSnapshot) {
        snapshot();
      }
    }
    return ticks;
  };
}
