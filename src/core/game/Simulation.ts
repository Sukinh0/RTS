import { euclid } from '../../map/euclid';
import { FixedStepClock } from './FixedStepClock';
import { PerformanceMonitor } from './PerformanceMonitor';
import { SeededRng } from './SeededRng';
import { matchMap } from '../../config/map';
import { MapGrid, type Point } from '../../map/MapGrid';
import { EntityStore, type BuildingEntity, type UnitEntity, type UnitKind } from '../entities/EntityStore';
import { BALANCE } from '../../config/balance';
import type { CommandResult, GameCommand, AttackMoveCommand, MoveCommand, SetSafePointCommand, RetreatToSafePointCommand } from '../commands/MoveCommand';
import { dispatchGroupMove } from '../commands/dispatchGroupMove';
import { MovementSystem } from '../systems/MovementSystem';
import { FogOfWar } from '../systems/FogOfWar';
import { EconomySystem, type TeamStock } from '../systems/EconomySystem';
import { ConstructionSystem } from '../systems/ConstructionSystem';
import { ProductionSystem, isCivilianUnit } from '../systems/ProductionSystem';
import { ForestCoverSystem } from '../systems/ForestCoverSystem';
import { PlatoonSystem } from '../systems/PlatoonSystem';
import { CombatSystem } from '../systems/CombatSystem';
import { StanceSystem } from '../systems/StanceSystem';
import { GarrisonSystem } from '../systems/GarrisonSystem';
import { VillageSystem } from '../systems/VillageSystem';
import { SanctuarySystem } from '../races/SanctuarySystem';
import { VillageUpgradeSystem } from '../races/VillageUpgradeSystem';
import { RaceAbilitySystem } from '../races/RaceAbilitySystem';
import { MarchEngagementSystem, findBlockingEnemyStructure } from '../systems/MarchEngagementSystem';
import { FormationController } from '../formations/FormationController';
import { DEFAULT_STRATEGY, type AIStrategy } from '../ai/AIStrategy';
import { AIController, type TeamController } from '../ai/AIController';
import { FabioController, type CompositionFloors, type FabioTuning } from '../ai/FabioController';
import type { Team } from '../../map/MapGrid';
import { applyRaceToUnit, RACE_CONFIG, buildingCost, buildingSight, economyMultiplier, raceOf, unitCost, uniqueUnitOf, type Race, type TeamRaces } from '../races/races';
import { MatchStats, type MatchStatsSnapshot } from './MatchStats';

export interface GameResult {
  winner: Team;
  loser: Team;
  elapsedTicks: number;
  /** Set when the match ended without a base falling. */
  reason?: 'surrender' | 'abandon';
  blueUnits: number;
  redUnits: number;
  blueCoins: number;
  redCoins: number;
  blueWood: number;
  redWood: number;
  blueStone: number;
  redStone: number;
  stats: MatchStatsSnapshot;
}

/** Holds the seed so the fields below can already use it when they are created. */
class SeededMatch {
  constructor(readonly seed: number) {}
}

/** Headless simulation entry point. Gameplay systems will attach here by phase. */
export class Simulation extends SeededMatch {
  readonly diagnostics = new PerformanceMonitor();
  readonly races: TeamRaces = { blue: null, red: null };
  readonly clock = new FixedStepClock();
  readonly rng: SeededRng;
  // Bases are drawn from the match seed: read positions from here, never from the map file.
  readonly map: MapGrid = new MapGrid(matchMap(this.seed));
  readonly entities: EntityStore = new EntityStore(this.map);
  readonly movement: MovementSystem = new MovementSystem(this.entities);
  readonly formations: FormationController;
  readonly fog = new FogOfWar(this.map, this.entities);
  readonly teams: TeamStock = {
    blue: {
      coins: Math.round(BALANCE.startingState.coins),
      wood: Math.round(BALANCE.startingState.wood),
      stone: Math.round(BALANCE.startingState.stone ?? 0),
    },
    red: {
      coins: Math.round(BALANCE.startingState.coins),
      wood: Math.round(BALANCE.startingState.wood),
      stone: Math.round(BALANCE.startingState.stone ?? 0),
    },
  };
  readonly economy = new EconomySystem(this.entities, this.movement, this.fog, this.teams);
  readonly construction = new ConstructionSystem(this.entities, this.movement, this.fog, this.teams);
  readonly production = new ProductionSystem(this.entities, this.teams, this.fog);
  readonly forestCover = new ForestCoverSystem(this.entities, this.map,
    (unit) => this.economy.taskFor(unit.id) !== null || this.construction.taskFor(unit.id) !== null
      || this.abilities.channelOf(unit.id, this.clock.ticks) !== null);
  readonly platoons = new PlatoonSystem(this.entities, (id) => this.villages.isLevy(id));
  readonly combat: CombatSystem;
  readonly engagements = new MarchEngagementSystem(this);
  readonly stances = new StanceSystem(this);
  readonly garrisons = new GarrisonSystem(this.entities, this.movement, (unit) => {
    this.movement.cancel(unit.id);
    this.formations.removeUnit(unit.id);
    this.engagements.cancel(unit.id);
    this.combat.cancel(unit.id);
    for (const ai of this.aiControllers.values()) {
      if (this.fog.isEntityVisible(ai.team, unit)) ai.memory.lastSeenEnemies.delete(unit.id);
    }
  });
  readonly villages = new VillageSystem(
    this.entities, this.teams,
    (unit, village) => {
      this.fog.update();
      // The village's own rally point wins; otherwise the troops gather in front of the base.
      const rally = this.production.getRallyPoint(village.id);
      if (rally) {
        dispatchGroupMove(this, unit.team, [unit.id], rally);
        return;
      }
      const base = this.entities.get(`${unit.team}-base`);
      if (base && base.category === 'building') dispatchGroupMove(this, unit.team, [unit.id], [base.x + (unit.team === 'blue' ? base.width + 2 : -2), base.y + 1]);
    },
  );
  readonly upgrades = new VillageUpgradeSystem(this.entities, this.villages, this.teams, this.races);
  readonly sanctuaries = new SanctuarySystem(this.entities, this.villages, this.races);
  readonly abilities: RaceAbilitySystem = new RaceAbilitySystem(this.entities, {
    canSee: (team, unit) => this.fog.isEntityVisible(team, unit),
    roomFor: (team, unit) => {
      const capacity = this.production.getCapacity(team);
      if (capacity.totalUnits + capacity.totalQueued >= capacity.maxTotalUnits) return 'unit-cap-reached';
      if (isCivilianUnit(unit.kind)) {
        return capacity.civilianUnits + capacity.civilianQueued >= capacity.civilianCapacity ? 'civilian-capacity-reached' : null;
      }
      if (this.villages.isLevy(unit.id)) return null;
      return capacity.militaryUnits + capacity.militaryQueued >= capacity.militaryCapacity ? 'military-capacity-reached' : null;
    },
    halt: (unit) => this.dropOrders(unit),
    approach: (unit, target, range, tick) => this.approach(unit, target, range, tick),
    convert: (unit, team) => {
      this.dropOrders(unit);
      for (const ai of this.aiControllers.values()) ai.memory.lastSeenEnemies.delete(unit.id);
      if (this.villages.isLevy(unit.id)) this.villages.release(unit.id);
      this.entities.changeUnitOwner(unit, team);
      this.fog.update();
    },
  });
  readonly aiControllers = new Map<Team, TeamController>();
  readonly stats = new MatchStats();
  result: GameResult | null = null;

  private dropOrders(unit: UnitEntity): void {
    this.formations.removeUnit(unit.id);
    this.movement.cancel(unit.id);
    this.garrisons.cancel(unit.id);
    this.engagements.cancel(unit.id);
    this.combat.cancel(unit.id);
    this.economy.cancel(unit.id);
    this.construction.cancel(unit.id);
    unit.attackMoveTarget = null;
  }

  /** What a side built by the reach of a village goes to whoever takes the village. */
  private handOverBuildings(village: BuildingEntity, team: Team): void {
    for (const building of this.entities.all()) {
      if (building.category !== 'building' || building.anchor !== village.id || building.team === team) continue;
      const loser = building.team as Team;
      if (building.garrison) this.garrisons.leave({ type: 'ungarrison', team: loser, buildingId: building.id });
      if (building.garrison) { // no room around the tower: the archer falls with it
        this.stats.killed(loser, building.garrison.kind);
        building.garrison = null;
      }
      this.construction.abandonWorksOn(building.id);
      this.production.cancel(building.id);
      this.production.clearRallyPoint(building.id);
      this.entities.changeBuildingOwner(building, team);
    }
  }

  /** Marches a unit to the nearest free cell within `range` of the target that it can walk to. */
  private approach(unit: UnitEntity, target: UnitEntity, range: number, tick: number): boolean {
    const reach = Math.floor(range);
    const cells: [number, number][] = [];
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const x = target.x + dx;
        const y = target.y + dy;
        if (euclid(dx, dy) <= range && this.map.contains(x, y)
          && this.entities.isFreeForUnit(x, y, unit.id)) cells.push([x, y]);
      }
    }
    cells.sort((a, b) => euclid(a[0] - unit.x, a[1] - unit.y) - euclid(b[0] - unit.x, b[1] - unit.y));
    return cells.some((destination) => this.movement.issue(
      { type: 'move', team: unit.team as Team, unitId: unit.id, destination }, tick).accepted);
  }

  /** A side picks its race before the match starts. */
  setRace(team: Team, race: Race | null): void {
    if (this.clock.ticks > 0) throw new Error('A race can only be chosen before the match starts');
    this.races[team] = race;
    // The sight rule reads the races, so what the buildings see has to be worked out again.
    this.fog.invalidateBuildingSight();
    this.fog.update();
  }

  constructor(seed: number, enableRedAI = false) {
    super(seed);
    this.map.diagnostics = this.diagnostics;
    this.entities.onUnitCreated = (unit) => applyRaceToUnit(unit, this.races[unit.team]);
    this.fog.setSightRule((owner, radius) => buildingSight(raceOf(this.races, owner), radius));
    this.economy.setSpeedRule((team) => economyMultiplier(this.races[team]));
    this.construction.setCostRule((team, kind) => buildingCost(this.races[team], kind));
    this.production.setCostRule((team, kind) => unitCost(this.races[team], kind));
    this.production.setUniqueUnitRule((team) => uniqueUnitOf(this.races[team]));
    this.rng = new SeededRng(seed);
    this.formations = new FormationController(this);
    this.movement.setSpeedLimitProvider((unit) => this.formations.getEffectiveSpeed(unit));
    this.combat = new CombatSystem(this.entities, this.fog, (entity) => {
      if (entity.category === 'unit') {
        for (const ai of this.aiControllers.values()) {
          if (this.fog.isEntityVisible(ai.team, entity)) ai.memory.lastSeenEnemies.delete(entity.id);
        }
        // A unit a neutral village shot down is nobody's kill.
        if (this.combat.killerOf(entity.id) !== 'neutral') this.stats.killed(entity.team, entity.kind);
        this.formations.handleUnitDeath(entity.id);
      }
      this.movement.cancel(entity.id);
      this.garrisons.cancel(entity.id);
      // The archer inside falls with the tower.
      if (entity.category === 'building' && entity.garrison) {
        this.stats.killed(entity.team as Team, entity.garrison.kind);
        entity.garrison = null;
      }
      this.economy.cancel(entity.id);
      this.construction.cancel(entity.id);
      this.production.cancel(entity.id);
      this.engagements.cancel(entity.id);
      if (entity.category === 'building' && entity.kind === 'base' && !this.result) {
        this.finish(entity.team === 'blue' ? 'red' : 'blue');
      }
    }, () => this.result !== null);
    this.combat.setAttackSpeedRule((unit) => this.abilities.attackSpeed(unit));
    this.combat.setVillages({
      shotOf: (village) => this.villages.shotOf(village),
      fall: (village, team) => { this.villages.fall(village, team, this.clock.ticks); this.fog.update(); },
    });
    this.production.setFreeOfCapacity((id) => this.villages.isLevy(id));
    this.villages.setRaceRule((team) => this.races[team]);
    this.villages.setLevyBonus((id) => this.upgrades.levyBonus(id));
    this.villages.onFall((village, team) => {
      this.production.clearRallyPoint(village.id); // the new owner chooses his own
      for (const building of this.upgrades.handOver(village.id, team)) this.production.cancel(building.id);
      this.handOverBuildings(village, team);
    });
    this.production.setIdleBuildings((building) => this.upgrades.isIdle(building));
    this.upgrades.setOnBuilt(() => this.fog.update());
    this.villages.create(this.map.definition);
    this.production.setOnUnitSpawned((unit, _building, rally) => {
      dispatchGroupMove(this, unit.team, [unit.id], rally);
    });
    this.production.setOnUnitProduced((unit) => {
      this.stats.produced(unit.team, unit.kind);
      this.platoons.onProduced(unit);
    });
    this.fog.update();
    if (enableRedAI) {
      this.enableAI('red');
    }
  }

  get redAI(): AIController | undefined {
    return this.strategyAI('red');
  }

  get blueAI(): AIController | undefined {
    return this.strategyAI('blue');
  }

  private strategyAI(team: Team): AIController | undefined {
    const controller = this.aiControllers.get(team);
    return controller instanceof AIController ? controller : undefined;
  }

  /** The scripted opponent that plays like Fabio. */
  enableFabio(
    team: Team = 'red',
    { tuning, intervalTicks, startDelayTicks, platoons, floors }:
    { tuning?: Readonly<FabioTuning>; intervalTicks?: number; startDelayTicks?: number; platoons?: boolean; floors?: CompositionFloors } = {},
  ): FabioController {
    if (platoons) {
      this.platoons.useFor(team);
      this.platoons.mergeSmallFor(team);
    }
    const controller = new FabioController(this, team, tuning, intervalTicks, startDelayTicks, floors);
    this.aiControllers.set(team, controller);
    if (this.diagnostics.enabled) this.diagnostics.watch(controller, 'update', 'ai');
    return controller;
  }

  enableAI(
    team: Team = 'red', strategy: Readonly<AIStrategy> = DEFAULT_STRATEGY,
    timing: { intervalTicks?: number; startDelayTicks?: number } = {},
  ): AIController {
    const controller = new AIController(this, team, strategy, timing.intervalTicks, timing.startDelayTicks);
    this.aiControllers.set(team, controller);
    if (this.diagnostics.enabled) this.diagnostics.watch(controller, 'update', 'ai');
    return controller;
  }

  setDiagnostics(enabled: boolean): void {
    this.diagnostics.disable();
    if (!enabled) return;
    const monitor = this.diagnostics;
    monitor.enable();
    monitor.watch(this, 'advance', 'simulation');
    for (const key of ['movement', 'fog', 'economy', 'construction', 'production', 'engagements', 'formations', 'stances', 'combat'] as const) {
      monitor.watch(this[key], 'update', key);
    }
    for (const controller of this.aiControllers.values()) monitor.watch(controller, 'update', 'ai');
    monitor.watch(this.entities, 'isFreeForUnit', 'collisionChecks', true);
    monitor.watch(this.entities, 'moveUnit', 'collisions');
    monitor.watch(this.entities, 'nearby', 'spatialQueries');
    monitor.watch(this.map, 'hasStaticConnection', 'connectivity');
    monitor.watch(this.movement, 'issue', 'moveCommands');
  }

  gameSpeed = 1;
  aiPaused = false;

  addResources(team: Team, coins: number, wood: number, stone: number): void {
    this.teams[team].coins += coins;
    this.teams[team].wood += wood;
    this.teams[team].stone += stone;
  }

  instantSpawn(team: Team, kind: UnitKind, atX?: number, atY?: number): UnitEntity | null {
    const base = this.entities.get(team === 'blue' ? 'blue-base' : 'red-base');
    const startX = atX ?? (base?.x ? base.x + 3 : (team === 'blue' ? 30 : 170));
    const startY = atY ?? (base?.y ? base.y + 3 : 100);

    for (let r = 0; r <= 15; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = startX + dx;
          const y = startY + dy;
          if (this.map.contains(x, y) && this.entities.isFreeForUnit(x, y, '')) {
            const unit = this.entities.spawnUnit(team, kind, x, y);
            this.fog.update();
            return unit;
          }
        }
      }
    }
    return null;
  }

  /** The shieldbearer whose taunt has the unit right now: it is striking it, ordered to it or walking to it. */
  tauntHolding(unit: UnitEntity): UnitEntity | null {
    const taunter = this.combat.tauntFor(unit);
    if (!taunter) return null;
    const ordered = this.combat.manualTargetFor(unit.id);
    if (ordered === taunter.id || this.engagements.statusFor(unit.id)?.targetId === taunter.id
      || this.stances.statusFor(unit.id)?.targetId === taunter.id) return taunter;
    const striking = unit.moveTarget === null && (unit.stance !== 'passive' || ordered !== null);
    return striking && this.combat.distance(unit, taunter) <= unit.range ? taunter : null;
  }

  advance(deltaMs: number, maxSteps = Infinity): number {
    if (this.result) return 0;
    const effective = deltaMs * this.gameSpeed;
    return this.clock.advance(effective, () => {
      this.tick();
      return this.result === null;
    }, maxSteps);
  }

  /** Ends the match against `team`: it gave up, or left and did not come back. */
  surrender(team: Team, reason: 'surrender' | 'abandon' = 'surrender'): void {
    if (!this.result) this.finish(team === 'blue' ? 'red' : 'blue', reason);
  }

  private finish(winner: Team, reason?: GameResult['reason']): void {
    const units = this.entities.all().filter((item) => item.category === 'unit');
    this.result = {
      winner, loser: winner === 'blue' ? 'red' : 'blue', elapsedTicks: this.clock.ticks, ...(reason ? { reason } : {}),
      blueUnits: units.filter((item) => item.team === 'blue').length,
      redUnits: units.filter((item) => item.team === 'red').length,
      blueCoins: Math.round(this.teams.blue.coins),
      redCoins: Math.round(this.teams.red.coins),
      blueWood: Math.round(this.teams.blue.wood),
      redWood: Math.round(this.teams.red.wood),
      blueStone: Math.round(this.teams.blue.stone),
      redStone: Math.round(this.teams.red.stone),
      stats: this.stats.snapshot(),
    };
  }

  issueCommand(command: GameCommand): CommandResult {
    if (this.result) return { accepted: false, reason: 'game-over' };
    const result = this.dispatch(command);
    if (result.accepted && command.type !== 'hypnotize') {
      if ('unitId' in command) this.abilities.forget(command.unitId);
      if ('builderId' in command) this.abilities.forget(command.builderId);
    }
    return result;
  }

  private dispatch(command: GameCommand): CommandResult {
    if (command.type === 'move' || command.type === 'attack-move') {
      if (this.platoons.defenseBlocks(command.unitId, command.destination[0], command.destination[1])) {
        return { accepted: false, reason: 'platoon-defending' };
      }
    }
    if (command.type === 'attack') {
      const target = this.entities.get(command.targetId);
      if (target && this.platoons.defenseBlocks(command.unitId, target.x, target.y)) {
        return { accepted: false, reason: 'platoon-defending' };
      }
    }
    if ((command.type === 'move' || command.type === 'attack-move')
      && this.platoons.blocksLeaving(command.team, command.unitId, command.destination)) {
      return { accepted: false, reason: 'platoon-too-small' };
    }
    if (command.type === 'attack') {
      const target = this.entities.get(command.targetId);
      if (target && this.platoons.blocksLeaving(command.team, command.unitId, [target.x, target.y])) {
        return { accepted: false, reason: 'platoon-too-small' };
      }
    }
    if (command.type === 'retreat-platoon') {
      const result = this.platoons.retreat(command);
      const platoon = this.platoons.get(command.platoonId);
      if (result.accepted && platoon) this.sendHome(platoon.team, platoon.memberIds);
      return result;
    }
    if (command.type === 'set-platoon-mode') {
      const result = this.platoons.setMode(command);
      const platoon = this.platoons.get(command.platoonId);
      if (result.accepted && platoon && command.mode === 'defense') this.sendHome(platoon.team, platoon.memberIds);
      return result;
    }
    if (command.type === 'set-commander') return this.platoons.setCommander(command);
    if (command.type === 'form-platoon') return this.platoons.form(command);
    if (command.type === 'set-stance') return this.stances.issue(command);
    if (command.type === 'set-safe-point') return this.setSafePoint(command);
    if (command.type === 'retreat-to-safe-point') return this.retreatToSafePoint(command);
    if (command.type === 'village-choice') return this.villages.choose(command, this.clock.ticks);
    if (command.type === 'village-upgrade') {
      const result = this.upgrades.order(command, this.clock.ticks);
      if (result.accepted) this.stats.spent(command.team, RACE_CONFIG.villageUpgrades.cost, 0, 0);
      return result;
    }
    if (command.type === 'hypnotize') return this.abilities.hypnotize(command, this.clock.ticks);
    if (command.type === 'ungarrison') {
      const result = this.garrisons.leave(command);
      if (result.accepted) this.fog.update();
      return result;
    }
    if (command.type === 'garrison') {
      const result = this.garrisons.issue(command, this.clock.ticks);
      if (result.accepted) {
        const unit = this.entities.get(command.unitId);
        if (unit && unit.category === 'unit') unit.attackMoveTarget = null;
        this.formations.removeUnit(command.unitId);
        this.engagements.cancel(command.unitId);
        this.combat.cancel(command.unitId);
      }
      return result;
    }
    if (command.type === 'attack-move' || (command.type === 'move' && command.attackMove)) {
      return this.issueAttackMove(command);
    }
    if (command.type === 'move') {
      const formation = this.formations.getFormationForUnit(command.unitId);
      if (formation) {
        const slot = formation.slots.get(command.unitId);
        const matchesDest = slot && slot.destination[0] === command.destination[0] && slot.destination[1] === command.destination[1];
        const matchesCurrent = slot && slot.currentTarget[0] === command.destination[0] && slot.currentTarget[1] === command.destination[1];
        if (!matchesDest && !matchesCurrent) {
          this.formations.removeUnit(command.unitId);
        }
      }
      const result = this.movement.issue(command, this.clock.ticks);
      if (result.accepted) {
        const entity = this.entities.get(command.unitId);
        if (entity && entity.category === 'unit') {
          entity.attackMoveTarget = null;
        }
        this.garrisons.cancel(command.unitId);
        this.engagements.cancel(command.unitId);
        this.combat.cancel(command.unitId);
        this.economy.cancel(command.unitId);
        this.construction.cancel(command.unitId);
      }
      return result;
    }
    if (command.type === 'mine' || command.type === 'gather') {
      this.formations.removeUnit(command.unitId);
      const result = this.economy.issue(command, this.clock.ticks);
      if (result.accepted) {
        const entity = this.entities.get(command.unitId);
        if (entity && entity.category === 'unit') {
          entity.attackMoveTarget = null;
        }
        this.garrisons.cancel(command.unitId);
        this.engagements.cancel(command.unitId);
        this.combat.cancel(command.unitId);
        this.construction.cancel(command.unitId);
      }
      return result;
    }
    if (command.type === 'build') {
      const before = { ...this.teams[command.team] };
      const result = this.construction.issue(command, this.clock.ticks);
      if (result.accepted) {
        this.stats.spent(command.team, before.coins - this.teams[command.team].coins,
          before.wood - this.teams[command.team].wood,
          before.stone - this.teams[command.team].stone);
        const entity = this.entities.get(command.builderId);
        if (entity && entity.category === 'unit') {
          entity.attackMoveTarget = null;
        }
        this.engagements.cancel(command.builderId);
        this.combat.cancel(command.builderId);
        this.economy.cancel(command.builderId);
      }
      return result;
    }
    if (command.type === 'build-line') {
      const before = { ...this.teams[command.team] };
      const result = this.construction.issueBuildLine(command, this.clock.ticks);
      if (result.accepted) {
        this.stats.spent(command.team, before.coins - this.teams[command.team].coins,
          before.wood - this.teams[command.team].wood,
          before.stone - this.teams[command.team].stone);
        const entity = this.entities.get(command.builderId);
        if (entity && entity.category === 'unit') {
          entity.attackMoveTarget = null;
        }
        this.engagements.cancel(command.builderId);
        this.combat.cancel(command.builderId);
        this.economy.cancel(command.builderId);
      }
      return result;
    }
    if (command.type === 'repair') {
      const result = this.construction.issueRepair(command, this.clock.ticks);
      if (result.accepted) {
        const entity = this.entities.get(command.builderId);
        if (entity && entity.category === 'unit') {
          entity.attackMoveTarget = null;
        }
        this.engagements.cancel(command.builderId);
        this.combat.cancel(command.builderId);
        this.economy.cancel(command.builderId);
      }
      return result;
    }
    if (command.type === 'produce') {
      const before = { ...this.teams[command.team] };
      const result = this.production.issue(command);
      if (result.accepted) this.stats.spent(command.team, before.coins - this.teams[command.team].coins,
        before.wood - this.teams[command.team].wood,
        before.stone - this.teams[command.team].stone);
      return result;
    }
    if (command.type === 'attack') {
      this.formations.removeUnit(command.unitId);
      const result = this.combat.issue(command, this.clock.ticks);
      if (result.accepted) {
        const entity = this.entities.get(command.unitId);
        if (entity && entity.category === 'unit') {
          entity.attackMoveTarget = null;
        }
        this.garrisons.cancel(command.unitId);
        this.engagements.cancel(command.unitId);
        this.movement.cancel(command.unitId);
        this.economy.cancel(command.unitId);
        this.construction.cancel(command.unitId);
      }
      return result;
    }
    if (command.type === 'set-rally-point') {
      return this.production.setRallyPoint(command);
    }
    return { accepted: false, reason: 'invalid-destination' };
  }

  private civilianFor(unitId: string, team: Team): UnitEntity | CommandResult {
    const unit = this.entities.get(unitId);
    if (!unit || unit.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (unit.team !== team) return { accepted: false, reason: 'wrong-owner' };
    if (unit.kind !== 'worker' && unit.kind !== 'builder') return { accepted: false, reason: 'not-civilian' };
    return unit;
  }

  private setSafePoint(command: SetSafePointCommand): CommandResult {
    const unit = this.civilianFor(command.unitId, command.team);
    if (!('category' in unit)) return unit;
    if (command.point === null) {
      unit.safePoint = null;
      return { accepted: true };
    }
    const [x, y] = command.point;
    if (!this.map.contains(x, y)) return { accepted: false, reason: 'invalid-destination' };
    unit.safePoint = [x, y];
    return { accepted: true };
  }

  /** Walks to the safe point itself, or to the nearest free cell around it when it is taken. */
  private retreatToSafePoint(command: RetreatToSafePointCommand): CommandResult {
    const unit = this.civilianFor(command.unitId, command.team);
    if (!('category' in unit)) return unit;
    if (!unit.safePoint) return { accepted: false, reason: 'no-safe-point' };
    const [sx, sy] = unit.safePoint;
    let destination: Point | null = null;
    for (let radius = 0; radius <= 3 && !destination; radius++) {
      for (let dy = -radius; dy <= radius && !destination; dy++) {
        for (let dx = -radius; dx <= radius && !destination; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const x = sx + dx;
          const y = sy + dy;
          if (this.map.contains(x, y) && this.entities.isFreeForUnit(x, y, unit.id)) destination = [x, y];
        }
      }
    }
    if (!destination) return { accepted: false, reason: 'invalid-destination' };
    if (unit.x === destination[0] && unit.y === destination[1]) return { accepted: false, reason: 'already-there' };
    return this.dispatch({ type: 'move', team: command.team, unitId: unit.id, destination });
  }

  private issueAttackMove(command: AttackMoveCommand | (MoveCommand & { attackMove?: boolean })): CommandResult {
    const unit = this.entities.get(command.unitId);
    if (!unit || unit.category !== 'unit') return { accepted: false, reason: 'unknown-unit' };
    if (unit.team !== command.team) return { accepted: false, reason: 'wrong-owner' };
    const [x, y] = command.destination;
    const formation = this.formations.getFormationForUnit(command.unitId);
    if (formation) {
      const slot = formation.slots.get(command.unitId);
      const matchesDest = slot && slot.destination[0] === x && slot.destination[1] === y;
      const matchesCurrent = slot && slot.currentTarget[0] === x && slot.currentTarget[1] === y;
      if (!matchesDest && !matchesCurrent) {
        this.formations.removeUnit(command.unitId);
      }
    }
    if (!this.map.contains(x, y) || !this.entities.isFreeForUnit(x, y, unit.id)) {
      return { accepted: false, reason: 'invalid-destination' };
    }
    if (unit.x === x && unit.y === y) return { accepted: false, reason: 'already-there' };

    const moveRes = this.movement.issue({
      type: 'move',
      team: command.team,
      unitId: command.unitId,
      destination: [x, y],
      attackMove: true,
    }, this.clock.ticks);

    if (moveRes.accepted) {
      unit.attackMoveTarget = [x, y];
      this.garrisons.cancel(command.unitId);
      this.engagements.cancel(command.unitId);
      this.combat.cancel(command.unitId);
      this.economy.cancel(command.unitId);
      this.construction.cancel(command.unitId);
      return { accepted: true };
    }

    if (moveRes.reason === 'no-path' && unit.damage > 0) {
      const blocking = findBlockingEnemyStructure(this, unit, [x, y]);
      if (blocking) {
        unit.attackMoveTarget = [x, y];
        this.garrisons.cancel(command.unitId);
        this.engagements.cancel(command.unitId);
        this.combat.cancel(command.unitId);
        this.economy.cancel(command.unitId);
        this.construction.cancel(command.unitId);
        this.engagements.setTarget(unit.id, [x, y], blocking.id);
        return { accepted: true };
      }
    }

    return moveRes;
  }

  /** Sends the units that are outside the defended ground back to the front of the base. */
  private sendHome(team: Team, unitIds: readonly string[]): void {
    const base = this.entities.get(`${team}-base`);
    if (!base || base.category !== 'building') return;
    const away = unitIds.filter((id) => {
      const unit = this.entities.get(id);
      return unit && !this.platoons.inDefenseArea(team, unit.x, unit.y);
    });
    if (away.length === 0) return;
    dispatchGroupMove(this, team, away, [base.x + Math.floor(base.width / 2), base.y + base.height + 1]);
  }

  private tick(): void {
    if (this.movement.update(this.clock.ticks) > 0) this.fog.update();
    this.abilities.update(this.clock.ticks);
    this.platoons.update();
    const beforeEconomy = { blue: { ...this.teams.blue }, red: { ...this.teams.red } };
    this.economy.update(this.clock.ticks);
    this.villages.update(this.clock.ticks);
    // Inside the income snapshot, so what the village mines pay is counted once.
    this.upgrades.update(this.clock.ticks);
    this.sanctuaries.update(this.clock.ticks);
    for (const team of ['blue', 'red'] as const) {
      this.stats.collected(team, this.teams[team].coins - beforeEconomy[team].coins,
        this.teams[team].wood - beforeEconomy[team].wood,
        this.teams[team].stone - beforeEconomy[team].stone);
    }
    const beforeConstruction = { blue: { ...this.teams.blue }, red: { ...this.teams.red } };
    this.construction.update(this.clock.ticks);
    for (const team of ['blue', 'red'] as const) {
      const woodSpent = Math.round(beforeConstruction[team].wood - this.teams[team].wood);
      const stoneSpent = Math.round(beforeConstruction[team].stone - this.teams[team].stone);
      const coinsSpent = Math.round(beforeConstruction[team].coins - this.teams[team].coins);
      if (coinsSpent > 0 || woodSpent > 0 || stoneSpent > 0) {
        this.stats.spent(team, coinsSpent, woodSpent, stoneSpent);
      }
    }
    this.forestCover.update(this.clock.ticks);
    this.production.update();
    if (this.garrisons.update(this.clock.ticks)) this.fog.update();
    this.engagements.update(this.clock.ticks);
    this.formations.update(this.clock.ticks);
    this.stances.update(this.clock.ticks);
    this.combat.update(this.clock.ticks);
    if (this.result) return;
    if (!this.aiPaused) {
      for (const ai of this.aiControllers.values()) {
        ai.update(this.clock.ticks);
      }
    }
    for (const team of ['blue', 'red'] as const) {
      this.teams[team].coins = Math.round(this.teams[team].coins);
      this.teams[team].wood = Math.round(this.teams[team].wood);
      this.teams[team].stone = Math.round(this.teams[team].stone);
    }
  }
}
