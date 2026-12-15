import type { BuildingEntity, UnitEntity } from '../core/entities/EntityStore';
import type { Simulation } from '../core/game/Simulation';
import type { CombatEvent } from '../core/systems/CombatSystem';
import { tr } from '../i18n';
import type { Team } from '../map/MapGrid';
import {
  AttackAlerts, IdleBarracks, PopulationWatcher, compass, idleCivilians, nextAfter, populationBlocks,
  type AlertKind, type AttackAlert, type Direction, type PopulationBlock,
} from './hudAlerts';

export interface HudAlertsDeps {
  simulation: Simulation;
  side: Team;
  /** Moves the camera to a tile. */
  focus(cellX: number, cellY: number): void;
  /** Selects these entities and redraws the selection. */
  select(ids: string[]): void;
  /** A new attack alert opened: play its sound. */
  alarm(kind: AlertKind): void;
  signal: AbortSignal;
}

const KIND_TEXT: Record<AlertKind, () => string> = {
  base: () => tr('Base sob ataque', 'Base under attack'),
  village: () => tr('Vila sob ataque', 'Village under attack'),
  building: () => tr('Prédio sob ataque', 'Building under attack'),
  units: () => tr('Tropas sob ataque', 'Troops under attack'),
};

const DIRECTION_TEXT: Record<Direction, () => string> = {
  center: () => tr('centro', 'centre'),
  north: () => tr('norte', 'north'),
  northeast: () => tr('nordeste', 'north-east'),
  east: () => tr('leste', 'east'),
  southeast: () => tr('sudeste', 'south-east'),
  south: () => tr('sul', 'south'),
  southwest: () => tr('sudoeste', 'south-west'),
  west: () => tr('oeste', 'west'),
  northwest: () => tr('noroeste', 'north-west'),
};

const POPULATION_TEXT: Record<PopulationBlock, () => string> = {
  civilian: () => tr('Vagas civis cheias. Construa casas.', 'Civilian slots are full. Build houses.'),
  military: () => tr('Vagas militares cheias. Construa quartéis.', 'Military slots are full. Build barracks.'),
  total: () => tr('Limite de unidades atingido.', 'Unit limit reached.'),
};

/**
 * The player's early warnings on the HUD: idle workers, idle barracks, attacks and a full population.
 * It reads the match and moves the camera or the selection; it never sends a game command.
 */
export class HudAlerts {
  private readonly attacks: AttackAlerts;
  private readonly barracks = new IdleBarracks();
  private readonly population = new PopulationWatcher();
  private idleWorkers: UnitEntity[] = [];
  private idleBarracks: BuildingEntity[] = [];
  private lastWorkerId: string | null = null;
  private lastBarracksId: string | null = null;
  private readonly chipWorkers = document.querySelector<HTMLButtonElement>('#btn-idle-workers');
  private readonly chipBarracks = document.querySelector<HTMLButtonElement>('#btn-idle-barracks');
  private readonly banner = document.querySelector<HTMLButtonElement>('#alert-banner');
  private readonly capacityNotice = document.querySelector<HTMLElement>('#capacity-notice');
  private noticeTimer: number | null = null;

  constructor(private readonly deps: HudAlertsDeps) {
    this.attacks = new AttackAlerts(deps.side);
    const options = { signal: deps.signal };
    this.chipWorkers?.addEventListener('click', () => this.jumpToIdleWorker(), options);
    this.chipBarracks?.addEventListener('click', () => this.jumpToIdleBarracks(), options);
    this.banner?.addEventListener('click', () => this.jumpToAlert(), options);
    this.describe(this.chipWorkers, tr('Trabalhadores ociosos', 'Idle workers'),
      tr('Operários e construtores sem tarefa. Clique ou use . para ir ao próximo.', 'Workers and builders with nothing to do. Click or press . to go to the next one.'));
    this.describe(this.chipBarracks, tr('Quartel parado', 'Idle barracks'),
      tr('Quartel sem fila há alguns segundos e com recursos para treinar. Clique ou use , para ir até ele.', 'A barracks with an empty queue that could train now. Click or press , to go to it.'));
    for (const [chip, label] of [[this.chipWorkers, tr('Ocioso', 'Idle')], [this.chipBarracks, tr('Quartel parado', 'Idle barracks')]] as const) {
      const text = chip?.querySelector('.chip-label');
      if (text) text.textContent = label;
    }
    const space = this.banner?.querySelector('kbd');
    if (space) space.textContent = tr('Espaço', 'Space');
    deps.signal.addEventListener('abort', () => this.reset(), { once: true });
  }

  private describe(element: HTMLElement | null, title: string, description: string): void {
    element?.setAttribute('data-tooltip-title', title);
    element?.setAttribute('data-tooltip-description', description);
    element?.setAttribute('aria-label', title);
  }

  /** Feed with every combat event; only hits on the player's own things matter. */
  onHit(event: CombatEvent): void {
    if (event.targetTeam !== this.deps.side || event.attackerTeam === this.deps.side) return;
    const { alert, isNew } = this.attacks.record({
      tick: event.tick, x: event.targetX, y: event.targetY,
      targetId: event.targetId, targetCategory: event.targetCategory, targetKind: event.targetKind,
    });
    if (isNew) this.deps.alarm(alert.kind);
  }

  /** Redraws the chips, the banner and the population tag; cheap enough to run several times a second. */
  refresh(): void {
    const { simulation, side } = this.deps;
    const tick = simulation.clock.ticks;
    this.idleWorkers = idleCivilians(simulation, side);
    this.idleBarracks = this.barracks.list(simulation, side);
    this.showChip(this.chipWorkers, this.idleWorkers.length);
    this.showChip(this.chipBarracks, this.idleBarracks.length);

    const shown = this.attacks.banner(tick);
    if (this.banner) {
      this.banner.hidden = shown === null;
      if (shown) this.writeBanner(shown);
    }

    const cap = simulation.production.getCapacity(side);
    const blocks = populationBlocks(cap);
    const pill = document.querySelector<HTMLElement>('.population-pill');
    pill?.classList.toggle('is-full', blocks.length > 0);
    pill?.setAttribute('data-full-label', tr('cheia', 'full'));
    const fresh = this.population.update(blocks);
    if (fresh.length > 0) this.showCapacityNotice(POPULATION_TEXT[fresh[0]]());
  }

  /** Its own strip under the attack banner, so it never overwrites the dock's order feedback. */
  private showCapacityNotice(text: string): void {
    if (!this.capacityNotice) return;
    this.capacityNotice.textContent = text;
    this.capacityNotice.hidden = false;
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => this.hideCapacityNotice(), 5000);
  }

  private hideCapacityNotice(): void {
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.noticeTimer = null;
    if (this.capacityNotice) this.capacityNotice.hidden = true;
  }

  private showChip(chip: HTMLElement | null, count: number): void {
    if (!chip) return;
    chip.hidden = count === 0;
    const number = chip.querySelector('.chip-count');
    if (number && number.textContent !== String(count)) number.textContent = String(count);
  }

  private writeBanner(alert: AttackAlert): void {
    const { map } = this.deps.simulation;
    const where = DIRECTION_TEXT[compass(alert.x, alert.y, map.width, map.height)]();
    const text = alert.kind === 'base' ? KIND_TEXT.base() : `${KIND_TEXT[alert.kind]()} · ${where}`;
    const target = this.banner?.querySelector('#alert-text');
    if (target && target.textContent !== text) target.textContent = text;
  }

  /** Space: the newest attack, then older ones. */
  jumpToAlert(): boolean {
    const alert = this.attacks.jump(this.deps.simulation.clock.ticks);
    if (!alert) return false;
    this.deps.focus(alert.x, alert.y);
    return true;
  }

  /** The key for idle workers: selects the next one and brings the camera to it. */
  jumpToIdleWorker(): boolean {
    this.idleWorkers = idleCivilians(this.deps.simulation, this.deps.side);
    const unit = nextAfter(this.idleWorkers, this.lastWorkerId);
    if (!unit) return false;
    this.lastWorkerId = unit.id;
    this.deps.focus(unit.x, unit.y);
    this.deps.select([unit.id]);
    return true;
  }

  jumpToIdleBarracks(): boolean {
    this.idleBarracks = this.barracks.list(this.deps.simulation, this.deps.side);
    const building = nextAfter(this.idleBarracks, this.lastBarracksId);
    if (!building) return false;
    this.lastBarracksId = building.id;
    this.deps.focus(building.x + Math.floor(building.width / 2), building.y + Math.floor(building.height / 2));
    this.deps.select([building.id]);
    return true;
  }

  private reset(): void {
    this.hideCapacityNotice();
    for (const chip of [this.chipWorkers, this.chipBarracks, this.banner]) if (chip) chip.hidden = true;
    document.querySelector('.population-pill')?.classList.remove('is-full');
  }
}
