import { euclid } from '../../map/euclid';
import { BALANCE } from '../../config/balance';
import type { Team } from '../../map/MapGrid';
import type { EntityStore, UnitEntity, UnitKind } from '../entities/EntityStore';
import type { CommandResult, FormPlatoonCommand, RetreatPlatoonCommand, SetCommanderCommand, SetPlatoonModeCommand } from '../commands/MoveCommand';

/** Platoon size rules: a platoon is up to 12 units; any size may leave the base. */
export const PLATOON = {
  max: 12,
  /**
   * The ground around the base that is free to move on in any number. Not the building radius
   * (80 cells, nearly half the map): the lock would hardly ever bind.
   */
  baseAreaRadius: 30,
  /** A platoon on defence stays inside this many cells of the base: it does not leave or chase beyond it. */
  defenseRadius: 10,
} as const;

/** The scout walks alone; workers and builders are civilians. Everyone else fights in a platoon. */
export function canJoinPlatoon(kind: UnitKind): boolean {
  return kind !== 'scout' && kind !== 'worker' && kind !== 'builder';
}

export interface Platoon {
  readonly id: number;
  readonly team: Team;
  commanderId: string;
  /** Oldest first, so the next commander is always the first member left. */
  memberIds: string[];
  mode: 'attack' | 'defense';
}

/**
 * Groups the fighting units into platoons. The first unit made is the commander of the first
 * platoon and the ones that follow join it, until the player names another commander: that opens a
 * new platoon, which then takes the new units. A platoon that has left the base takes none; it
 * receives units again once it is back. Off by default: only the game turns it on, so training and
 * leagues keep the rules the computer was trained on.
 */
export class PlatoonSystem {
  enabled = false;
  /** Sides that use platoons. The game gives them to the player only; the computer joins later. */
  teams = new Set<Team>(['blue', 'red']);
  private explicitTeams = false;
  /** Sides whose small platoons at the base are merged on their own (the computer's; the player keeps what he formed). */
  private readonly mergeTeams = new Set<Team>();
  private nextId = 1;
  private readonly platoons = new Map<number, Platoon>();
  private readonly platoonByUnit = new Map<string, number>();
  private readonly receiving = new Map<Team, number>();
  /** Platoons on their way back: each takes new units again once its commander is inside the base area. */
  private readonly retreating = new Set<number>();

  constructor(
    private readonly entities: EntityStore,
    /** Units that appear without being made at a barracks, such as an allied village's levy. */
    private readonly isLevy: (unitId: string) => boolean = () => false,
  ) {}

  /** Called when a barracks finishes a unit. */
  onProduced(unit: UnitEntity): void {
    const team = unit.team as Team;
    if (!this.on(team) || !canJoinPlatoon(unit.kind) || this.isLevy(unit.id)) return;
    const open = this.receivingPlatoon(team);
    if (open) this.add(open, unit.id);
    else this.open(team, [unit.id]);
  }

  /** Turns platoons on for one side only (the computer's), leaving the other side on the old rules. */
  useFor(team: Team): void {
    this.enabled = true;
    if (!this.explicitTeams) {
      this.teams = new Set();
      this.explicitTeams = true;
    }
    this.teams.add(team);
  }

  /** Makes the team's platoons that sit below six at the base gather into one, so they can leave together. */
  mergeSmallFor(team: Team): void {
    this.mergeTeams.add(team);
  }

  private on(team: Team): boolean {
    return this.enabled && this.teams.has(team);
  }

  all(team?: Team): readonly Platoon[] {
    return [...this.platoons.values()].filter((platoon) => team === undefined || platoon.team === team);
  }

  get(id: number): Platoon | undefined {
    return this.platoons.get(id);
  }

  platoonOf(unitId: string): Platoon | undefined {
    const id = this.platoonByUnit.get(unitId);
    return id === undefined ? undefined : this.platoons.get(id);
  }

  /** Player naming a unit commander: a new platoon opens around it and takes the units made from now on. */
  setCommander(command: SetCommanderCommand): CommandResult {
    const unit = this.playerUnit(command.team, command.unitId);
    if ('accepted' in unit) return unit;
    const current = this.platoonOf(unit.id);
    if (current && current.commanderId === unit.id) {
      this.receiving.set(command.team, current.id);
      return { accepted: true };
    }
    this.open(command.team, [unit.id]);
    return { accepted: true };
  }

  /** Player gathering the chosen units into a platoon of their own; the first one is the commander. */
  form(command: FormPlatoonCommand): CommandResult {
    if (!this.on(command.team)) return { accepted: false, reason: 'platoons-off' };
    const ids = [...new Set(command.unitIds)];
    if (ids.length === 0) return { accepted: false, reason: 'unknown-unit' };
    if (ids.length > PLATOON.max) return { accepted: false, reason: 'too-many-units' };
    for (const id of ids) {
      const unit = this.playerUnit(command.team, id);
      if ('accepted' in unit) return unit;
    }
    this.open(command.team, ids);
    return { accepted: true };
  }

  /** Drops the dead and the ones who changed sides, and hands the command on when the commander is gone. */
  update(): void {
    if (!this.enabled) return;
    for (const platoon of [...this.platoons.values()]) {
      for (const id of [...platoon.memberIds]) {
        const unit = this.entities.get(id);
        if (!unit || unit.category !== 'unit' || unit.hp <= 0 || unit.team !== platoon.team) this.remove(platoon, id);
      }
    }
    for (const id of [...this.retreating]) {
      const platoon = this.platoons.get(id);
      if (!platoon) this.retreating.delete(id);
      else if (this.isAtBase(platoon)) {
        this.retreating.delete(id);
        if (platoon.memberIds.length < PLATOON.max) this.receiving.set(platoon.team, platoon.id);
      }
    }
    for (const team of this.mergeTeams) if (this.on(team)) this.mergeSmall(team);
  }

  /**
   * Platoons below the cohesion size that are all inside the base area fold into the biggest of them, up to twelve.
   * Nothing stops a small group from leaving, but a bigger one marches faster: this keeps units made
   * while another platoon was out or retreating from ending up in groups of one to four.
   */
  private mergeSmall(team: Team): void {
    const small = this.all(team)
      .filter((p) => p.memberIds.length < BALANCE.platoons.cohesionMinUnits && !this.retreating.has(p.id) && this.isAtBase(p))
      .sort((a, b) => b.memberIds.length - a.memberIds.length);
    if (small.length < 2) return;
    const target = small[0];
    for (const other of small.slice(1)) {
      for (const id of [...other.memberIds]) {
        if (target.memberIds.length >= PLATOON.max) return;
        this.remove(other, id);
        this.add(target, id);
      }
    }
    this.receiving.set(team, target.id);
  }

  /** Whether a cell lies inside the team's base area, the ground that is free to move on in any number. */
  inBaseArea(team: Team, x: number, y: number): boolean {
    const base = this.entities.get(`${team}-base`);
    if (!base || base.category !== 'building') return false;
    return euclid(x - (base.x + (base.width - 1) / 2), y - (base.y + (base.height - 1) / 2))
      <= PLATOON.baseAreaRadius;
  }

  /** Player putting a platoon on defence or back on attack. */
  setMode(command: SetPlatoonModeCommand): CommandResult {
    if (!this.on(command.team)) return { accepted: false, reason: 'platoons-off' };
    const platoon = this.platoons.get(command.platoonId);
    if (!platoon) return { accepted: false, reason: 'unknown-platoon' };
    if (platoon.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    platoon.mode = command.mode;
    return { accepted: true };
  }

  /** Player calling a platoon back. The caller then walks the members home. */
  retreat(command: RetreatPlatoonCommand): CommandResult {
    if (!this.on(command.team)) return { accepted: false, reason: 'platoons-off' };
    const platoon = this.platoons.get(command.platoonId);
    if (!platoon) return { accepted: false, reason: 'unknown-platoon' };
    if (platoon.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    if (this.isAtBase(platoon)) this.receiving.set(platoon.team, platoon.id);
    else this.retreating.add(platoon.id);
    return { accepted: true };
  }

  /** Whether a cell lies inside the ground a platoon on defence holds. */
  inDefenseArea(team: Team, x: number, y: number): boolean {
    const base = this.entities.get(`${team}-base`);
    if (!base || base.category !== 'building') return false;
    return euclid(x - (base.x + (base.width - 1) / 2), y - (base.y + (base.height - 1) / 2)) <= PLATOON.defenseRadius;
  }

  /** A unit of a platoon on defence may not be sent, nor go by itself, to a cell outside the defended ground. */
  defenseBlocks(unitId: string, x: number, y: number): boolean {
    const platoon = this.platoonOf(unitId);
    return !!platoon && this.on(platoon.team) && platoon.mode === 'defense' && !this.inDefenseArea(platoon.team, x, y);
  }

  /** Whether the platoon's commander stands inside the base area. */
  isAtBase(platoon: Platoon): boolean {
    const commander = this.entities.get(platoon.commanderId);
    return !!commander && this.inBaseArea(platoon.team, commander.x, commander.y);
  }

  /** Whether the platoon is big enough for the cohesive march. */
  isComplete(platoon: Platoon): boolean {
    return platoon.memberIds.length >= BALANCE.platoons.cohesionMinUnits;
  }

  /**
   * The positive incentive: a unit of a complete platoon (6+ alive), out of immediate contact with
   * enemies and within a few cells of its living commander, marches faster. 1 means no bonus.
   */
  marchMultiplier(unit: UnitEntity): number {
    const platoon = this.platoonOf(unit.id);
    if (!platoon || !this.on(platoon.team) || !this.isComplete(platoon)) return 1;
    const commander = this.entities.get(platoon.commanderId);
    if (!commander || commander.category !== 'unit' || commander.hp <= 0) return 1;
    if (euclid(unit.x - commander.x, unit.y - commander.y) > BALANCE.platoons.cohesionRadius) return 1;
    // Immediate contact: any opposing unit or building within a few cells.
    const inContact = this.entities.nearby(unit.x, unit.y, 3)
      .some((other) => other.team !== unit.team && other.hp > 0);
    return inContact ? 1 : BALANCE.platoons.marchSpeedMultiplier;
  }

  private receivingPlatoon(team: Team): Platoon | null {
    const id = this.receiving.get(team);
    const platoon = id === undefined ? undefined : this.platoons.get(id);
    if (!platoon || platoon.memberIds.length >= PLATOON.max || !this.isAtBase(platoon)) return null;
    return platoon;
  }

  private playerUnit(team: Team, unitId: string): UnitEntity | { accepted: false; reason: 'platoons-off' | 'unknown-unit' | 'wrong-owner' | 'not-platoon-unit' } {
    if (!this.on(team)) return { accepted: false, reason: 'platoons-off' };
    const unit = this.entities.get(unitId);
    if (!unit || unit.category !== 'unit' || unit.hp <= 0) return { accepted: false, reason: 'unknown-unit' };
    if (unit.team !== team) return { accepted: false, reason: 'wrong-owner' };
    if (!canJoinPlatoon(unit.kind)) return { accepted: false, reason: 'not-platoon-unit' };
    return unit;
  }

  private open(team: Team, unitIds: string[]): Platoon {
    for (const id of unitIds) {
      const old = this.platoonOf(id);
      if (old) this.remove(old, id);
    }
    const platoon: Platoon = { id: this.nextId, team, commanderId: unitIds[0], memberIds: [...unitIds], mode: 'attack' };
    this.nextId += 1;
    this.platoons.set(platoon.id, platoon);
    for (const id of unitIds) this.platoonByUnit.set(id, platoon.id);
    this.receiving.set(team, platoon.id);
    return platoon;
  }

  private add(platoon: Platoon, unitId: string): void {
    platoon.memberIds.push(unitId);
    this.platoonByUnit.set(unitId, platoon.id);
  }

  private remove(platoon: Platoon, unitId: string): void {
    platoon.memberIds = platoon.memberIds.filter((id) => id !== unitId);
    if (this.platoonByUnit.get(unitId) === platoon.id) this.platoonByUnit.delete(unitId);
    if (platoon.memberIds.length === 0) {
      this.platoons.delete(platoon.id);
      this.retreating.delete(platoon.id);
      if (this.receiving.get(platoon.team) === platoon.id) this.receiving.delete(platoon.team);
    } else if (platoon.commanderId === unitId) {
      platoon.commanderId = platoon.memberIds[0];
    }
  }
}
