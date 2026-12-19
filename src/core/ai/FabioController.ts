/**
 * Scripted opponent that plays the way Fabio described in his questionnaire
 * (see docs/FABIO.md). It is a persona for testing and training, not a learner.
 * It uses the same commands as a player and sees what the player's screen shows.
 */
import { euclid } from '../../map/euclid';
import { BALANCE } from '../../config/balance';
import type { Point, Team } from '../../map/MapGrid';
import { dispatchGroupAttack } from '../commands/dispatchGroupAttack';
import { dispatchGroupAttackMove, dispatchGroupMove } from '../commands/dispatchGroupMove';
import type { BuildingEntity, BuildingKind, GameEntity, UnitEntity, UnitKind } from '../entities/EntityStore';
import { isTrainingKind, trainingBuildingFor } from '../entities/training';
import { SeededRng } from '../game/SeededRng';
import { combatMicro, inContact, MICRO_INTERVAL_TICKS, MICRO_RANGE } from './combatMicro';
import {
  harassShouldRetreat, harassTarget, HARASS_AFTER_SECONDS, HARASS_COOLDOWN_SECONDS, HARASS_MAX_SECONDS, pickHarassers,
} from './harass';
import { buildingCost, unitCost, uniqueUnitOf, type Race } from '../races/races';
import type { Simulation } from '../game/Simulation';
import type { AIDebugState, TeamController } from './AIController';
import { AIMemory } from './AIMemory';
import { answerTowers, EnemyTowers, stepBack, UnseenFire } from './towerTactics';
import { EnemyFortification } from './fortification';
import { mapCenter, nextEnemySearch, resourceSearchPoint, scaled } from './mapPoints';
import {
  castHypnosis, followArmy, isSupportKind, placeAmbushers, retreatWounded, STRATEGIST_BEHIND, uniqueKindOf, uniqueWanted, upgradeVillage,
} from './raceTactics';
import { pickVillage, stagingPoint, villageChoiceFor, VILLAGE_CALM_SECONDS } from './villageTactics';

/** The parts of his answers that vary from match to match. */
export interface FabioHabits {
  /** Soldiers trained before the first builder: he described both 0 and 1. */
  soldiersBeforeBuilder: number;
  /** Fighters needed to leave home; one stays in the middle of the map. */
  attackArmy: number;
  /** Without being attacked first, he stops waiting after this many seconds. */
  patienceSeconds: number;
  /** Shieldbearers he likes to keep: "1 or 2". */
  shieldbearers: number;
}

export function habitsFor(seed: number, team: Team): FabioHabits {
  const rng = new SeededRng(((seed | 0) ^ (team === 'blue' ? 0x0fab10 : 0x10bafa)) >>> 0);
  const pick = (options: number) => Math.floor(rng.next() * options);
  rng.next();
  return {
    soldiersBeforeBuilder: pick(2),
    attackArmy: 6 + pick(2),
    patienceSeconds: 480 + pick(121),
    shieldbearers: 1 + pick(2),
  };
}

/** What training may change. FABIO_ORIGINAL plays exactly as the questionnaire described. */
/**
 * Fixed minimums of a troop to keep, outside what the genes decide: so every troop gets played
 * and the evolution learns to use them instead of dropping them. Counts the living and the queued.
 */
export type CompositionFloors = Partial<Record<UnitKind, number>>;

/** The order the floors are filled in: the front line first, then the ranged, then the mobile. */
/** Coins in the bank that count as piled up, and how many barracks that lets him add past the tuned number. */
/** Troops ordered in one decision, at most: one for each trainer with room. */
const MAX_TRAIN_ROUNDS = 6;
const SURPLUS_COINS = 300;
/** Coins banked and wood below which the idle hands all go to wood, except one that keeps mining. */
const WOOD_RUSH_COINS = 400;
const WOOD_RUSH_BELOW = 60;
const EXTRA_BARRACKS = 2;
const FLOOR_ORDER: UnitKind[] = ['shieldbearer', 'archer', 'knight'];

export interface FabioTuning {
  /** Added to the army size and to the patience drawn from his habits. */
  attackArmyShift: number;
  patienceShift: number;
  /** After repelling an attack, strikes back at once with this many fighters; 0 turns it off. */
  counterArmy: number;
  /** Strikes poorly guarded enemy workers in sight with this many fighters; 0 turns it off. */
  raidArmy: number;
  /** 0 middle, 1 north, 2 south, 3 a different way on each attack. */
  attackRoute: number;
  /** 1 keeps one soldier in the middle of the map while the rest attack. */
  holdMiddle: number;
  /** Reinforcements gathered before a rich economy sends them. */
  waveSize: number;
  /** Falls back when the enemies in contact outnumber the attackers by this much. */
  retreatMargin: number;
  workersMid: number;
  workersLate: number;
  towers: number;
  maxBarracks: number;
  barricadeScreen: number;
  barricadeSpacing: number;
  shieldShift: number;
  archerRatio: number;
  /** Knights per soldier. 0 trains none, which is how every tuning from before the knight plays. */
  knightRatio: number;
  /** Towers beyond `towers`, pushed forward towards the middle. */
  outposts: number;
  /** 1 also screens the sides of every tower, not only the front. */
  wallRing: number;
  /** Workers that may repair and fortify at once (the builder is now the worker); the key keeps saved training JSONs valid. */
  builders: number;
  /** 1 raises a tower beside each village he holds. */
  villageGuard: number;
  /** Workers on wood and on stone at once; the rest mine gold. */
  buildHands: number;
}

export const FABIO_ORIGINAL: Readonly<FabioTuning> = {
  attackArmyShift: 0, patienceShift: 0, counterArmy: 0, raidArmy: 0, attackRoute: 0, holdMiddle: 1,
  waveSize: 4, retreatMargin: 2, workersMid: 6, workersLate: 8, towers: 2, maxBarracks: 3,
  barricadeScreen: 3, barricadeSpacing: 2, shieldShift: 0, archerRatio: 0.5, knightRatio: 0,
  outposts: 0, wallRing: 0, builders: 1, villageGuard: 0, buildHands: 1,
};

type Resource = 'mine' | 'wood' | 'stone';
type Goal =
  | { type: 'unit'; kind: 'worker' }
  | { type: 'building'; kind: Extract<BuildingKind, 'house' | 'barracks' | 'archery' | 'stable' | 'tower'> };

const HOME_RADIUS = 30;
/**
 * Group sizes no tuning can lower: small groups die one by one against a
 * waiting army, which self-play never punished.
 */
/** Quiet time that makes the next enemy approach a new wave. */
export const EPISODE_GAP_SECONDS = 90;
export const MAX_EXTRA_TOWERS = 4;
/** A tower this close to one of his villages guards it. */
/** How much a searching worker is pulled back toward the base (see `resourceSearchPoint`). */
const SEARCH_BASE_WEIGHT = 1.4;
const VILLAGE_GUARD_RADIUS = 10;
/** However patient the genes make him, he goes out after this long: the first village is taken early. */
export const MAX_PATIENCE_SECONDS = 240;
export const MIN_ATTACK_GROUP = 5;
export const MIN_REINFORCEMENT = 5;
/** An attack worn down below this comes back to regroup. */
const SPENT_GROUP = 3;
const WORKER_DANGER = 8;
/** Enemies this close to one of his towers call its archer inside. */
const TOWER_ALERT = 16;
/** Fighters he has before spending on an archer for a tower: forcing it earlier cost matches. */
const ARCHER_FOR_TOWER_ARMY = 3;
export const ECONOMY_FIRST = 6;

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => euclid(a.x - b.x, a.y - b.y);
const isFighter = (entity: GameEntity): entity is UnitEntity => entity.category === 'unit' && entity.damage > 0
  && entity.kind !== 'worker';

export class FabioController implements TeamController {
  readonly memory: AIMemory;
  readonly habits: FabioHabits;
  private lastDecisionTick = -999;
  private decision = 'Abertura';
  private wasAttacked = false;
  private defendedOnce = false;
  /** Separate attacks he has defended: each pair of them earns one more tower. */
  private attackWaves = 0;
  private readonly raid = new Set<string>();
  private holderId: string | null = null;
  /** The group sent to win a village over, and the village it is after. */
  private readonly villageGroup = new Set<string>();
  private villageTarget: string | null = null;
  readonly fortification = new EnemyFortification();
  /** Attacks that had to fall back: the next group is bigger. */
  private failedAttacks = 0;
  /** Off, the opponent ignores villages: a yardstick for what they are worth. */
  usesVillages = true;
  private retreating = false;
  private scoutStep = 0;
  private lastThreatTick = -Infinity;
  private attacksStarted = 0;
  private via: Point | null = null;
  /** A small fast group that bothers the enemy workers while the main army gathers. */
  private readonly harassGroup = new Set<string>();
  private harassCooldownUntil = 0;
  private harassStartTick = 0;
  private lastMicroTick = -999;
  usesMicro = true;
  usesHarass = true;
  private maxTrainRounds = MAX_TRAIN_ROUNDS;
  private patienceCap = MAX_PATIENCE_SECONDS;
  /** Units that have another job this tick: the combat pass leaves them alone. */
  private microSkip = new Set<string>();
  private readonly enemyTowers = new EnemyTowers();
  private readonly unseenFire = new UnseenFire();
  /** Off only to compare how much its own archer towers are worth. */
  usesTowers = true;
  /**
   * Workers he wants before the builder and more troops while nobody comes. The league leader with
   * it against itself without: 24 wins, 7 losses, 9 draws in 40; against Muralha its losses fell
   * from 16 to 5 of 40, and against Muralha with 200 extra coins it won 12 of 40 instead of none.
   */
  economyFirst = ECONOMY_FIRST;
  /** Next barracks as soon as the army is at capacity, before more workers, houses or towers. */
  barracksWhenFull = true;

  constructor(
    readonly simulation: Simulation, readonly team: Team,
    readonly tuning: Readonly<FabioTuning> = FABIO_ORIGINAL,
    readonly decisionIntervalTicks = 30, private readonly startDelayTicks = 0,
    readonly floors: Readonly<CompositionFloors> = {},
  ) {
    this.memory = new AIMemory(team);
    this.habits = habitsFor(simulation.seed, team);
    // Walls and towers in sight change how he attacks: on from the start, off only when a test turns it off.
    this.fortification.enabled = true;
  }

  /** The race this side plays; null in the game without races. */
  get race(): Race | null {
    return this.simulation.races[this.team];
  }

  /** The rules before the combat micro, the harass group, training in every trainer and the patience cap: a yardstick for the duels. */
  useLegacyRules(): void {
    this.usesMicro = false;
    this.usesHarass = false;
    this.maxTrainRounds = 1;
    this.patienceCap = Infinity;
    this.fortification.enabled = false;
  }

  getDebugState(): AIDebugState {
    return {
      team: this.team, decision: this.decision, priority: 0, goal: this.decision,
      desiredResources: { coins: 0, wood: 0, stone: 0 }, chosenAction: this.decision,
    };
  }

  update(currentTick: number): void {
    this.memory.update(this.simulation.fog, this.simulation.entities, this.simulation.map, currentTick);
    if (currentTick < this.startDelayTicks) return;
    this.microPass(currentTick);
    if (currentTick - this.lastDecisionTick < this.decisionIntervalTicks) return;
    this.lastDecisionTick = currentTick;
    this.decide(currentTick);
  }

  private get direction(): 1 | -1 {
    return this.team === 'blue' ? 1 : -1;
  }

  private decide(tick: number): void {
    const base = this.simulation.entities.get(`${this.team}-base`);
    if (!base || base.category !== 'building') return;
    const own = this.simulation.entities.all().filter((e) => e.team === this.team && e.hp > 0);
    const units = own.filter((e): e is UnitEntity => e.category === 'unit');
    const buildings = own.filter((e): e is BuildingEntity => e.category === 'building');
    const enemies = this.simulation.fog.visibleEntities(this.team).filter((e) => e.team !== this.team);
    const enemyFighters = enemies.filter(isFighter);
    const workers = units.filter((u) => u.kind === 'worker');
    const army = units.filter((u) => u.kind !== 'worker' && u.kind !== 'builder');
    const support = army.filter((u) => isSupportKind(u.kind));
    const fighters = army.filter((u) => u.kind !== 'scout' && !isSupportKind(u.kind));

    const threats = enemyFighters.filter((enemy) => distance(enemy, base) <= HOME_RADIUS
      || workers.some((worker) => distance(enemy, worker) <= WORKER_DANGER));
    if (threats.length > 0) {
      // A new wave after a calm spell: the base keeps being tested, so it keeps getting stronger.
      if (tick - this.lastThreatTick > EPISODE_GAP_SECONDS * 30) this.attackWaves += 1;
      this.wasAttacked = true;
      this.lastThreatTick = tick;
    } else if (this.wasAttacked) this.defendedOnce = true;

    this.enemyTowers.update(enemies, (x, y) => this.simulation.fog.stateAt(this.team, x, y) === 'visible');
    this.fortification.update(enemies, (x, y) => this.simulation.fog.stateAt(this.team, x, y) === 'visible');
    const walking = this.manTowers(buildings, fighters, enemyFighters);
    this.protectWorkers(base, workers, enemyFighters);
    this.assignWorkers(workers.filter((w) => !enemyFighters.some((e) => distance(e, w) <= WORKER_DANGER)
      && !this.enemyTowers.covers(w)), buildings);
    this.runBuilder(tick, base, units.filter((u) => u.kind === 'worker' || u.kind === 'builder'), buildings, enemyFighters);
    this.spend(tick, base, units, buildings, fighters.length, threats.length > 0);
    this.runScout(army.find((u) => u.kind === 'scout'), threats.length > 0);
    const sheltered = this.runRace(base, support, fighters, enemies, threats.length > 0);
    // An archer on its way into a tower takes no other order.
    this.command(tick, base, fighters.filter((u) => !walking.has(u.id) && !sheltered.has(u.id)), enemies, enemyFighters, threats);
  }

  // ---- Towers ----------------------------------------------------------

  private emptyTowers(buildings: BuildingEntity[]): BuildingEntity[] {
    return buildings.filter((b) => b.kind === 'tower' && !b.underConstruction && !b.garrison);
  }

  /** Sends one free archer to each empty tower and returns the archers on their way. */
  private manTowers(buildings: BuildingEntity[], fighters: UnitEntity[], enemyFighters: UnitEntity[]): Set<string> {
    const garrisons = this.simulation.garrisons;
    const walking = new Set(fighters.filter((u) => garrisons.isHeadingTo(u.id)).map((u) => u.id));
    if (!this.usesTowers) return walking;
    this.releaseGuards(buildings, fighters.length - walking.size, enemyFighters);
    const claimed = new Set([...walking].map((id) => garrisons.isHeadingTo(id)));
    let guards = buildings.filter((b) => b.garrison).length + walking.size;
    const capacity = this.simulation.production.getCapacity(this.team).militaryCapacity;
    for (const tower of this.emptyTowers(buildings)) {
      // The barracks must still hold a full attack group besides the tower guards.
      if (claimed.has(tower.id) || capacity - guards - 1 < MIN_ATTACK_GROUP) continue;
      // With troops to spare, or with the enemy coming: otherwise the archer is worth more outside.
      const surplus = fighters.length - walking.size - 1 >= MIN_ATTACK_GROUP;
      const coming = enemyFighters.some((e) => distance(e, tower) <= TOWER_ALERT);
      if (!coming && !surplus) continue;
      const archer = fighters
        .filter((u) => u.kind === 'archer' && !walking.has(u.id) && !this.raid.has(u.id)
          && !enemyFighters.some((e) => distance(e, u) <= 3))
        .sort((a, b) => distance(a, tower) - distance(b, tower))[0];
      if (archer && this.simulation.issueCommand({
        type: 'garrison', team: this.team, unitId: archer.id, buildingId: tower.id,
      }).accepted) {
        walking.add(archer.id);
        guards += 1;
      }
    }
    return walking;
  }

  /** In a calm spell, guards come out when only they are missing from an attack group. */
  private releaseGuards(buildings: BuildingEntity[], field: number, enemyFighters: UnitEntity[]): void {
    const manned = buildings.filter((b) => b.garrison);
    if (manned.length === 0 || this.raid.size > 0 || field >= MIN_ATTACK_GROUP
      || field + manned.length < MIN_ATTACK_GROUP) return;
    if (manned.some((tower) => enemyFighters.some((e) => distance(e, tower) <= TOWER_ALERT))) return;
    for (const tower of manned) {
      this.simulation.issueCommand({ type: 'ungarrison', team: this.team, buildingId: tower.id });
    }
  }

  /** An empty tower asks for an archer even when his army mix would not train one. */
  private towerWantsArcher(units: UnitEntity[], buildings: BuildingEntity[]): boolean {
    if (!this.usesTowers || this.emptyTowers(buildings).length === 0) return false;
    // An archer costs nearly two soldiers: bought for a tower only on top of a formed army.
    const army = units.filter((u) => isFighter(u)).length;
    if (army < ARCHER_FOR_TOWER_ARMY) return false;
    const guards = buildings.filter((b) => b.garrison).length;
    if (this.simulation.production.getCapacity(this.team).militaryCapacity - guards - 1 < MIN_ATTACK_GROUP) return false;
    return !units.some((u) => u.kind === 'archer' && !this.raid.has(u.id)) && this.queued(buildings, 'archer') === 0;
  }

  // ---- Combat micro and harass ------------------------------------------

  /** Every few ticks, only while his fighters are close to enemies he can see. */
  private microPass(tick: number): void {
    if (!this.usesMicro || tick - this.lastMicroTick < MICRO_INTERVAL_TICKS || this.retreating) return;
    this.lastMicroTick = tick;
    const mine = this.simulation.entities.all().filter((e): e is UnitEntity => e.category === 'unit' && e.team === this.team && e.hp > 0
      && e.damage > 0 && e.kind !== 'scout');
    if (mine.length === 0) return;
    const visible = this.simulation.fog.visibleEntities(this.team).filter((e) => e.team !== this.team);
    if (!inContact(mine, visible)) return;
    const skip = new Set(this.microSkip);
    for (const id of this.harassGroup) skip.add(id);
    for (const unit of mine) if (this.simulation.garrisons.isHeadingTo(unit.id)) skip.add(unit.id);
    combatMicro(this.simulation, this.team, tick, mine, visible, skip);
  }

  /**
   * A pair or trio of fast units goes after workers outside tower cover while the main attack still gathers,
   * and falls back as soon as the defenders around it outnumber it by one. Returns the units it holds.
   */
  private runHarass(
    tick: number, fighters: UnitEntity[], enemies: GameEntity[], enemyFighters: UnitEntity[], home: Point,
  ): Set<string> {
    const busy = new Set<string>();
    if (!this.usesHarass) return busy;
    const alive = fighters.filter((u) => this.harassGroup.has(u.id));
    if (this.harassGroup.size > 0 && alive.length !== this.harassGroup.size) {
      for (const id of [...this.harassGroup]) if (!alive.some((u) => u.id === id)) this.harassGroup.delete(id);
    }
    if (this.harassGroup.size > 0) {
      const lead = alive[0];
      const near = enemyFighters.filter((e) => distance(e, lead) <= MICRO_RANGE);
      if (alive.length < 2 || harassShouldRetreat(near.length, alive.length) || tick - this.harassStartTick > HARASS_MAX_SECONDS * 30) {
        dispatchGroupMove(this.simulation, this.team, alive.map((u) => u.id), home);
        this.harassGroup.clear();
        this.harassCooldownUntil = tick + HARASS_COOLDOWN_SECONDS * 30;
        return busy;
      }
      const target = harassTarget(lead, enemies, (e) => this.enemyTowers.covers(e));
      const ids = alive.map((u) => u.id);
      if (target) dispatchGroupAttack(this.simulation, this.team, ids, target.id);
      else this.march(ids, nextEnemySearch(this.simulation, this.team, [lead.x, lead.y]));
      for (const id of ids) busy.add(id);
      return busy;
    }
    if (tick < HARASS_AFTER_SECONDS * 30 || tick < this.harassCooldownUntil || this.retreating) return busy;
    const free = this.sortable(fighters.filter((u) => !this.raid.has(u.id) && u.id !== this.holderId
      && !this.villageGroup.has(u.id) && !this.simulation.garrisons.isHeadingTo(u.id)));
    const picked = pickHarassers(free);
    if (!picked) return busy;
    // A worker in sight is the target; with none, the group goes looking along the enemy's side of the map.
    const target = harassTarget(picked[0], enemies, (e) => this.enemyTowers.covers(e));
    this.harassStartTick = tick;
    for (const unit of picked) { this.harassGroup.add(unit.id); busy.add(unit.id); }
    const ids = picked.map((u) => u.id);
    if (target) dispatchGroupAttack(this.simulation, this.team, ids, target.id);
    else this.march(ids, nextEnemySearch(this.simulation, this.team, [picked[0].x, picked[0].y]));
    return busy;
  }

  // ---- Races -----------------------------------------------------------

  /**
   * What the race adds: the unique unit does its own job, Tengui wounded go to a sanctuary and a calm,
   * stable army pays for the village works. Returns the fighters that took an order here.
   */
  private runRace(
    base: BuildingEntity, support: UnitEntity[], fighters: UnitEntity[], enemies: GameEntity[], underAttack: boolean,
  ): Set<string> {
    const sheltered = new Set<string>();
    const race = this.race;
    if (!race) return sheltered;
    const home: Point = [base.x, base.y];
    const own = support.filter((u) => u.kind === uniqueKindOf(race));
    if (race === 'raffitz') placeAmbushers(this.simulation, this.team, own, home);
    if (race === 'puggnas') for (const unit of own) followArmy(this.simulation, this.team, unit, fighters, home, STRATEGIST_BEHIND);
    if (race === 'tengui') {
      const visible = enemies.filter((e): e is UnitEntity => e.category === 'unit');
      for (const unit of own) {
        const channeling = this.simulation.abilities.channelOf(unit.id, this.simulation.clock.ticks) !== null;
        if (channeling) continue;
        if (fighters.length >= 3 && castHypnosis(this.simulation, this.team, unit, visible)) continue;
        followArmy(this.simulation, this.team, unit, fighters, home, STRATEGIST_BEHIND + 1);
      }
      for (const id of retreatWounded(this.simulation, this.team, fighters)) sheltered.add(id);
    }
    const stable = !underAttack && !this.retreating && fighters.length >= 6;
    upgradeVillage(this.simulation, this.team, race, stable);
    return sheltered;
  }

  // ---- Economy ---------------------------------------------------------

  /** "Recuo os operários" when enemy fighters get close to them. */
  private protectWorkers(base: BuildingEntity, workers: UnitEntity[], enemyFighters: UnitEntity[]): void {
    const shelter: Point = [this.direction === 1 ? base.x - 3 : base.x + base.width + 2, base.y + 1];
    const fleeing = workers.filter((worker) => (enemyFighters.some((e) => distance(e, worker) <= WORKER_DANGER)
      || this.enemyTowers.covers(worker))
      && distance(worker, base) > 6
      // A miner on its way to the mine still has to drop everything and run.
      && (!worker.moveTarget || this.simulation.economy.taskFor(worker.id) !== null)).map((w) => w.id);
    if (fleeing.length > 0) dispatchGroupMove(this.simulation, this.team, fleeing, shelter);
  }

  private taskOf(worker: UnitEntity): Resource | null {
    const task = this.simulation.economy.taskFor(worker.id);
    if (task?.kind === 'mine') return 'mine';
    if (task?.kind !== 'gather') return null;
    return task.resourceKind === 'stone' ? 'stone' : 'wood';
  }

  /**
   * Even split at first; after the barracks and the second house only one hand
   * gathers: wood until about 300, then stone for towers and barricades.
   */
  private assignWorkers(workers: UnitEntity[], buildings: BuildingEntity[]): void {
    const free = workers.filter((w) => !this.simulation.construction.taskFor(w.id));
    if (free.length === 0) return;
    const stock = this.simulation.teams[this.team];
    const established = buildings.some((b) => isTrainingKind(b.kind))
      && buildings.filter((b) => b.kind === 'house').length >= 2;
    const hands = this.tuning.buildHands;
    let wood = 0;
    let stone = 0;
    if (!established) wood = Math.floor(free.length / 2) || (stock.wood < 100 ? 1 : 0);
    else if (stock.wood < 150) wood = hands;
    else if (stock.stone < 160) {
      // Keeps the wood hand until there is plenty in the bank.
      const woodBusy = free.some((w) => this.taskOf(w) === 'wood');
      if (stock.wood < 300 && woodBusy) wood = hands;
      else stone = hands;
    } else if (stock.wood < 300) wood = hands;
    // Housing is full, gold is piling up and wood is the thing missing (a house needs it): put the hands on wood.
    // An opening where a worker was lost left one hand on wood and 1200 coins idle for ten minutes in a real game.
    const housing = this.simulation.production.getCapacity(this.team);
    const blockedOnHouse = housing.civilianUnits + housing.civilianQueued >= housing.civilianCapacity;
    if (blockedOnHouse && stock.coins >= WOOD_RUSH_COINS && stock.wood < WOOD_RUSH_BELOW && free.length >= 2) {
      wood = Math.max(wood, free.length - 1);
      stone = 0;
    }
    // With both piles full, every hand mines gold.
    if (stone > 0 && this.memory.discoveredStones.length === 0) {
      stone = 0;
      wood = stock.wood < 400 ? 1 : 0;
    }
    // Until the first mine is found, every free hand searches for it: gold decides the opening.
    if (this.memory.discoveredMines.length === 0 && !established) wood = 0;
    if (free.length === 1) {
      wood = stock.wood < 100 && stock.coins >= 150 ? 1 : 0;
      stone = 0;
    }
    wood = Math.min(wood, free.length);
    stone = Math.min(stone, free.length - wood);
    const wanted: Record<Resource, number> = { wood, stone, mine: free.length - wood - stone };
    const have: Record<Resource, number> = { wood: 0, stone: 0, mine: 0 };
    const spare: UnitEntity[] = [];
    for (const worker of free) {
      const role = this.taskOf(worker);
      if (role && have[role] < wanted[role]) have[role] += 1;
      else if (role || !worker.moveTarget) spare.push(worker);
    }
    // The first idle hand goes to wood, the next to gold, as he opens.
    for (const role of ['wood', 'mine', 'stone'] as const) {
      while (have[role] < wanted[role] && spare.length > 0) {
        this.work(spare.shift()!, role);
        have[role] += 1;
      }
    }
  }

  private work(worker: UnitEntity, role: Resource): void {
    const sites = role === 'mine' ? this.memory.discoveredMines
      : role === 'wood' ? this.memory.discoveredForests : this.memory.discoveredStones;
    const nearest = sites.filter(([x, y]) => !this.enemyTowers.covers({ x, y })).sort((a, b) => euclid(a[0] - worker.x, a[1] - worker.y)
      - euclid(b[0] - worker.x, b[1] - worker.y));
    // A full or unreachable site is skipped for the next closest one.
    for (const target of nearest.slice(0, 40)) {
      if (this.simulation.issueCommand({
        type: role === 'mine' ? 'mine' : 'gather', team: this.team, unitId: worker.id, target,
      }).accepted) return;
    }
    // Every known mine full (4 workers each): the extra hand goes looking for a second, safe one.
    if ((nearest.length === 0 || role === 'mine') && !worker.moveTarget) this.exploreWith(worker);
  }

  private exploreWith(worker: UnitEntity): void {
    const base = this.simulation.entities.get(`${this.team}-base`);
    if (!base || base.category !== 'building') return;
    const destination = resourceSearchPoint(this.simulation, this.team, base, [worker.x, worker.y], SEARCH_BASE_WEIGHT);
    if (destination) this.simulation.issueCommand({ type: 'move', team: this.team, unitId: worker.id, destination });
  }

  // ---- Spending --------------------------------------------------------

  private trained(): number {
    return this.simulation.stats.snapshot()[this.team].troopsProduced
      + this.simulation.production.getCapacity(this.team).militaryQueued;
  }

  private queued(buildings: BuildingEntity[], kind: UnitKind): number {
    return buildings.reduce((sum, building) => sum
      + this.simulation.production.queueFor(building.id).filter((item) => item.unitKind === kind).length, 0);
  }

  /** The next thing that is not a fighter, following his opening and then his habits. */
  private nextGoal(tick: number, units: UnitEntity[], buildings: BuildingEntity[], army: number): Goal | null {
    const count = (kind: BuildingKind) => buildings.filter((b) => b.kind === kind).length;
    // Village outposts do not count: they come from upgrades, not from his own building plan.
    const trainers = () => buildings.filter((b) => b.kind === 'barracks' && b.outpost === undefined).length;
    // Coins piling up while every barracks is full: allow two more than the tuned number.
    const surplus = this.simulation.teams[this.team].coins >= SURPLUS_COINS ? EXTRA_BARRACKS : 0;
    const barracksLimit = this.tuning.maxBarracks + surplus;
    const workers = units.filter((u) => u.kind === 'worker').length + this.queued(buildings, 'worker');
    // The worker builds and repairs everything: every worker is a pair of hands for the works.
    const builders = workers;
    const trained = this.trained();
    const capacity = this.simulation.production.getCapacity(this.team);
    const civilians = (kind: 'worker'): Goal =>
      capacity.civilianUnits + capacity.civilianQueued >= capacity.civilianCapacity
        ? { type: 'building', kind: 'house' } : { type: 'unit', kind };

    // Opening: house, worker, barracks, a soldier, more workers, builder, two soldiers, second house.
    if (count('house') === 0) return { type: 'building', kind: 'house' };
    if (workers < 3) return civilians('worker');
    if (count('barracks') === 0) return { type: 'building', kind: 'barracks' };
    // A worker pays itself back in about a minute and a half: with the first soldier out and nobody
    // come for a minute, he grows to six workers before the builder and more troops. Measured: the
    // order he described (builder and two soldiers first) lost 7 of 40 to this; later growth did worse.
    if (trained >= 1 && tick - this.lastThreatTick > 60 * 30 && workers < this.economyFirst) {
      return civilians('worker');
    }
    if (trained < this.habits.soldiersBeforeBuilder) return null;
    if (trained < 2) return null;
    if (count('house') < 2) return { type: 'building', kind: 'house' };
    if (trained < 3) return null;
    // He plays until the barracks are full and then adds one: a capped army with coins in the bank
    // is what stalled the opponent at five fighters while it kept hiring workers.
    // The archery and the stable he is set to need are built after the first three troops, not only when
    // the barracks fill: waiting for that left more than half of the matches without a single knight.
    const lacking = this.missingTrainer(buildings);
    if (lacking && builders > 0) return { type: 'building', kind: lacking };
    const full = capacity.militaryUnits + capacity.militaryQueued >= capacity.militaryCapacity;
    if (this.barracksWhenFull && full && builders > 0 && (trainers() < barracksLimit || this.missingTrainer(buildings))) {
      return { type: 'building', kind: this.nextTrainingBuilding(buildings) };
    }

    // Later: 6 workers mid game and 8 at the end; towers before the second barracks.
    const target = trained >= 12 || tick >= 600 * 30 ? this.tuning.workersLate : this.tuning.workersMid;
    if (workers < Math.min(target, 4)) return civilians('worker');
    const towersHome = this.homeTowers(buildings).length;
    if (towersHome === 0 && this.tuning.towers > 0 && (this.defendedOnce || army >= 5)) return { type: 'building', kind: 'tower' };
    if (workers < target) return civilians('worker');
    if (count('house') < 3) return { type: 'building', kind: 'house' };
    const militaryFull = capacity.militaryUnits + capacity.militaryQueued >= capacity.militaryCapacity;
    const stoneForTower = this.simulation.teams[this.team].stone >= (BALANCE.buildings.tower as { stone?: number }).stone!;
    // A second tower short of stone must not hold back a bigger army.
    const towerCap = this.tuning.towers + this.tuning.outposts + (this.fortification.enabled ? Math.min(MAX_EXTRA_TOWERS, Math.floor(this.attackWaves / 2)) : 0);
    if (towersHome > 0 && towersHome < towerCap && (stoneForTower || !militaryFull)) {
      return { type: 'building', kind: 'tower' };
    }
    if (militaryFull && (trainers() < barracksLimit || this.missingTrainer(buildings))) return { type: 'building', kind: this.nextTrainingBuilding(buildings) };
    return null;
  }

  private price(goal: Goal): { coins: number; wood: number; stone: number } {
    // Races change what things cost: Puggnas build for less, Tengui troops cost more.
    if (goal.type === 'unit') return { coins: unitCost(this.race, goal.kind).coins, wood: 0, stone: 0 };
    return buildingCost(this.race, goal.kind);
  }

  /** With more than 4 fighters he saves for construction; with fewer, troops come first. */
  private spend(
    tick: number, base: BuildingEntity, units: UnitEntity[], buildings: BuildingEntity[],
    army: number, underAttack: boolean,
  ): void {
    // Under attack everything goes into troops, unless there is no barracks to make them.
    const goal = underAttack && buildings.some((b) => isTrainingKind(b.kind))
      ? null : this.nextGoal(tick, units, buildings, army);
    const openingStep = this.trained() < 3;
    const constructionFirst = goal !== null && (openingStep || army > 4);
    if (goal && constructionFirst) this.buy(tick, goal, base, units, buildings);
    const materialsReady = goal !== null && this.simulation.teams[this.team].wood >= this.price(goal).wood
      && this.simulation.teams[this.team].stone >= this.price(goal).stone;
    // Gold is only held back when it is the sole thing still missing (or in the opening).
    const reserve = goal && constructionFirst && (openingStep || materialsReady) ? this.price(goal).coins : 0;
    this.trainTroops(units, buildings, this.simulation.teams[this.team].coins - reserve, underAttack);
    if (goal && !constructionFirst) this.buy(tick, goal, base, units, buildings);
  }

  private buy(tick: number, goal: Goal, base: BuildingEntity, units: UnitEntity[], buildings: BuildingEntity[]): void {
    const price = this.price(goal);
    const stock = this.simulation.teams[this.team];
    if (stock.coins < price.coins || stock.wood < price.wood || stock.stone < price.stone) return;
    if (goal.type === 'unit') {
      const house = [base, ...buildings.filter((b) => b.kind === 'house')].find((b) => !b.underConstruction
        && this.simulation.production.queueFor(b.id).length === 0
        && this.simulation.issueCommand({ type: 'produce', team: this.team, buildingId: b.id, unitKind: goal.kind }).accepted);
      if (house) this.decision = `Criando ${goal.kind}`;
      return;
    }
    if (buildings.some((b) => b.kind === goal.kind && b.underConstruction)) return;
    const builders = units.filter((u) => u.kind === 'worker' || u.kind === 'builder');
    const free = builders.filter((u) => !this.simulation.construction.taskFor(u.id) && tick >= u.cooldownUntilTick);
    if (free.length === 0) return;
    const spot = goal.kind === 'tower' ? this.towerSpot(base, buildings) : this.spotNear(base.x, base.y, goal.kind, 14);
    if (spot && this.simulation.issueCommand({
      type: 'build', team: this.team, builderId: free[0].id, buildingKind: goal.kind, position: spot,
    }).accepted) this.decision = `Construindo ${goal.kind}`;
  }

  private trainTroops(units: UnitEntity[], buildings: BuildingEntity[], coins: number, underAttack: boolean): void {
    // A village's barracks only trains for its owner once the village is colonized.
    const free = (kind: BuildingKind) => buildings.find((b) => b.kind === kind && !b.underConstruction
      && !this.simulation.upgrades.isIdle(b) && this.simulation.production.queueFor(b.id).length === 0);
    if (!buildings.some((b) => isTrainingKind(b.kind) && !b.underConstruction)) return;
    const trained = this.trained();
    // Every free trainer gets an order while there are coins and room, not one troop per decision.
    const unique = uniqueUnitOf(this.race);
    let budget = coins;
    for (let round = 0; round < this.maxTrainRounds; round += 1) {
      let kind = this.nextTroop(units, buildings, trained + round);
      if (underAttack && budget < unitCost(this.race, kind).coins) kind = 'soldier';
      // Each troop is trained where it belongs; with no such building yet, a soldier takes its place.
      if (!buildings.some((b) => b.kind === trainingBuildingFor(kind, unique) && !b.underConstruction)) kind = 'soldier';
      const cost = unitCost(this.race, kind).coins;
      if (budget < cost) return;
      const trainer = free(trainingBuildingFor(kind, unique) ?? 'barracks');
      if (!trainer) return;
      if (!this.simulation.issueCommand({ type: 'produce', team: this.team, buildingId: trainer.id, unitKind: kind }).accepted) return;
      budget -= cost;
    }
  }

  /** The troops he is set to train that the buildings he has cannot make: the archery and the stable come on demand. */
  private missingTrainer(buildings: BuildingEntity[]): 'archery' | 'stable' | null {
    const has = (kind: BuildingKind) => buildings.some((b) => b.kind === kind);
    const wants = (kind: UnitKind, ratio: number) => (this.floors[kind] ?? 0) > 0 || ratio > 0;
    if (!has('archery') && wants('archer', this.tuning.archerRatio)) return 'archery';
    if (!has('stable') && (wants('knight', this.tuning.knightRatio) || wants('scout', 1))) return 'stable';
    return null;
  }

  /** One more of whatever he lacks (archery, stable), otherwise another barracks. */
  private nextTrainingBuilding(buildings: BuildingEntity[]): 'barracks' | 'archery' | 'stable' {
    return this.missingTrainer(buildings) ?? 'barracks';
  }

  private nextTroop(units: UnitEntity[], buildings: BuildingEntity[], trained: number): UnitKind {
    const opening: UnitKind[] = this.wasAttacked
      ? ['soldier', 'soldier', 'shieldbearer', 'soldier', 'soldier', 'archer']
      : ['soldier', 'soldier', 'scout', 'shieldbearer', 'soldier', 'soldier'];
    if (trained < opening.length) return opening[trained];
    if (this.towerWantsArcher(units, buildings)) return 'archer';
    const alive = (kind: UnitKind) => units.filter((u) => u.kind === kind).length + this.queued(buildings, kind);
    const uniqueKind = uniqueKindOf(this.race);
    if (uniqueKind) {
      const wanted = uniqueWanted(this.race, {
        fighters: units.filter((u) => u.kind !== 'worker' && u.kind !== 'builder' && u.kind !== 'scout' && !isSupportKind(u.kind)).length,
        alive: alive(uniqueKind), coins: this.simulation.teams[this.team].coins,
      });
      if (wanted) return wanted;
    }
    for (const kind of FLOOR_ORDER) {
      if (alive(kind) < (this.floors[kind] ?? 0)) return kind;
    }
    // Towers and walls in sight: his own wall-and-tower fights were won with shieldbearers in front.
    const shields = Math.max(this.habits.shieldbearers + this.tuning.shieldShift,
      this.fortification.shieldsWanted(units.filter((u) => u.kind !== 'scout' && u.kind !== 'worker' && u.kind !== 'builder').length));
    if (alive('shieldbearer') < shields) return 'shieldbearer';
    if (alive('scout') === 0 && alive('soldier') >= 3) return 'scout';
    if (alive('archer') < alive('soldier') * this.tuning.archerRatio) return 'archer';
    // The knight catches archers and loses to shieldbearers: it comes after the front line it needs.
    if (this.tuning.knightRatio > 0 && alive('shieldbearer') > 0
      && alive('knight') < alive('soldier') * this.tuning.knightRatio) return 'knight';
    return 'soldier';
  }

  // ---- Construction and repair -----------------------------------------

  private spotNear(x: number, y: number, kind: BuildingKind, radius: number): Point | null {
    const { width, height } = BALANCE.buildings[kind];
    for (let r = 0; r <= radius; r += 1) {
      for (let dy = -r; dy <= r; dy += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (this.canPlace(x + dx, y + dy, width, height)) return [x + dx, y + dy];
        }
      }
    }
    return null;
  }

  private canPlace(x: number, y: number, width: number, height: number): boolean {
    for (let cy = y; cy < y + height; cy += 1) {
      for (let cx = x; cx < x + width; cx += 1) {
        if (!this.simulation.map.contains(cx, cy) || !this.simulation.map.isPassable(cx, cy)
          || this.simulation.fog.stateAt(this.team, cx, cy) === 'unknown') return false;
      }
    }
    return this.simulation.entities.isAreaFreeForBuilding(x, y, width, height);
  }

  /** Towers that belong to the base line, not to a village. */
  private homeTowers(buildings: BuildingEntity[]): BuildingEntity[] {
    const mine = this.simulation.villages.all().filter((v) => v.team === this.team);
    return buildings.filter((b) => b.kind === 'tower' && !mine.some((v) => distance(b, v) <= VILLAGE_GUARD_RADIUS));
  }

  /** Towers go towards the enemy for vision: one centred, the second to one side, outposts further out. */
  private towerSpot(base: BuildingEntity, buildings: BuildingEntity[]): Point | null {
    const placed = this.homeTowers(buildings).length;
    if (placed >= 2) {
      const side = placed % 2 === 0 ? 1 : -1;
      for (const ahead of [38, 34, 30, 24]) {
        const spot = this.spotNear(base.x + this.direction * ahead, base.y + side * (8 + 8 * Math.floor((placed - 2) / 2)), 'tower', 6);
        if (spot) return spot;
      }
    }
    const first = placed === 0;
    for (const ahead of [26, 22, 18, 14]) {
      const spot = this.spotNear(base.x + this.direction * ahead, base.y + (first ? 0 : -10), 'tower', 6);
      if (spot) return spot;
    }
    return null;
  }

  /** A tower beside every village he holds, so the troops that took it have something to fall back on. */
  private guardVillages(builder: UnitEntity, buildings: BuildingEntity[]): boolean {
    if (this.tuning.villageGuard < 1) return false;
    const stock = this.simulation.teams[this.team];
    const price = BALANCE.buildings.tower;
    if (stock.coins < price.coins || stock.wood < price.wood || stock.stone < (price.stone ?? 0)) return false;
    for (const village of this.simulation.villages.all()) {
      if (village.team !== this.team || village.underConstruction) continue;
      if (buildings.some((b) => b.kind === 'tower' && distance(b, village) <= VILLAGE_GUARD_RADIUS)) continue;
      const spot = this.spotNear(village.x + (village.width > 1 ? 3 : 0) * this.direction, village.y + 4, 'tower', 5);
      if (spot && this.simulation.issueCommand({
        type: 'build', team: this.team, builderId: builder.id, buildingKind: 'tower', position: spot,
      }).accepted) {
        this.decision = 'Torre na vila';
        return true;
      }
    }
    return false;
  }

  /** Repairs any damage at once; otherwise screens the towers and the front of the base. */
  private runBuilder(
    tick: number, base: BuildingEntity, builders: UnitEntity[], buildings: BuildingEntity[], enemyFighters: UnitEntity[],
  ): void {
    // `tuning.builders` caps how many workers repair or fortify at once; the rest keep the economy going.
    const working = builders.filter((b) => this.simulation.construction.taskFor(b.id) !== null).length;
    if (working >= Math.max(1, this.tuning.builders)) return;
    const available = builders.filter((b) => !this.simulation.construction.taskFor(b.id)
      && !b.moveTarget && tick >= b.cooldownUntilTick);
    // Never pull a gold miner off the mine for it, unless it is the only pair of hands there is.
    const builder = available.find((b) => this.simulation.economy.taskFor(b.id) === null)
      ?? available.find((b) => this.simulation.economy.taskFor(b.id)?.kind !== 'mine');
    if (!builder) return;
    const stock = this.simulation.teams[this.team];
    const damaged = buildings.filter((b) => !b.underConstruction && b.hp < b.maxHp
      && !enemyFighters.some((e) => distance(e, b) <= 5))
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    for (const building of damaged) {
      if (this.simulation.issueCommand({
        type: 'repair', team: this.team, builderId: builder.id, buildingId: building.id,
      }).accepted) {
        this.decision = 'Reparando';
        return;
      }
    }
    if (this.guardVillages(builder, buildings)) return;
    const towers = buildings.filter((b) => b.kind === 'tower' && !b.underConstruction);
    const config = BALANCE.buildings.barricade;
    const tower = BALANCE.buildings.tower;
    // Barricades come after a tower and never eat the stone of the next one.
    const stoneKept = buildings.filter((b) => b.kind === 'tower').length < this.tuning.towers ? (tower.stone ?? 0) : 0;
    if (towers.length === 0 || stock.wood < config.wood + 50 || stock.stone < config.stone + stoneKept) return;
    const fronts: Array<[number, number]> = [
      ...towers.map((t): [number, number] => [this.direction === 1 ? t.x + t.width + 2 : t.x - 3, t.y]),
      [this.direction === 1 ? base.x + base.width + 6 : base.x - 7, base.y + 1],
    ];
    // The ring: the flanks and the back of each tower, so walking around it is not free.
    if (this.tuning.wallRing >= 1) {
      for (const t of towers) {
        fronts.push([t.x, t.y - 3], [t.x, t.y + t.height + 2], [this.direction === 1 ? t.x - 2 : t.x + t.width + 1, t.y]);
      }
    }
    const gap = this.tuning.barricadeSpacing;
    for (const [x, y] of fronts) {
      const near = buildings.filter((b) => b.kind === 'barricade' && Math.abs(b.x - x) <= 2 && Math.abs(b.y - y) <= gap * 3);
      if (near.length >= this.tuning.barricadeScreen) continue;
      for (const dy of [0, gap, -gap, gap * 2, -gap * 2, gap * 3, -gap * 3]) {
        if (this.canPlace(x, y + dy, 1, 1) && this.simulation.issueCommand({
          type: 'build', team: this.team, builderId: builder.id, buildingKind: 'barricade', position: [x, y + dy],
        }).accepted) {
          this.decision = 'Erguendo barricada';
          return;
        }
      }
    }
  }

  // ---- Army ------------------------------------------------------------

  /** Scouts along the map edges, then keeps watch near the enemy side. */
  private runScout(scout: UnitEntity | undefined, underAttack: boolean): void {
    if (!scout || scout.moveTarget || underAttack) return;
    const far = this.direction === 1 ? 1 : -1;
    const centerX = mapCenter(this.simulation)[0];
    const x = (step: number) => centerX + far * step;
    const at = (step: number, y: number): Point => { const [, ys] = scaled(this.simulation, 0, y); return [x(step), ys]; };
    const route: Point[] = [at(-40, 60), at(0, 55), at(45, 60), at(65, 85), at(75, 40), at(75, 160), at(45, 140), at(0, 145), at(-40, 140)];
    for (let i = 0; i < route.length; i += 1) {
      const destination = route[this.scoutStep % route.length];
      this.scoutStep += 1;
      if (this.simulation.issueCommand({ type: 'move', team: this.team, unitId: scout.id, destination }).accepted) return;
    }
  }

  private march(ids: string[], destination: Point): void {
    const idle = ids.filter((id) => {
      const unit = this.simulation.entities.get(id);
      return unit?.category === 'unit' && !unit.moveTarget && !this.simulation.engagements.statusFor(id)
        && euclid(unit.x - destination[0], unit.y - destination[1]) > 6;
    });
    // Shieldbearers lead and archers stay behind.
    if (idle.length > 0) dispatchGroupAttackMove(this.simulation, this.team, idle, destination, idle.length > 1 ? 'block' : null);
  }

  /**
   * With platoons, a group below six cannot leave the base. Keeps the units an order out of it would
   * reach: those already outside, or in a platoon of six or more. Everyone, when platoons are off.
   */
  private sortable(units: UnitEntity[]): UnitEntity[] {
    if (!this.simulation.platoons.enabled) return units;
    const target: Point = mapCenter(this.simulation);
    return units.filter((u) => !this.simulation.platoons.blocksLeaving(this.team, u.id, target));
  }

  private command(
    tick: number, base: BuildingEntity, fighters: UnitEntity[], enemies: GameEntity[],
    enemyFighters: UnitEntity[], threats: UnitEntity[],
  ): void {
    const alive = new Set(fighters.map((u) => u.id));
    for (const id of this.raid) if (!alive.has(id)) this.raid.delete(id);
    if (this.holderId && !alive.has(this.holderId)) this.holderId = null;
    const home: Point = [this.direction === 1 ? base.x + base.width + 3 : base.x - 4, base.y + 2];
    const busy = this.respondToTowers(fighters, enemies, enemyFighters, home);
    if (busy.size > 0) fighters = fighters.filter((u) => !busy.has(u.id));

    if (threats.length > 0) {
      this.endVillageMission();
      this.harassGroup.clear();
      const target = [...threats].sort((a, b) => distance(a, base) - distance(b, base))[0];
      // Troops far away only come back when the home guard is outnumbered.
      const near = fighters.filter((u) => distance(u, target) <= HOME_RADIUS + 10);
      const defenders = near.length >= threats.length ? near : fighters;
      for (const unit of defenders) this.raid.delete(unit.id);
      if (defenders.length > 0) dispatchGroupAttack(this.simulation, this.team, defenders.map((u) => u.id), target.id);
      this.decision = 'Defendendo';
      return;
    }

    const villageBusy = this.runVillages(tick, fighters, enemyFighters, home);
    if (villageBusy.size > 0) fighters = fighters.filter((u) => !villageBusy.has(u.id));
    const harassBusy = this.runHarass(tick, fighters, enemies, enemyFighters, home);
    if (harassBusy.size > 0) fighters = fighters.filter((u) => !harassBusy.has(u.id));
    // With platoons, a group below six cannot leave the base: only the units that can go count for an attack.
    const sortie = (units: UnitEntity[]) => this.sortable(units);

    const raiders = fighters.filter((u) => this.raid.has(u.id));
    if (raiders.length > 0) {
      const contact = enemyFighters.filter((e) => raiders.some((u) => distance(u, e) <= 10));
      // "When I see I would lose every troop, I fall back and rebuild."
      // An attack worn down below a small group comes back to regroup.
      const spent = raiders.length < SPENT_GROUP;
      if (spent || contact.length >= raiders.length + Math.min(this.tuning.retreatMargin, 3)) {
        this.raid.clear();
        this.failedAttacks += 1;
        this.retreating = true;
        dispatchGroupMove(this.simulation, this.team, raiders.map((u) => u.id), home);
        this.decision = 'Recuando';
        return;
      }
    }
    const free = sortie(fighters);
    const attackArmy = Math.max(3, this.habits.attackArmy + this.tuning.attackArmyShift);
    // Chances he can take sooner than usual: a counterattack or exposed workers.
    const counter = this.tuning.counterArmy > 0 && this.defendedOnce && tick - this.lastThreatTick <= 60 * 30
      && free.length >= this.tuning.counterArmy;
    const raidChance = this.tuning.raidArmy > 0 && free.length >= this.tuning.raidArmy
      && enemies.some((e) => e.kind === 'worker'
        && enemyFighters.filter((f) => distance(f, e) <= 12).length <= free.length - 2);
    if (this.retreating && (free.length >= attackArmy || counter || raidChance)) this.retreating = false;

    // A full army smaller than usual (a scout takes a slot) is still an army.
    const capacity = this.simulation.production.getCapacity(this.team);
    const room = Math.max(5, capacity.militaryCapacity - this.guards() - 1);
    const usual = capacity.militaryUnits >= capacity.militaryCapacity && capacity.militaryCapacity > 0
      ? Math.min(attackArmy, room) : attackArmy;
    // Against towers and walls, or after a thrown-back wave, he waits for a big group and goes once.
    const heavy = this.fortification.level() > 0 || (this.fortification.enabled && this.failedAttacks > 0);
    const needed = heavy ? Math.max(usual, Math.min(room, this.fortification.groupWanted(MIN_ATTACK_GROUP, this.failedAttacks))) : usual;
    const reserves = free.filter((u) => !this.raid.has(u.id) && u.id !== this.holderId);
    const ready = !this.retreating && (this.defendedOnce
      || tick >= Math.min(this.patienceCap, this.habits.patienceSeconds + this.tuning.patienceShift) * 30
      || free.length >= attackArmy + 2);
    if (this.raid.size === 0) {
      // The middle guard stays only when a full group still leaves without it.
      const hold = this.tuning.holdMiddle === 1 && free.length > MIN_ATTACK_GROUP;
      const leaving = free.length - (hold ? 1 : 0);
      // No marching into a clearly bigger army in sight, unless his own is large.
      const outmatched = leaving < 8 && enemyFighters.length > leaving * 1.25;
      if (leaving >= MIN_ATTACK_GROUP && !outmatched
        && (counter || raidChance || (ready && free.length >= needed))) {
        this.holderId = hold
          ? this.holderId ?? (free.find((u) => u.kind === 'soldier') ?? free[0]).id : null;
        for (const unit of free) if (unit.id !== this.holderId) this.raid.add(unit.id);
        this.chooseRoute();
      }
    } else {
      // A healthy economy sends fresh waves; a thin one tops up the attack.
      const rich = this.simulation.teams[this.team].coins >= 300 || capacity.militaryCapacity >= 12;
      const wave = rich ? Math.max(MIN_REINFORCEMENT, this.tuning.waveSize) : MIN_REINFORCEMENT;
      const bigWave = this.fortification.fortified() ? Math.max(wave, 8) : wave;
      if (reserves.length >= bigWave) for (const unit of reserves) this.raid.add(unit.id);
    }

    // The final push: the enemy can no longer defend, so everyone goes.
    const enemyBase = enemies.find((e) => e.category === 'building' && e.kind === 'base');
    const finalPush = this.raid.size > 0 && enemyBase !== undefined && free.length >= 8
      && enemyFighters.filter((e) => distance(e, enemyBase) <= HOME_RADIUS).length <= 1;
    if (finalPush && free.filter((u) => !this.raid.has(u.id)).length >= MIN_REINFORCEMENT) {
      this.holderId = null;
      for (const unit of free) this.raid.add(unit.id);
    }

    if (this.holderId) this.march([this.holderId], mapCenter(this.simulation));
    const waiting = fighters.filter((u) => !this.raid.has(u.id) && u.id !== this.holderId);
    const strayed = waiting.filter((u) => distance(u, base) > 14 && !u.moveTarget).map((u) => u.id);
    if (strayed.length > 0) dispatchGroupMove(this.simulation, this.team, strayed, home);
    if (this.raid.size === 0) return;
    this.attack([...this.raid], fighters.filter((u) => this.raid.has(u.id)), enemies, enemyFighters);
  }

  // ---- Villages --------------------------------------------------------

  private endVillageMission(): void {
    this.villageGroup.clear();
    this.villageTarget = null;
  }

  private villageList() {
    return this.simulation.villages.all().flatMap((entity) => {
      const state = this.simulation.villages.stateOf(entity.id);
      return state ? [{ entity, state }] : [];
    });
  }

  /**
   * "Before the enemy, the villages": a calm army with a group to spare wins the nearest village,
   * picks what it gives (the first allied, then colonized) and goes home. Returns the units busy with it.
   */
  private runVillages(tick: number, fighters: UnitEntity[], enemyFighters: UnitEntity[], home: Point): Set<string> {
    const busy = new Set<string>();
    if (!this.usesVillages) return busy;
    const villages = this.villageList();
    if (this.villageTarget) {
      const entry = villages.find((v) => v.entity.id === this.villageTarget);
      if (!entry) { this.endVillageMission(); return busy; }
      if (entry.entity.team === this.team) {
        if (entry.state.pending === this.team) {
          this.simulation.issueCommand({
            type: 'village-choice', team: this.team, villageId: entry.entity.id, choice: villageChoiceFor(this.team, villages, this.race),
          });
        }
        this.endVillageMission();
        return busy;
      }
      const group = fighters.filter((u) => this.villageGroup.has(u.id));
      const foes = enemyFighters.filter((e) => group.some((u) => distance(u, e) <= 10));
      if (group.length < SPENT_GROUP || foes.length >= group.length + 2) {
        dispatchGroupMove(this.simulation, this.team, group.map((u) => u.id), home);
        this.retreating = true;
        this.decision = 'Recuando da vila';
        this.endVillageMission();
        return busy;
      }
      for (const unit of group) busy.add(unit.id);
      const ids = group.map((u) => u.id);
      const village = entry.entity;
      if (this.simulation.fog.isEntityVisible(this.team, village)) {
        dispatchGroupAttack(this.simulation, this.team, ids, village.id);
        this.decision = 'Tomando vila';
      } else {
        this.march(ids, stagingPoint(village, home, 7));
        this.decision = 'Indo a uma vila';
      }
      return busy;
    }
    if (this.raid.size > 0 || this.retreating || tick - this.lastThreatTick < VILLAGE_CALM_SECONDS * 30) return busy;
    const free = this.sortable(fighters.filter((u) => u.id !== this.holderId && !this.simulation.garrisons.isHeadingTo(u.id)));
    const target = pickVillage(villages, this.team, home, free.length);
    if (!target) return busy;
    this.villageTarget = target.id;
    for (const unit of free) { this.villageGroup.add(unit.id); busy.add(unit.id); }
    return busy;
  }

  /**
   * Nobody stands under a manned tower: a big enough group takes it down, a small one
   * gets out. Returns the units already given an order.
   */
  private respondToTowers(
    fighters: UnitEntity[], enemies: GameEntity[], enemyFighters: UnitEntity[], home: Point,
  ): Set<string> {
    const { assaults, withdraw } = answerTowers(
      this.enemyTowers.all(), new Set(enemies.map((e) => e.id)), fighters, enemyFighters);
    const busy = new Set<string>();
    for (const { tower, ids } of assaults) {
      dispatchGroupAttack(this.simulation, this.team, ids, tower.id);
      for (const id of ids) busy.add(id);
      this.decision = 'Derrubando torre';
    }
    const struck = this.unseenFire.hit(fighters, enemies)
      .filter((id) => !busy.has(id));
    for (const id of new Set([...withdraw, ...struck])) {
      const unit = fighters.find((u) => u.id === id)!;
      busy.add(id);
      this.raid.delete(id);
      this.retreating = true;
      dispatchGroupMove(this.simulation, this.team, [id], stepBack(unit, home));
      this.decision = 'Saindo do alcance da torre';
    }
    return busy;
  }

  private guards(): number {
    return this.simulation.entities.all()
      .filter((e) => e.team === this.team && e.category === 'building' && e.garrison).length;
  }

  /** The middle needs no waypoint; a flank goes through the top or the bottom of the map first. */
  private chooseRoute(): void {
    const route = this.tuning.attackRoute === 3
      ? (this.attacksStarted + this.simulation.seed) % 3 : this.tuning.attackRoute;
    this.attacksStarted += 1;
    this.via = route === 1 ? scaled(this.simulation, 100, 62) : route === 2 ? scaled(this.simulation, 100, 138) : null;
  }

  /** Targets in his order: fighters in the way, workers, troops and barracks, then the base. */
  private attack(ids: string[], raiders: UnitEntity[], enemies: GameEntity[], enemyFighters: UnitEntity[]): void {
    const nearest = (list: GameEntity[], reach: number) => list
      .map((e) => ({ e, d: Math.min(...raiders.map((u) => distance(u, e))) }))
      .filter((item) => item.d <= reach).sort((a, b) => a.d - b.d)[0]?.e;
    const kind = (...kinds: string[]) => enemies.filter((e) => kinds.includes(e.kind));
    const target = nearest(enemyFighters, 8)
      ?? nearest(kind('worker', 'builder'), 25)
      ?? nearest(enemyFighters, 18)
      ?? nearest(kind('barracks', 'archery', 'stable', 'tower'), 25)
      ?? nearest(kind('base'), 40);
    this.decision = 'Atacando';
    if (target) {
      dispatchGroupAttack(this.simulation, this.team, ids, target.id);
      return;
    }
    if (this.via) {
      const there = raiders.filter((u) => euclid(u.x - this.via![0], u.y - this.via![1]) <= 18).length;
      if (there * 2 < raiders.length) {
        this.march(ids, this.via);
        return;
      }
      this.via = null;
    }
    // Then on towards the enemy base.
    const here: Point = [raiders.reduce((sum, u) => sum + u.x, 0) / raiders.length, raiders.reduce((sum, u) => sum + u.y, 0) / raiders.length];
    this.march(ids, this.memory.enemyBaseLocation ?? nextEnemySearch(this.simulation, this.team, here));
  }
}
