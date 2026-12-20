import type { Point, Team } from '../../map/MapGrid';
import type { BuildingKind, Stance, UnitKind } from '../entities/EntityStore';

export interface MoveCommand {
  type: 'move';
  team: Team;
  unitId: string;
  destination: Point;
  attackMove?: boolean;
  /** The cell the player clicked, when the order was moved to the closest ground. Only recorded. */
  requested?: Point;
}

export interface AttackMoveCommand {
  type: 'attack-move';
  team: Team;
  unitId: string;
  destination: Point;
  requested?: Point;
}

export interface WorkCommand {
  type: 'mine' | 'gather';
  team: Team;
  unitId: string;
  target: Point;
}

export interface BuildCommand {
  type: 'build';
  team: Team;
  builderId: string;
  buildingKind: Extract<BuildingKind, 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower' | 'lookout'>;
  position: Point;
}

export interface BuildLineCommand {
  type: 'build-line';
  team: Team;
  builderId: string;
  buildingKind: 'barricade';
  cells: Point[];
}

export interface ProduceCommand {
  type: 'produce';
  team: Team;
  buildingId: string;
  unitKind: UnitKind;
}

export interface AttackCommand {
  type: 'attack';
  team: Team;
  unitId: string;
  targetId: string;
}

export interface RepairCommand {
  type: 'repair';
  team: Team;
  builderId: string;
  buildingId: string;
}

export interface SetRallyPointCommand {
  type: 'set-rally-point';
  team: Team;
  buildingId: string;
  point: Point | null;
  requested?: Point;
}

/** Sets (or clears, with null) the retreat point of one worker or builder. */
export interface SetSafePointCommand {
  type: 'set-safe-point';
  team: Team;
  unitId: string;
  point: Point | null;
}

/** Sends one worker or builder to its own safe point. */
export interface RetreatToSafePointCommand {
  type: 'retreat-to-safe-point';
  team: Team;
  unitId: string;
}

/** Sends an archer into a tower. */
export interface GarrisonCommand {
  type: 'garrison';
  team: Team;
  unitId: string;
  buildingId: string;
}

export interface UngarrisonCommand {
  type: 'ungarrison';
  team: Team;
  buildingId: string;
}

/** What a side does with a village it has just won. The first choice a side makes is final. */
export type VillageChoice = 'colonize' | 'ally';

export interface VillageChoiceCommand {
  type: 'village-choice';
  team: Team;
  villageId: string;
  choice: VillageChoice;
}

/**
 * Pays for a work of a village the side holds. Without `upgradeKind` it is the next one in the
 * default order; with it, the player picks any work the village still lacks.
 */
export interface VillageUpgradeCommand {
  type: 'village-upgrade';
  team: Team;
  villageId: string;
  upgradeKind?: 'tower' | 'barracks' | 'goldmine';
}

/** A hypnotist takes control of one enemy unit. */
export interface HypnotizeCommand {
  type: 'hypnotize';
  team: Team;
  unitId: string;
  targetId: string;
}

export interface SetStanceCommand {
  type: 'set-stance';
  team: Team;
  unitId: string;
  stance: Stance;
}

/** Names a unit commander of a new platoon; the units made from now on join it. */
export interface SetCommanderCommand {
  type: 'set-commander';
  team: Team;
  unitId: string;
}

/** Gathers the chosen units (at most 12) into a platoon; the first one is its commander. */
export interface FormPlatoonCommand {
  type: 'form-platoon';
  team: Team;
  unitIds: string[];
}

/** Puts a platoon on defence (it holds the ground around the base) or back on attack. */
export interface SetPlatoonModeCommand {
  type: 'set-platoon-mode';
  team: Team;
  platoonId: number;
  mode: 'attack' | 'defense';
}

/** Sends the whole platoon back to the base. Once it is there it takes new units again. */
export interface RetreatPlatoonCommand {
  type: 'retreat-platoon';
  team: Team;
  platoonId: number;
}

export type GameCommand =
  | SetSafePointCommand
  | RetreatToSafePointCommand
  | SetStanceCommand
  | MoveCommand
  | AttackMoveCommand
  | WorkCommand
  | BuildCommand
  | BuildLineCommand
  | ProduceCommand
  | AttackCommand
  | RepairCommand
  | SetRallyPointCommand
  | GarrisonCommand
  | UngarrisonCommand
  | VillageChoiceCommand
  | VillageUpgradeCommand
  | HypnotizeCommand
  | SetCommanderCommand
  | FormPlatoonCommand
  | SetPlatoonModeCommand
  | RetreatPlatoonCommand;

export type CommandFailureReason =
  | 'game-over'
  | 'missing-prerequisite-building'
  | 'unknown-unit'
  | 'wrong-owner'
  | 'unsupported-building'
  | 'cooldown'
  | 'invalid-destination'
  | 'no-path'
  | 'already-there'
  | 'not-worker'
  | 'not-builder'
  | 'wrong-terrain'
  | 'mine-full'
  | 'unknown-building'
  | 'not-archer'
  | 'tower-occupied'
  | 'tower-empty'
  | 'under-construction'
  | 'invalid-unit-kind'
  | 'unit-cap-reached'
  | 'civilian-capacity-reached'
  | 'military-capacity-reached'
  | 'insufficient-coins'
  | 'insufficient-wood'
  | 'insufficient-stone'
  | 'building-limit-reached'
  | 'building-at-max-hp'
  | 'invalid-position'
  | 'out-of-build-range'
  | 'blocked'
  | 'unexplored'
  | 'cannot-attack'
  | 'target-not-found'
  | 'target-friendly'
  | 'target-not-visible'
  | 'out-of-range'
  | 'not-a-village'
  | 'no-choice-pending'
  | 'upgrade-unavailable'
  | 'upgrade-in-progress'
  | 'not-civilian'
  | 'no-safe-point'
  | 'not-hypnotist'
  | 'target-immune'
  | 'platoons-off'
  | 'not-platoon-unit'
  | 'too-many-units'
  | 'platoon-defending'
  | 'unknown-platoon';

export type CommandResult =
  | { accepted: true }
  | { accepted: false; reason: CommandFailureReason };
