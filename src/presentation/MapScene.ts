import { applyFrameCap, FrameGovernor, frameCapPolicy } from './frameGovernor';
import { isPauseOpen, openPauseMenu, pausedSpeed } from './pauseMenu';
import Phaser from 'phaser';
import { mapLayout } from '../config/map';
import { BALANCE } from '../config/balance';
import { Simulation } from '../core/game/Simulation';
import { otherSide, SIDE_NAMES, wantedSide } from './playerSide';
import { applyOrder, type FirstAcceptedOrder, type GroupOrder, type GroupResult, type PlayerOrder } from '../core/commands/PlayerOrder';
import { Room } from '../core/net/room';
import { ROOM_TEXT, roomAddress, roomSeed, serverChannel, steadyTimer, wantedRoom } from './versus';
import { resolvePlayerDestination, type PlayerDestination } from '../core/commands/landNear';
import { canBuildKind, pickBuilder } from '../core/commands/pickBuilder';
import { canJoinPlatoon, PLATOON } from '../core/systems/PlatoonSystem';
import type { CommandResult, GameCommand } from '../core/commands/MoveCommand';
import type { BuildingEntity, BuildingKind, GameEntity, Stance, UnitEntity, UnitKind } from '../core/entities/EntityStore';
import { buildingTrains, isTrainingKind } from '../core/entities/training';
import type { MovementEvent } from '../core/systems/MovementSystem';
import { TICKS_PER_SECOND } from '../config/runtime';
import { SelectionModel } from '../input/SelectionModel';
import type { Owner, Point, Team, Terrain } from '../map/MapGrid';
import { VisualFog } from './VisualFog';
import { Minimap } from './Minimap';
import { SoundSystem } from './SoundSystem';
import { BarricadeTopology } from './BarricadeTopology';
import { registerBarricadeTextures } from './BarricadeVisuals';
import { TooltipManager } from './TooltipManager';
import { resolveMatchSeed } from './matchSeed';
import { openMainMenu } from './mainMenu';
import { openRacePicker, shouldAskRace, wantedRace } from './racePicker';
import { buildingCost, buildingSight, raceOf, RACE_CONFIG, RACE_NAMES, unitCost, unitMaxHp, uniqueUnitOf, type Race } from '../core/races/races';
import type { UpgradeKind } from '../core/races/VillageUpgradeSystem';
import { villageTexture } from './villageArt';
import { renderResult } from './resultScreen';
import { mineTexture, scaffoldTexture, WORKS_SCALE } from './worksArt';
import { drawSanctuary } from './sanctuaryArt';
import { CLICK_SLOP, pickEntity } from './pointerPicking';
import { TouchGestures, type TouchButton } from '../input/TouchGestures';
import { mountMinimapZoom } from './mobileMinimap';
import { mountTouchBar, type TouchBar } from './touchBar';
import { TOWER_GARRISON } from '../core/systems/GarrisonSystem';
import { recordMatch } from '../recording/MatchRecorder';
import { createBrowserSink, recordingId } from '../recording/browserSink';
import { LEAGUE_KEY, readChampion, readFabioChampion, readLeagueOpponent, wantedProfile, TRAINED_AI_KEY, TRAINED_FABIO_KEY, wantsFabio, wantsTrainedAI, wantsTrainedFabio } from './trainedAI';
import {
  assignFormationSlots,
  getMarchDirection,
  isMilitaryKind,
  type FormationType,
  type FormationUnitInfo,
} from '../core/formations/FormationGeometry';
import { computeLineCells } from '../core/construction/LineGeometry';
import {
  availableUnitKey, registerRaceVariants, registerUnitVariants, variantKey, BUILDING_VISUALS, buildingKey, FX_LIMITS, FX_VISUALS, frameCount,
  preloadTinySwords, RESOURCE_VISUALS, UNIT_VISUALS, WORLD_LAYER_DEPTHS,
  WORLD_VISUAL_METRICS, ySortedWorldDepth, barricadeTextureKey, builderUnitSheetKey, type UnitVisualState,
} from './VisualRegistry';

import { meadowNoise, paintMeadowCell, paintMineGround, plateauFrame } from './TerrainDecor';
import { ContourLayer } from './TerrainContour';

const CELL_SIZE = WORLD_VISUAL_METRICS.cellSize;
/** Screen pixels around a mine that still count as tapping it. */
const MINE_TOUCH_RADIUS = 36;
type PointerHandler = (pointer: Phaser.Input.Pointer) => void;
const PAN_SPEED = 800;
/** Time the camera takes to reach full pan speed or stop, in ms. */
const PAN_SMOOTHING_MS = 90;
const ZOOM_STEP = 1.12;
const MIN_ZOOM = 0.38;
const MAX_ZOOM = 2.5;
/** Opening framing: close enough to read the base and workers. */
const START_ZOOM = 1.5;
const UNIT_COLORS: Record<UnitKind, number> = {
  worker: 0xe8bb77, soldier: 0xf27769, archer: 0xa4d96c,
  shieldbearer: 0xb69ce3, scout: 0x69d7d5, builder: 0xdd8833, knight: 0xe3a14b,
  ambusher: 0x4b4f6b, hypnotist: 0xb06ee8, strategist: 0xf2c14e,
};
const COLORS: Record<Terrain, number> = {
  plain: 0x659653,
  water: 0x4aa7a4,
  mountain: 0x77796f,
  forest: 0x4a7947,
  mine: 0xd5a64e,
  stone: 0x828b94,
};

function visualHash(x: number, y: number): number {
  return ((x * 73856093) ^ (y * 19349663) ^ 0x9e3779b9) >>> 0;
}

function hasDifferentTerrainNeighbor(getTerrain: (x: number, y: number) => Terrain | null, x: number, y: number, terrain: Terrain): boolean {
  return getTerrain(x - 1, y) !== terrain || getTerrain(x + 1, y) !== terrain
    || getTerrain(x, y - 1) !== terrain || getTerrain(x, y + 1) !== terrain;
}
const LABELS: Record<string, string> = {
  base: 'Base', worker: 'Operário', builder: 'Construtor', soldier: 'Soldado', shieldbearer: 'Escudeiro',
  scout: 'Batedor', archer: 'Arqueiro', knight: 'Cavaleiro', ambusher: 'Emboscador', hypnotist: 'Hipnotizador', strategist: 'Estrategista', house: 'Casa', barracks: 'Quartel', archery: 'Campo de Tiro', stable: 'Estábulo', barricade: 'Barricada',
  tower: 'Torre de Vigilância', village: 'Vila', goldmine: 'Mina da vila',
};
const REJECTION_REASONS: Record<string, string> = {
  'platoons-off': 'os pelotões não estão ativos',
  'not-platoon-unit': 'batedor, operário e construtor não entram em pelotão',
  'too-many-units': 'um pelotão tem no máximo 12 unidades',
  'platoon-defending': 'o pelotão está em defesa e fica perto da base (volte ao ataque para sair)',
  'unknown-platoon': 'pelotão não encontrado',
  'platoon-too-small': `o pelotão precisa de ${PLATOON.minToLeave} unidades para sair da base`,
  'not-hypnotist': 'só o Hipnotizador hipnotiza', 'target-immune': 'Hipnotizadores e Estrategistas não podem ser hipnotizados',
  'upgrade-unavailable': 'esta melhoria não está disponível', 'upgrade-in-progress': 'a vila já está erguendo uma obra',
  'not-archer': 'só arqueiros entram na torre', 'tower-occupied': 'a torre já tem um arqueiro', 'tower-empty': 'a torre está vazia',
  cooldown: 'aguarde a próxima ação',
  'no-path': 'não há caminho livre',
  'invalid-destination': 'destino bloqueado ou ocupado',
  'already-there': 'a unidade já está no destino',
  'insufficient-coins': 'moedas insuficientes',
  'insufficient-wood': 'madeira insuficiente',
  'insufficient-stone': 'pedra insuficiente',
  'target-not-visible': 'alvo fora da visão',
  'target-not-found': 'alvo não existe mais',
  'out-of-range': 'alvo fora do alcance',
  'out-of-build-range': 'construção fora do alcance da base e das vilas tomadas',
  'cannot-attack': 'esta unidade não ataca',
  'unit-cap': 'limite de população atingido',
  'unit-cap-reached': 'limite global de 60 unidades atingido',
  'civilian-capacity-reached': 'capacidade civil esgotada (construa Casas)',
  'military-capacity-reached': 'capacidade militar esgotada (construa Quartéis)',
  'not-builder': 'somente construtores podem construir barricadas, torres ou reparar',
  'building-limit-reached': 'limite de construções atingido',
  'building-at-max-hp': 'construção já com vida máxima',
};
function rejection(reason: string | undefined): string {
  return reason ? `${REJECTION_REASONS[reason] ?? reason} (${reason})` : 'motivo desconhecido';
}

function resourceCost(coins: number, wood: number, stone: number): string {
  return [coins > 0 ? `✦ ${coins}` : '', wood > 0 ? `▰ ${wood}` : '', stone > 0 ? `◆ ${stone}` : '']
    .filter(Boolean).join(' · ');
}

/** Botão de ação: imagem do pacote (com símbolo de reserva) e nome legível. */
const STANCES: ReadonlyArray<{ stance: Stance; key: 'Z' | 'X' | 'C'; name: string; description: string }> = [
  { stance: 'alert', key: 'Z', name: 'Alerta', description: `Vai até o inimigo que entra na visão, persegue até ${BALANCE.stances.alertLeash} casas e volta. O escudeiro encosta no inimigo.` },
  { stance: 'hold', key: 'X', name: 'Manter', description: 'Ataca só o que está no alcance, sem sair do lugar.' },
  { stance: 'passive', key: 'C', name: 'Passivo', description: 'Não reage. Ordens diretas continuam valendo.' },
];

/** The stance every unit shares, or null for a mixed selection. */
function sharedStance(units: readonly UnitEntity[]): Stance | null {
  return units.every((unit) => unit.stance === units[0]?.stance) ? units[0]?.stance ?? null : null;
}

function stanceButtons(current: Stance | null): string {
  return `<div class="stance-buttons" role="group" aria-label="Postura de combate">${STANCES.map(({ stance, key, name }) =>
    `<button id="btn-stance-${stance}" type="button" class="btn-stance ${current === stance ? 'active' : ''}" aria-pressed="${current === stance}"><span class="act-name">${name}</span><kbd>${key}</kbd></button>`).join('')}</div>`;
}

function actionLabel(art: string, glyph: string, name: string): string {
  return `<span class="act-art" aria-hidden="true" data-glyph="${glyph}" style="--art: var(--art-${art})"></span><span class="act-name">${name}</span>`;
}

const UPGRADE_NAMES: Record<UpgradeKind, string> = {
  tower: 'Torre da vila', barracks: 'Quartel da vila', goldmine: 'Mina da vila',
};
const UPGRADE_TEXT: Record<UpgradeKind, string> = {
  tower: 'Dá visão e atira sozinha.',
  barracks: 'Colonizada: treina tropas e dá vagas. Aliada: a vila sustenta mais tropas.',
  goldmine: `Rende ${RACE_CONFIG.villageUpgrades.goldmine.coins} de ouro a cada ${RACE_CONFIG.villageUpgrades.goldmine.everySeconds}s.`,
};

const UNIQUE_UNIT_TEXT: Partial<Record<UnitKind, string>> = {
  ambusher: `Parado por ${RACE_CONFIG.units.ambusher.hideSeconds}s, se esconde: só é visto a até ${RACE_CONFIG.units.ambusher.revealDistance} casas. `
    + 'O primeiro golpe escondido causa dano dobrado.',
  hypnotist: `Toma o controle de um inimigo a até ${RACE_CONFIG.units.hypnotist.range} casas, para sempre. `
    + `Leva ${RACE_CONFIG.units.hypnotist.channelSeconds}s e recarrega em ${RACE_CONFIG.units.hypnotist.cooldownSeconds}s.`,
  strategist: `Suas unidades a até ${RACE_CONFIG.units.strategist.auraRadius} casas atacam `
    + `${Math.round(RACE_CONFIG.units.strategist.attackSpeedBonus * 100)}% mais rápido. Não acumula.`,
};

function colonizeText(offer: { income: { coins: number; wood: number; stone: number } | null; everySeconds: number }): string {
  return offer.income
    ? `${offer.income.coins} moedas, ${offer.income.wood} madeira e ${offer.income.stone} pedra a cada ${offer.everySeconds}s`
    : 'santuário com aura de cura, sem recursos';
}

function costBadges(coins: number, wood: number, stone: number): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'button-cost';
  for (const [resource, glyph, amount] of [['gold', '✦', coins], ['wood', '▰', wood], ['stone', '◆', stone]] as const) {
    if (amount <= 0) continue;
    const badge = document.createElement('span');
    badge.className = 'cost';
    badge.dataset.res = resource;
    badge.dataset.amount = String(amount);
    badge.dataset.glyph = glyph;
    badge.style.setProperty('--art', `var(--art-${resource})`);
    badge.textContent = String(amount);
    wrap.append(badge);
  }
  return wrap;
}

function formatMatchTime(ticks: number): string {
  const seconds = Math.floor(ticks / TICKS_PER_SECOND);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A walk keeps its pose this long after a step ends, so it does not flash to idle between cells. */
const STEP_POSE_GRACE_MS = 80;
const TAUNT_COLOR = 0xff8c1a;

interface MotionTrack {
  path: MovementEvent['path'];
  elapsedMs: number;
  durationMs: number;
}

interface AttackEffect {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elapsedMs: number;
  totalMs: number;
  projectile?: Phaser.GameObjects.Image;
  impactKind: 'hit' | 'dust' | 'debris';
  targetId?: string;
  targetTeam: Team;
  targetCategory: 'unit' | 'building';
  targetKind: UnitKind | BuildingKind;
  damage: number;
}

interface WorldEffect {
  kind: 'ring' | 'spark' | 'dust' | 'hit' | 'debris' | 'chips' | 'number' | CombatBurstKind;
  x: number;
  y: number;
  team: Team;
  color: number;
  elapsedMs: number;
  totalMs: number;
  sprite?: Phaser.GameObjects.Image;
  priority: 0 | 1 | 2 | 3 | 4;
  sizeScale: number;
  /** Damage shown by a `number` effect. */
  value?: number;
}

import { ratioOf, renderSelectionVisual, signature as selectionSignature, stanceChip, stateChip, type Chip, type SelectionView, type StateKey } from './selectionVisual';
import { mountFirstSteps, resetDismissed, shouldShow, wasDismissed, type FirstStepsCard } from './firstSteps';
import { COMBAT_FX, DAMAGE_NUMBER, numberLayout, numberMotion, particles, seedFor, shade, teamShardColor, type CombatBurstKind } from './combatFx';

declare const __RTS_RECORD__: boolean;
declare const __RTS_BUILD__: string;
/** Longer than between two tabs: an order has to cross the internet before it runs (about 200 ms). */
const ONLINE_DELAY_TICKS = 6;

/** Map rendering and camera input; logical terrain remains in MapGrid. */
/** Effects and visibility checks know two sides; a neutral village counts as an enemy to both. */

/** Picks the layout before the match is built (`?mapa=fixo` or `?mapa=sorteado`) and returns its seed. */
function chooseMapLayout(search: string): number {
  const asked = new URLSearchParams(search).get('mapa');
  const fallback = import.meta.env.VITE_MAP_LAYOUT === 'fixo' ? 'fixo' : 'sorteado';
  mapLayout.mode = (asked ?? fallback) === 'fixo' ? 'fixed' : 'random';
  // ?agua=3C opens one water version for playtests; without it the seed draws one.
  mapLayout.water = new URLSearchParams(search).get('agua') ?? undefined;
  const room = wantedRoom(search);
  return resolveMatchSeed(search, room ? () => roomSeed(room) / 1_000_000 : undefined);
}

/** Minimum time between per-frame HUD refreshes (selection panel, resources, population). */
const HUD_REFRESH_INTERVAL_MS = 150;

export class MapScene extends Phaser.Scene {
  // All DOM controls are scoped to this scene instance and removed on shutdown.
  private readonly domListeners = new AbortController();
  private readonly capPolicy = frameCapPolicy(window.location.search, window.matchMedia?.('(pointer: coarse)').matches ?? false);
  private readonly frameGovernor = new FrameGovernor(this.capPolicy);
  /** The side of the person at this screen, and the one against them. */
  private readonly side: Team = wantedSide(window.location.search);
  private readonly foe: Team = otherSide(this.side);
  private readonly sideWord = SIDE_NAMES[this.side].one;
  /** The code of a two-player room; null plays against the computer. */
  private readonly roomCode = wantedRoom(window.location.search);
  private room: Room | null = null;
  private readonly trainedAI = wantsTrainedAI(window.location.search);
  private readonly fabio = wantsFabio(window.location.search);
  private readonly trainedFabio = wantsTrainedFabio(window.location.search);
  private readonly leagueProfile = wantedProfile(window.location.search);
  private readonly simulation = (() => {
    const simulation = new Simulation(chooseMapLayout(window.location.search));
    // The default opponent; the others are set up later.
    if (!this.roomCode && !this.trainedAI && !this.fabio && !this.trainedFabio && !this.leagueProfile
      && !new URLSearchParams(window.location.search).has('noai')) simulation.enableAI(this.foe);
    return simulation;
  })();
  private readonly map = this.simulation.map;
  private readonly selection = (() => {
    const model = new SelectionModel(this.simulation.entities, this.side);
    model.setPlatoonResolver((id) => this.simulation.platoons.platoonOf(id)?.memberIds ?? null);
    return model;
  })();
  private readonly visualFog = new VisualFog(this.map, this.simulation.entities, this.side);
  private readonly minimap = new Minimap({ map: this.map, entities: this.simulation.entities, fog: this.visualFog, playerTeam: this.side });
  private dragStart: { x: number; y: number; worldX: number; worldY: number } | null = null;
  private lastPointer: { x: number; y: number } | null = null;
  private dragged = false;
  private dragMode: 'pan' | 'select' | 'barricade' | null = null;
  private mapGraphics!: Phaser.GameObjects.Graphics;
  private terrainTexture?: Phaser.GameObjects.RenderTexture;
  private terrainTiles?: Phaser.GameObjects.TileSprite;
  private readonly entitySprites = new Map<string, Phaser.GameObjects.Image>();
  private readonly visibleSpriteIds = new Set<string>();
  private readonly worksCrews = new Map<string, Phaser.GameObjects.Image[]>();
  private readonly visibleCrews = new Set<string>();
  private readonly spriteVisualCache = new Map<string, { key: string; frame: number; x: number; y: number; size: number; depth?: number }>();
  private readonly terrainDetails: Phaser.GameObjects.Image[] = [];
  private readonly mountainFoliage: Phaser.GameObjects.Image[] = [];
  private readonly attackVisualUntil = new Map<string, number>();
  private readonly attackVisualStartedAt = new Map<string, number>();
  /** Presentation-only hit feedback; never affects simulation HP, targeting or fog. */
  private readonly damageFlashUntil = new Map<string, number>();
  private readonly lastMovementDustAt = new Map<string, number>();
  private movementDustSecond = -1;
  private movementDustCount = 0;
  private lastDetailBounds = '';
  private detailsDirty = true;
  private readonly lastEntityView = { x: NaN, y: NaN, width: NaN, height: NaN };
  private selectionGraphics!: Phaser.GameObjects.Graphics;
  private selectionBoxGraphics!: Phaser.GameObjects.Graphics;
  private entityGraphics!: Phaser.GameObjects.Graphics;
  private worldGraphics!: Phaser.GameObjects.Graphics;
  private fogTexture!: Phaser.Textures.CanvasTexture;
  private fogPixels!: Uint32Array;
  private fogImageData!: ImageData;
  private groundGraphics!: Phaser.GameObjects.Graphics;
  private contour: ContourLayer | null = null;
  private placementGhostGraphics!: Phaser.GameObjects.Graphics;
  private formationPreviewGraphics!: Phaser.GameObjects.Graphics;
  private placementMode: { kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower'; width: number; height: number; auto?: boolean } | null = null;
  private barricadeDragStart: Point | null = null;
  private barricadeLineCells: Point[] = [];
  private barricadeLastEndCell: Point | null = null;
  private barricadeLineValidation: { valid: boolean; reason?: string } | null = null;
  private attackMoveMode = false;
  private rallyPlacementMode = false;
  private safePointPlacementMode = false;
  private panVelocity = { x: 0, y: 0 };
  private cameraBoundsKey = '';
  private rallyBuildingId: string | null = null;
  private currentActionBarMode = 'none';
  private tooltipManager?: TooltipManager;
  private hoveredEntityId: string | null = null;
  private hoverTooltipTimer: number | null = null;
  private readonly displayPositions = new Map<string, { x: number; y: number }>();
  private readonly motionTracks = new Map<string, MotionTrack>();
  private readonly attackEffects: AttackEffect[] = [];
  private readonly worldEffects: WorldEffect[] = [];
  private selectionVisualSignature = '';
  private firstSteps: FirstStepsCard | null = null;
  private firstStepsNextAt = 0;
  private everSelectedWorker = false;
  private readonly effectPool: Phaser.GameObjects.Image[] = [];
  private readonly projectilePool: Phaser.GameObjects.Image[] = [];
  private lastAmbientSecond = 0;
  private readonly soundSystem = new SoundSystem();
  private lastOwnWood = BALANCE.startingState.wood;
  private lastOwnCoins = BALANCE.startingState.coins;
  private lastOwnStone = BALANCE.startingState.stone ?? 0;
  private readonly lastVisibleEnemies = new Set<string>();
  private readonly underConstructionBuildingIds = new Set<string>();
  private readonly barricadeTopology = new BarricadeTopology();
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};
  private touchBar: TouchBar | null = null;
  private readonly debug = new URLSearchParams(window.location.search).has('debug');
  private readonly fxDebug = new URLSearchParams(window.location.search).has('fxdebug');
  private resultShown = false;
  /** Takes the race a running room match already had, closing the race choice. */
  private rejoinAs: (race: Race | null) => void = () => {};
  private nextHudRefreshAt = 0;
  private lastVisibleCount = -1;
  private lastExploredCount = -1;
  private lastCamX = '';
  private lastCamY = '';
  private lastZoom = '';
  private lastPerformanceFrame = 0;

  constructor() {
    super('Map');
  }

  private asTeam(owner: Owner): Team {
    return owner === 'neutral' ? this.foe : owner;
  }

  /** The one door every player order goes through: multiplayer will send it from here. */
  private send(order: GameCommand | FirstAcceptedOrder): CommandResult;
  private send(order: GroupOrder): GroupResult[];
  private send(order: PlayerOrder): CommandResult | GroupResult[] {
    if (!this.room) return applyOrder(this.simulation, order);
    // Queued to run on both machines; a refusal is reported when it runs.
    this.room.queue(order);
    return 'unitIds' in order
      ? order.unitIds.map((unitId) => ({ unitId, result: { accepted: true } }))
      : { accepted: true };
  }

  private pickAt(worldX: number, worldY: number, accepts: (entity: GameEntity) => boolean): GameEntity | undefined {
    return pickEntity(worldX, worldY, this.simulation.entities.all().filter(accepts),
      (entity) => (entity.category === 'unit' ? this.displayPositions.get(entity.id) ?? entity : entity));
  }

  /** `?ia=treinada`: the opponent plays the champion saved by the local training. */
  private enableTrainedAI(): void {
    const champion = readChampion(this.cache.text.get(TRAINED_AI_KEY));
    this.simulation.enableAI(this.foe, champion?.strategy);
    this.showOpponentBadge(champion
      ? `Adversário: IA campeã do treino (versão ${champion.version}, geração ${champion.generation})`
      : 'Campeã não encontrada: rode o treino primeiro. Jogando contra a IA padrão.');
  }

  private enableFabio(): void {
    this.simulation.enableFabio(this.foe);
    this.showOpponentBadge('Adversário: "Fabio" (joga como você descreveu)');
  }

  /** `?ia=fabio-treinado`: the champion of the Fabio-against-Fabio training. */
  private enableTrainedFabio(): void {
    const champion = readFabioChampion(this.cache.text.get(TRAINED_FABIO_KEY));
    this.simulation.enableFabio(this.foe, { tuning: champion?.tuning });
    this.showOpponentBadge(champion
      ? `Adversário: "Fabio" treinado (versão ${champion.version}, geração ${champion.generation})`
      : 'Fabio treinado não encontrado: rode o TREINAR_FABIO primeiro. Jogando contra o original.');
  }

  /** `?ia=lider` or a profile name: an opponent from the profile league. */
  private enableLeagueOpponent(wanted: string): void {
    const { profile, tuning, generation } = readLeagueOpponent(wanted, this.cache.text.get(LEAGUE_KEY));
    this.simulation.enableFabio(this.foe, { tuning });
    const who = wanted === 'lider' ? `líder da liga, ${profile.name}` : `perfil ${profile.name}`;
    this.showOpponentBadge(generation === null
      ? `Adversário: ${who} (ponto de partida, sem treino)`
      : `Adversário: ${who} (liga, geração ${generation})`);
  }

  /** Saves this match to disk when the game was opened by one of the JOGAR_*.bat files. */
  private startRecording(): void {
    const badge = document.createElement('div');
    badge.id = 'recording-badge';
    badge.style.cssText = 'position:fixed;left:50%;top:92px;transform:translateX(-50%);z-index:50;pointer-events:none;'
      + 'padding:2px 8px;border-radius:4px;background:#000b;color:#fff;font:11px sans-serif';
    badge.textContent = '● Gravação ligada';
    document.body.append(badge);
    this.events.once('shutdown', () => badge.remove());
    const startedAt = new Date();
    const write = createBrowserSink(recordingId(startedAt), (ok) => {
      badge.textContent = ok ? '● Gravando partida' : '⚠ A gravação não está sendo salva';
    }, this.domListeners.signal);
    recordMatch(this.simulation, this.side, {
      write,
      info: { data: startedAt.toISOString(), adversario: window.location.search },
      view: () => {
        const view = this.cameras.main.worldView;
        return [view.x, view.y, view.width, view.height].map((value) => Math.round(value / CELL_SIZE));
      },
    });
  }

  /** The player's race is set before the first tick; the AI always plays without one. */
  private chooseRace(): void {
    const pick = (race: Race | null) => {
      this.simulation.setRace(this.side, race);
      registerRaceVariants(this, race);
      // The game hides still units in forests; training and headless matches keep the old rules.
      this.simulation.forestCover.enabled = true;
      this.simulation.platoons.enabled = true;
      // In a room both players command platoons; the computer does not.
      this.simulation.platoons.teams = new Set(this.room ? ['blue', 'red'] : [this.side]);
      this.visualFog.setSightRule((building, radius) => buildingSight(raceOf(this.simulation.races, building.team), radius));
      this.simulation.gameSpeed = 1;
      document.querySelector('#game')?.setAttribute('data-player-race', race ?? 'none');
      const label = document.querySelector('#team-race');
      if (label) label.textContent = race ? RACE_NAMES[race] : '';
      this.room?.ready(race);
    };
    let close = () => {};
    this.rejoinAs = (race) => {
      close();
      close = () => {};
      pick(race);
    };
    if (!shouldAskRace(window.location.search, navigator.webdriver)) {
      pick(wantedRace(window.location.search) ?? null);
      return;
    }
    this.simulation.gameSpeed = 0;
    const askRace = () => { close = openRacePicker(pick, showMenu); };
    const showMenu = () => {
      close = openMainMenu(askRace);
    };
    // Whoever opened a room has already chosen to play.
    if (this.room) askRace(); else showMenu();
    this.events.once('shutdown', () => close());
  }

  /** Joins the room: from here on the match only advances together with the other player's. */
  private openRoom(code: string): void {
    const room = new Room(this.simulation, {
      channel: serverChannel(document.baseURI, code, this.side),
      delay: ONLINE_DELAY_TICKS,
      side: this.side,
      map: `${__RTS_BUILD__}:${this.simulation.seed}:${mapLayout.mode}:${mapLayout.water ?? ''}`,
      onStart: (race) => {
        this.simulation.setRace(this.foe, race);
        registerRaceVariants(this, race);
      },
      onResume: (own, theirs) => {
        this.simulation.setRace(this.foe, theirs);
        registerRaceVariants(this, theirs);
        this.rejoinAs(own);
      },
      onApplied: (order, result) => this.reportRefusal(order, result),
    });
    this.room = room;
    const badge = document.createElement('div');
    badge.id = 'versus-status';
    badge.setAttribute('role', 'status');
    badge.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:50;pointer-events:none;'
      + 'padding:4px 12px;border-radius:4px;background:#000c;color:#fff;font:13px sans-serif;text-align:center';
    const text = document.createElement('div');
    badge.append(text);
    // Whoever created the room sends the invitation; above the race choice, so it can go out at once.
    let invite: HTMLButtonElement | null = null;
    if (this.side === 'blue') {
      const link = roomAddress(window.location.href, code, 'red');
      invite = document.createElement('button');
      invite.type = 'button';
      invite.id = 'btn-room-invite';
      invite.textContent = `Copiar convite da sala ${code}`;
      invite.style.cssText = 'margin-top:4px;padding:4px 10px;pointer-events:auto;cursor:pointer';
      invite.addEventListener('click', () => {
        const copied = navigator.clipboard?.writeText(link) ?? Promise.reject(new Error('no clipboard'));
        // Without permission to copy, the address is shown to be copied by hand.
        void copied.then(() => { invite!.textContent = 'Convite copiado!'; }, () => window.prompt('Envie este endereço:', link));
      });
      badge.append(invite);
      badge.style.zIndex = '130';
    }
    const claim = document.createElement('button');
    claim.type = 'button';
    claim.id = 'btn-room-claim';
    claim.textContent = 'Encerrar e ficar com a vitória';
    claim.hidden = true;
    claim.style.cssText = 'margin-top:4px;padding:4px 10px;pointer-events:auto;cursor:pointer';
    claim.addEventListener('click', () => room.claim(performance.now()));
    badge.append(claim);
    document.body.append(badge);
    // Giving up takes a second click, so that a stray one does not end the match.
    const surrender = document.createElement('button');
    surrender.type = 'button';
    surrender.id = 'btn-surrender';
    surrender.textContent = 'Desistir';
    surrender.hidden = true;
    let disarm = 0;
    surrender.addEventListener('click', () => {
      window.clearTimeout(disarm);
      if (surrender.dataset.armed) {
        this.room?.queue({ type: 'surrender', team: this.side });
        delete surrender.dataset.armed;
        surrender.textContent = 'Desistir';
        return;
      }
      surrender.dataset.armed = '1';
      surrender.textContent = 'Desistir mesmo?';
      disarm = window.setTimeout(() => {
        delete surrender.dataset.armed;
        surrender.textContent = 'Desistir';
      }, 3000);
    });
    const pause = document.querySelector('#btn-pause');
    surrender.className = pause?.className ?? '';
    pause?.after(surrender);
    const stop = steadyTimer(() => {
      const now = performance.now();
      room.pump(now);
      const status = room.status(now);
      badge.dataset.status = status;
      text.textContent = ROOM_TEXT[status];
      if (invite) invite.hidden = status !== 'choosing' && status !== 'waiting';
      badge.hidden = status === 'playing' || Boolean(this.simulation.result);
      claim.hidden = !room.canClaim(now);
      if (!claim.hidden) badge.style.zIndex = '130';
      surrender.hidden = (status !== 'playing' && status !== 'stalled') || Boolean(this.simulation.result);
    });
    // Neither side can stop the other's clock, and test tools would break the match.
    document.querySelector('#btn-pause')?.setAttribute('hidden', '');
    document.querySelector('#btn-toggle-sandbox')?.setAttribute('hidden', '');
    this.events.once('shutdown', () => {
      stop();
      room.close();
      badge.remove();
      surrender.remove();
    });
  }

  /** In a room an order runs a moment after it is given, and only then is it known to be refused. */
  private reportRefusal(order: PlayerOrder, result: CommandResult | GroupResult[]): void {
    const results = Array.isArray(result) ? result : [{ unitId: 'unitId' in order ? order.unitId : '', result }];
    this.noticeIfPlatoonBlocked(results);
    const first = results[0]?.result;
    if (order.type === 'release-formation' || !first || results.some((item) => item.result.accepted)) return;
    const feedback = document.querySelector('#command-feedback');
    if (feedback && !first.accepted) feedback.textContent = `Ordem recusada: ${rejection(first.reason)}.`;
  }

  private showOpponentBadge(text: string): void {
    const badge = document.createElement('div');
    badge.id = 'trained-ai-badge';
    badge.textContent = text;
    badge.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:50;pointer-events:none;'
      + 'padding:3px 10px;border-radius:4px;background:#000b;color:#fff;font:12px sans-serif';
    document.body.append(badge);
    this.events.once('shutdown', () => badge.remove());
  }

  preload(): void {
    preloadTinySwords(this);
    if (this.leagueProfile) this.load.text(LEAGUE_KEY, `${import.meta.env.BASE_URL}${LEAGUE_KEY}.json`);
    if (this.trainedFabio) this.load.text(TRAINED_FABIO_KEY, `${import.meta.env.BASE_URL}${TRAINED_FABIO_KEY}.json`);
    if (this.trainedAI) this.load.text(TRAINED_AI_KEY, `${import.meta.env.BASE_URL}${TRAINED_AI_KEY}.json`);
  }

  create(): void {
    this.installInteractionWake();
    this.events.once('shutdown', () => this.domListeners.abort());
    if (this.roomCode) {
      this.openRoom(this.roomCode);
    } else {
      if (this.trainedAI) this.enableTrainedAI();
      if (this.fabio) this.enableFabio();
      if (this.trainedFabio) this.enableTrainedFabio();
      if (this.leagueProfile) this.enableLeagueOpponent(this.leagueProfile);
    }
    this.chooseRace();
    if (__RTS_RECORD__ && !this.roomCode) this.startRecording();
    if (new URLSearchParams(window.location.search).has('perf')) this.events.once('create', () => this.installDiagnostics());
    const worldWidth = this.map.width * CELL_SIZE;
    const worldHeight = this.map.height * CELL_SIZE;
    this.cameras.main.setBackgroundColor('#47aaa7');
    registerBarricadeTextures(this);
    registerUnitVariants(this);
    this.cameras.main.setBounds(0, 0, worldWidth, worldHeight);
    this.cameras.main.setZoom(Math.max(START_ZOOM, this.getMapCoverZoom()));
    const [baseX, baseY] = this.map.definition.teamStarts[this.side].base;
    this.cameras.main.centerOn((baseX + 6) * CELL_SIZE, (baseY + 2) * CELL_SIZE);
    const handleResize = () => {
      const camera = this.cameras.main;
      const minZoom = this.getMapCoverZoom();
      if (camera.zoom < minZoom) camera.setZoom(minZoom);
      camera.centerOn(camera.midPoint.x, camera.midPoint.y);
    };
    this.scale.on(Phaser.Scale.Events.RESIZE, handleResize);
    this.events.once('shutdown', () => this.scale.off(Phaser.Scale.Events.RESIZE, handleResize));
    for (const entity of this.simulation.entities.all()) {
      if (entity.category === 'unit') this.displayPositions.set(entity.id, { x: entity.x, y: entity.y });
    }
    this.visualFog.update(this.displayPositions);
    const tiles = this.textures.get('tiny-terrain');
    const terrainHigh = this.textures.get('tiny-terrainHigh');
    for (const atlas of [tiles, terrainHigh]) {
      if (atlas?.key === '__MISSING') continue;
      if (!atlas.has('grass')) atlas.add('grass', 0, 64, 64, 64, 64);
      for (let row = 0; row < 6; row += 1) {
        for (let col = 0; col < 9; col += 1) {
          const frame = row * 9 + col;
          if (!atlas.has(String(frame))) atlas.add(String(frame), 0, col * 64, row * 64, 64, 64);
        }
      }
    }
    if (terrainHigh?.key !== '__MISSING') {
      if (!terrainHigh.has('cliff-left')) terrainHigh.add('cliff-left', 0, 320, 256, 64, 128);
      if (!terrainHigh.has('cliff-center')) terrainHigh.add('cliff-center', 0, 384, 256, 64, 128);
      if (!terrainHigh.has('cliff-right')) terrainHigh.add('cliff-right', 0, 448, 256, 64, 128);
      if (!terrainHigh.has('cliff-side')) terrainHigh.add('cliff-side', 0, 512, 256, 64, 128);
    }
    // Needs the Tiny Swords ground; the procedural fallback keeps flat square cells.
    this.contour = this.textures.exists('tiny-terrain')
      ? new ContourLayer(this, this.map.width, this.map.height, CELL_SIZE, WORLD_LAYER_DEPTHS.contour) : null;
    this.drawMap();
    // One pixel per cell, stretched with nearest filtering: a single textured quad
    // instead of thousands of rectangles re-tessellated on every vision change.
    if (this.textures.exists('fog-mask')) this.textures.remove('fog-mask');
    this.fogTexture = this.textures.createCanvas('fog-mask', this.map.width, this.map.height)!;
    this.fogTexture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.fogImageData = this.fogTexture.getContext().createImageData(this.map.width, this.map.height);
    this.fogPixels = new Uint32Array(this.fogImageData.data.buffer);
    this.add.image(0, 0, 'fog-mask').setOrigin(0, 0).setScale(CELL_SIZE);
    this.drawFog();
    this.groundGraphics = this.add.graphics().setDepth(WORLD_LAYER_DEPTHS.ground);
    this.entityGraphics = this.add.graphics();
    this.entityGraphics.setDepth(WORLD_LAYER_DEPTHS.entityOverlays);
    this.worldGraphics = this.add.graphics();
    this.worldGraphics.setDepth(WORLD_LAYER_DEPTHS.worldEffects);
    this.drawEntities();
    this.selectionGraphics = this.add.graphics();
    this.selectionGraphics.setDepth(WORLD_LAYER_DEPTHS.selection);
    this.selectionBoxGraphics = this.add.graphics();
    this.selectionBoxGraphics.setDepth(WORLD_LAYER_DEPTHS.interaction);
    this.placementGhostGraphics = this.add.graphics();
    this.placementGhostGraphics.setDepth(WORLD_LAYER_DEPTHS.interaction);
    this.formationPreviewGraphics = this.add.graphics();
    this.formationPreviewGraphics.setDepth(WORLD_LAYER_DEPTHS.interaction);
    this.refreshSelection();
    this.refreshTeamStatus();
    this.input.mouse?.disableContextMenu();
    (window as Window & { __simulation?: Simulation }).__simulation = this.simulation;
    if (this.fxDebug) this.installFxDebugPanel();

    const minimapCanvas = document.querySelector<HTMLCanvasElement>('#minimap');
    if (minimapCanvas) {
      this.minimap.attach(minimapCanvas, (cellX, cellY) => {
        this.centerCameraOn(cellX, cellY);
      });
    }
    const hud = document.body;
    if (shouldShow(window.location.search, wasDismissed())) this.firstSteps = mountFirstSteps(hud);
    this.events.on('shutdown', () => {
      this.minimap.detach();
      this.firstSteps?.remove();
      this.firstSteps = null;
    });

    const soundBtn = document.querySelector<HTMLButtonElement>('#btn-sound-toggle');
    const updateSoundBtn = () => {
      if (!soundBtn) return;
      const on = this.soundSystem.isEnabled();
      soundBtn.textContent = on ? '🔊' : '🔇';
      soundBtn.setAttribute('aria-label', on ? 'Desativar áudio' : 'Ativar áudio');
      soundBtn.dataset.tooltipDescription = on ? 'Os sons estão ativos. Clique para silenciar.' : 'O áudio está silenciado. Clique para ativar os sons.';
      soundBtn.classList.toggle('muted', !on);
    };
    updateSoundBtn();
    soundBtn?.addEventListener('click', () => {
      this.soundSystem.unlock();
      this.soundSystem.toggle();
      updateSoundBtn();
    }, { signal: this.domListeners.signal });

    const keyboard = this.input.keyboard;
    if (keyboard) {
      for (const name of ['W', 'A', 'S', 'D', 'UP', 'DOWN', 'LEFT', 'RIGHT']) {
        this.keys[name] = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes[name as keyof typeof Phaser.Input.Keyboard.KeyCodes]);
      }
    }

    const onDown = (pointer: Phaser.Input.Pointer): void => {
      this.soundSystem.unlock();
      if (this.simulation.result) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.dragStart = { x: pointer.x, y: pointer.y, worldX: world.x, worldY: world.y };
      this.lastPointer = { x: pointer.x, y: pointer.y };
      this.dragged = false;

      if (this.placementMode?.kind === 'barricade' && pointer.button === 0) {
        const gx = Math.floor(world.x / CELL_SIZE);
        const gy = Math.floor(world.y / CELL_SIZE);
        this.barricadeDragStart = [gx, gy];
        this.barricadeLastEndCell = [gx, gy];
        this.barricadeLineCells = computeLineCells([gx, gy], [gx, gy], { width: this.map.width, height: this.map.height });
        const builder = this.builderForPlacement('barricade', [gx, gy]);
        this.barricadeLineValidation = builder
          ? this.simulation.construction.validateBuildLine({
              type: 'build-line',
              team: this.side,
              builderId: builder.id,
              buildingKind: 'barricade',
              cells: this.barricadeLineCells,
            }, this.simulation.clock.ticks)
          : { valid: false, reason: 'unknown-unit' };
        this.dragMode = 'barricade';
        return;
      }

      this.dragMode = pointer.button === 0 ? 'select' : 'pan';
    };
    const onMove = (pointer: Phaser.Input.Pointer): void => {
      const pointerWorld = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      document.querySelector('#game')?.setAttribute('data-pointer-world', `${pointerWorld.x.toFixed(2)},${pointerWorld.y.toFixed(2)}`);
      if (this.simulation.result) return;
      if (!this.placementMode && !this.dragStart) this.updateWorldTooltip(pointer);
      if (this.placementMode) {
        if (this.placementMode.kind === 'barricade') {
          const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
          const gx = Math.floor(world.x / CELL_SIZE);
          const gy = Math.floor(world.y / CELL_SIZE);
          const builder = this.builderForPlacement('barricade', [gx, gy]);

          if (this.barricadeDragStart) {
            if (!this.barricadeLastEndCell || this.barricadeLastEndCell[0] !== gx || this.barricadeLastEndCell[1] !== gy) {
              this.barricadeLastEndCell = [gx, gy];
              this.barricadeLineCells = computeLineCells(this.barricadeDragStart, [gx, gy], { width: this.map.width, height: this.map.height });
              this.barricadeLineValidation = builder
                ? this.simulation.construction.validateBuildLine({
                    type: 'build-line',
                    team: this.side,
                    builderId: builder.id,
                    buildingKind: 'barricade',
                    cells: this.barricadeLineCells,
                  }, this.simulation.clock.ticks)
                : { valid: false, reason: 'unknown-unit' };
            }
          } else {
            this.barricadeLineCells = [[gx, gy]];
            this.barricadeLineValidation = builder
              ? this.simulation.construction.validateBuildLine({
                  type: 'build-line',
                  team: this.side,
                  builderId: builder.id,
                  buildingKind: 'barricade',
                  cells: this.barricadeLineCells,
                }, this.simulation.clock.ticks)
              : { valid: false, reason: 'unknown-unit' };
          }

          this.placementGhostGraphics.clear();
          const base = this.simulation.entities.get(`${this.side}-base`);
          if (base && base.category === 'building') {
            const baseCenterPxX = (base.x + base.width / 2) * CELL_SIZE;
            const baseCenterPxY = (base.y + base.height / 2) * CELL_SIZE;
            this.placementGhostGraphics.lineStyle(1.5, 0x6da2b5, 0.35);
            this.placementGhostGraphics.strokeCircle(baseCenterPxX, baseCenterPxY, BALANCE.construction.maxDistanceFromBase * CELL_SIZE);
          }

          const isValid = this.barricadeLineValidation?.valid ?? false;
          const color = isValid ? 0x44dd88 : 0xdd4444;

          this.placementGhostGraphics.fillStyle(color, 0.35);
          this.placementGhostGraphics.lineStyle(2, color, 1);
          for (const [cx, cy] of this.barricadeLineCells) {
            this.placementGhostGraphics.fillRect(cx * CELL_SIZE, cy * CELL_SIZE, CELL_SIZE, CELL_SIZE);
            this.placementGhostGraphics.strokeRect(cx * CELL_SIZE, cy * CELL_SIZE, CELL_SIZE, CELL_SIZE);
          }

          const count = this.barricadeLineCells.length;
          const piece = buildingCost(this.simulation.races[this.side], 'barricade');
          const woodCost = count * piece.wood;
          const stoneCost = count * piece.stone;
          const fb = document.querySelector('#command-feedback');
          if (fb) {
            if (this.barricadeDragStart) {
              fb.textContent = isValid
                ? `Linha de ${count} barricada(s) válida. Custo: ${woodCost} madeira, ${stoneCost} pedra.`
                : `Linha de ${count} barricada(s) inválida: ${rejection(this.barricadeLineValidation?.reason)} (Custo: ${woodCost}m, ${stoneCost}p).`;
            } else {
              fb.textContent = `Construir Barricada (${woodCost}m, ${stoneCost}p). Clique e arraste para traçar linha.`;
            }
          }
          return;
        }

        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const gx = Math.floor(world.x / CELL_SIZE);
        const gy = Math.floor(world.y / CELL_SIZE);
        const { kind, width, height } = this.placementMode;
        const config = BALANCE.buildings[kind];
        const cost = buildingCost(this.simulation.races[this.side], kind);
        const stock = this.simulation.teams[this.side];
        let valid = this.simulation.entities.isAreaFreeForBuilding(gx, gy, width, height)
          && stock.coins >= cost.coins && stock.wood >= cost.wood && stock.stone >= cost.stone;
        const base = this.simulation.entities.get(`${this.side}-base`);
        let outOfBuildRange = false;
        if (this.simulation.construction.buildReach(this.side, gx + (width - 1) / 2, gy + (height - 1) / 2) === 'out') {
          valid = false;
          outOfBuildRange = true;
        }
        for (let y = gy; y < gy + height; y += 1) {
          for (let x = gx; x < gx + width; x += 1) {
            if (this.simulation.fog.stateAt(this.side, x, y) === 'unknown') valid = false;
          }
        }
        this.placementGhostGraphics.clear();
        if (base && base.category === 'building') {
          const baseCenterPxX = (base.x + base.width / 2) * CELL_SIZE;
          const baseCenterPxY = (base.y + base.height / 2) * CELL_SIZE;
          this.placementGhostGraphics.lineStyle(1.5, 0x6da2b5, 0.35);
          this.placementGhostGraphics.strokeCircle(baseCenterPxX, baseCenterPxY, BALANCE.construction.maxDistanceFromBase * CELL_SIZE);
        }
        for (const village of this.simulation.entities.all()) {
          if (village.category !== 'building' || village.kind !== 'village' || village.team !== this.side) continue;
          this.placementGhostGraphics.lineStyle(1.5, 0x6da2b5, 0.35);
          this.placementGhostGraphics.strokeCircle((village.x + village.width / 2) * CELL_SIZE,
            (village.y + village.height / 2) * CELL_SIZE, BALANCE.construction.maxDistanceFromVillage * CELL_SIZE);
        }
        const ghostCenterPxX = (gx + width / 2) * CELL_SIZE;
        const ghostCenterPxY = (gy + height / 2) * CELL_SIZE;
        this.placementGhostGraphics.lineStyle(1, valid ? 0x44dd88 : 0xdd4444, 0.35);
        if (this.placementMode.kind === 'tower') {
          const halfSpan = buildingSight(this.simulation.races[this.side], 9);
          this.placementGhostGraphics.strokeRect(
            (gx - halfSpan) * CELL_SIZE,
            (gy - halfSpan) * CELL_SIZE,
            (width + halfSpan * 2) * CELL_SIZE,
            (height + halfSpan * 2) * CELL_SIZE,
          );
        } else {
          this.placementGhostGraphics.strokeCircle(ghostCenterPxX, ghostCenterPxY,
            buildingSight(this.simulation.races[this.side], config.vision) * CELL_SIZE);
        }
        this.placementGhostGraphics.fillStyle(valid ? 0x44dd88 : 0xdd4444, 0.35);
        this.placementGhostGraphics.fillRect(gx * CELL_SIZE, gy * CELL_SIZE, width * CELL_SIZE, height * CELL_SIZE);
        this.placementGhostGraphics.lineStyle(2, valid ? 0x44dd88 : 0xdd4444, 1);
        this.placementGhostGraphics.strokeRect(gx * CELL_SIZE, gy * CELL_SIZE, width * CELL_SIZE, height * CELL_SIZE);
        if (outOfBuildRange) {
          const fb = document.querySelector('#command-feedback');
          if (fb && fb.textContent !== 'Posição além do alcance da Base e das vilas tomadas.') {
            fb.textContent = 'Posição além do alcance da Base e das vilas tomadas.';
          }
        }
      }
      if (this.attackMoveMode) {
        this.placementGhostGraphics.clear();
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const gx = Math.floor(world.x / CELL_SIZE);
        const gy = Math.floor(world.y / CELL_SIZE);
        const cx = (gx + 0.5) * CELL_SIZE;
        const cy = (gy + 0.5) * CELL_SIZE;
        this.placementGhostGraphics.lineStyle(2, 0xff4444, 0.85);
        this.placementGhostGraphics.strokeCircle(cx, cy, CELL_SIZE * 0.6);
        this.placementGhostGraphics.lineStyle(1.5, 0xff4444, 0.9);
        this.placementGhostGraphics.lineBetween(cx - CELL_SIZE * 0.8, cy, cx + CELL_SIZE * 0.8, cy);
        this.placementGhostGraphics.lineBetween(cx, cy - CELL_SIZE * 0.8, cx, cy + CELL_SIZE * 0.8);
        this.placementGhostGraphics.fillStyle(0xff4444, 0.2);
        this.placementGhostGraphics.fillRect(gx * CELL_SIZE, gy * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      }
      if (this.rallyPlacementMode) {
        this.placementGhostGraphics.clear();
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const gx = Math.floor(world.x / CELL_SIZE);
        const gy = Math.floor(world.y / CELL_SIZE);
        const cx = (gx + 0.5) * CELL_SIZE;
        const cy = (gy + 0.5) * CELL_SIZE;
        this.placementGhostGraphics.lineStyle(2, 0xfacc15, 0.9);
        this.placementGhostGraphics.strokeCircle(cx, cy, CELL_SIZE * 0.5);
        this.placementGhostGraphics.fillStyle(0xfacc15, 0.25);
        this.placementGhostGraphics.fillRect(gx * CELL_SIZE, gy * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        this.placementGhostGraphics.lineStyle(2, 0xffffff, 0.9);
        this.placementGhostGraphics.lineBetween(cx, cy + 4, cx, cy - 10);
        this.placementGhostGraphics.fillStyle(0xfacc15, 0.95);
        this.placementGhostGraphics.fillTriangle(cx, cy - 10, cx + 8, cy - 7, cx, cy - 4);
      }

      // Render tactical formation preview when military units are selected
      const militaryUnits = this.selection.selectedEntities.filter(
        (e): e is UnitEntity => e.category === 'unit' && e.team === this.side && isMilitaryKind(e.kind) && e.hp > 0,
      );
      if (militaryUnits.length >= 2 && this.selection.formation !== null && !this.placementMode && !this.rallyPlacementMode && !this.safePointPlacementMode && !this.dragged) {
        this.formationPreviewGraphics.clear();
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const gx = Math.floor(world.x / CELL_SIZE);
        const gy = Math.floor(world.y / CELL_SIZE);
        if (this.map.contains(gx, gy)) {
          let sumX = 0;
          let sumY = 0;
          for (const u of militaryUnits) {
            sumX += u.x;
            sumY += u.y;
          }
          const cx = Math.round(sumX / militaryUnits.length);
          const cy = Math.round(sumY / militaryUnits.length);
          const dir = getMarchDirection([cx, cy], [gx, gy]);
          const unitInfos: FormationUnitInfo[] = militaryUnits.map((u) => ({
            id: u.id,
            kind: u.kind,
            movement: u.movement,
            x: u.x,
            y: u.y,
          }));
          const slots = assignFormationSlots(unitInfos, this.selection.formation, [gx, gy], dir);
          for (const slot of slots) {
            const [sx, sy] = slot.destination;
            if (!this.map.contains(sx, sy)) continue;
            const px = sx * CELL_SIZE;
            const py = sy * CELL_SIZE;
            const isVanguard = slot.role === 'vanguard';
            const color = isVanguard ? 0x38bdf8 : 0x0284c7;
            this.formationPreviewGraphics.fillStyle(color, 0.28);
            this.formationPreviewGraphics.fillRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
            this.formationPreviewGraphics.lineStyle(1, color, 0.7);
            this.formationPreviewGraphics.strokeRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          }
        }
      } else {
        this.formationPreviewGraphics.clear();
      }

      if (!pointer.isDown || !this.dragStart || !this.lastPointer) return;
      const slop = CLICK_SLOP[this.dragMode ?? 'select'];
      if (Math.hypot(pointer.x - this.dragStart.x, pointer.y - this.dragStart.y) > slop) this.dragged = true;
      if (this.dragged && this.dragMode === 'pan') {
        this.cameras.main.scrollX -= (pointer.x - this.lastPointer.x) / this.cameras.main.zoom;
        this.cameras.main.scrollY -= (pointer.y - this.lastPointer.y) / this.cameras.main.zoom;
      } else if (this.dragged && this.dragMode === 'select' && !this.placementMode && !this.attackMoveMode && !this.rallyPlacementMode && !this.safePointPlacementMode) {
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        this.drawSelectionBox(this.dragStart.worldX, this.dragStart.worldY, world.x, world.y);
      }
      this.lastPointer = { x: pointer.x, y: pointer.y };
    };
    const onUp = (pointer: Phaser.Input.Pointer): void => {
      if (this.simulation.result) return;
      if (this.safePointPlacementMode) {
        const feedback = document.querySelector('#command-feedback');
        if (pointer.button === 0 && !this.dragged) {
          const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
          const landing = this.landClick([Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE)]);
          const point: Point | null = landing?.destination ?? null;
          const civilians = point ? this.selectedOwnCivilians() : [];
          const accepted = civilians.filter((unit) => this.send(
            { type: 'set-safe-point', team: this.side, unitId: unit.id, point }).accepted).length;
          if (accepted > 0) this.soundSystem.play('order');
          if (feedback && landing) {
            feedback.textContent = accepted > 0
              ? `Safe point definido em (${landing.destination.join(', ')}) para ${accepted} unidade(s).`
              : 'Safe point indisponível para essa posição.';
          }
        } else if (pointer.button === 2 && feedback) {
          feedback.textContent = 'Definição de safe point cancelada.';
        }
        this.safePointPlacementMode = false;
        this.placementGhostGraphics.clear();
        this.dragStart = null;
        this.lastPointer = null;
        this.dragMode = null;
        this.selectionBoxGraphics.clear();
        this.refreshSelection();
        this.drawSelectionVisuals();
        return;
      }
      if (this.rallyPlacementMode) {
        if (pointer.button === 0 && !this.dragged) {
          const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
          const landing = this.rallyBuildingId ? this.landClick([Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE)]) : null;
          if (this.rallyBuildingId && landing) {
            const destination = landing.destination;
            const b = this.simulation.entities.get(this.rallyBuildingId);
            const bLabel = b && b.category === 'building' ? LABELS[b.kind] : 'Construção';
            const res = this.send({
              type: 'set-rally-point',
              team: this.side,
              buildingId: this.rallyBuildingId,
              point: destination,
              ...(landing.requested ? { requested: landing.requested } : {}),
            });
            if (res.accepted) this.soundSystem.play('order');
            const feedback = document.querySelector('#command-feedback');
            if (feedback) {
              feedback.textContent = res.accepted
                ? `Ponto de reunião da ${bLabel} definido para (${destination.join(', ')}).`
                : `Ponto de reunião indisponível: ${rejection(res.reason)}.`;
            }
          }
        } else if (pointer.button === 2) {
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = 'Definição de ponto de reunião cancelada.';
        }
        this.rallyPlacementMode = false;
        this.rallyBuildingId = null;
        this.placementGhostGraphics.clear();
        this.dragStart = null;
        this.lastPointer = null;
        this.dragMode = null;
        this.selectionBoxGraphics.clear();
        this.refreshSelection();
        this.refreshTeamStatus();
        return;
      }
      if (this.attackMoveMode) {
        if (pointer.button === 0 && !this.dragged) {
          const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
          const clicked: Point = [Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE)];
          const landing = this.landClick(clicked);
          if (!landing) {
            this.refreshSelection();
            this.dragStart = null;
            this.lastPointer = null;
            this.dragMode = null;
            this.selectionBoxGraphics.clear();
            return;
          }
          const destination = landing.destination;
          const results = this.send({
            type: 'group-move', team: this.side, unitIds: [...this.selection.selectedIds], destination, attackMove: true,
            formation: this.selection.formation, requested: landing.requested,
          });
          this.noticeIfPlatoonBlocked(results);
          const accepted = results.filter((item) => item.result.accepted).length;
          if (accepted > 0) {
            this.soundSystem.play('order');
            this.addWorldEffect('ring', (destination[0] + 0.5) * CELL_SIZE, (destination[1] + 0.5) * CELL_SIZE, this.side, 0xff4d4f, FX_VISUALS.orderDurationMs, 1);
          }
          const feedback = document.querySelector('#command-feedback');
          if (feedback) {
            feedback.textContent = results.length === 0
              ? `Selecione uma unidade ${this.sideWord} para Attack Move.`
              : accepted > 0
                ? `${accepted} ordem(ns) de Attack Move enviada(s) para (${destination.join(', ')}).`
                : `Attack Move indisponível: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`;
          }
        } else if (pointer.button === 2) {
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = 'Modo Attack Move cancelado.';
        }
        this.attackMoveMode = false;
        this.placementGhostGraphics.clear();
        this.formationPreviewGraphics.clear();
        this.dragStart = null;
        this.lastPointer = null;
        this.dragMode = null;
        this.selectionBoxGraphics.clear();
        this.refreshSelection();
        this.refreshTeamStatus();
        return;
      }
      if (this.placementMode) {
        if (this.placementMode.kind === 'barricade') {
          if (pointer.button === 0) {
            const lineStart = this.barricadeLineCells[0] ?? [0, 0];
            const builder = this.builderForPlacement('barricade', lineStart);
            if (!builder && this.placementMode.auto) this.warnNoBuilder('barricade');
            if (builder && this.barricadeLineCells.length > 0) {
              if (this.barricadeLineValidation?.valid) {
                const result = this.send({
                  type: 'build-line',
                  team: this.side,
                  builderId: builder.id,
                  buildingKind: 'barricade',
                  cells: this.barricadeLineCells,
                });
                if (result.accepted) this.soundSystem.play('order');
                const feedback = document.querySelector('#command-feedback');
                if (feedback) {
                  feedback.textContent = result.accepted
                    ? (this.barricadeLineCells.length === 1
                        ? 'Construção de Barricada iniciada.'
                        : `Construção de ${this.barricadeLineCells.length} barricadas iniciada!`)
                    : `Construção indisponível: ${rejection(result.reason)}.`;
                }
              } else {
                const feedback = document.querySelector('#command-feedback');
                if (feedback) {
                  feedback.textContent = `Linha de barricadas inválida: ${rejection(this.barricadeLineValidation?.reason)}. Ordem cancelada.`;
                }
              }
            }
          } else if (pointer.button === 2) {
            const feedback = document.querySelector('#command-feedback');
            if (feedback) feedback.textContent = 'Modo de construção de barricada cancelado.';
          }
          this.placementMode = null;
          this.barricadeDragStart = null;
          this.barricadeLineCells = [];
          this.barricadeLastEndCell = null;
          this.barricadeLineValidation = null;
          this.placementGhostGraphics.clear();
          this.dragStart = null;
          this.lastPointer = null;
          this.dragMode = null;
          this.selectionBoxGraphics.clear();
          this.refreshSelection();
          this.refreshTeamStatus();
          return;
        }

        if (pointer.button === 0 && !this.dragged) {
          const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
          const gx = Math.floor(world.x / CELL_SIZE);
          const gy = Math.floor(world.y / CELL_SIZE);
          const builder = this.builderForPlacement(this.placementMode.kind, [gx, gy]);
          if (!builder && this.placementMode.auto) {
            this.warnNoBuilder(this.placementMode.kind);
          }
          if (builder) {
            const result = this.send({
              type: 'build',
              team: this.side,
              builderId: builder.id,
              buildingKind: this.placementMode.kind,
              position: [gx, gy],
            });
            if (result.accepted) this.soundSystem.play('order');
            const feedback = document.querySelector('#command-feedback');
            if (feedback) feedback.textContent = result.accepted
              ? `Construção de ${LABELS[this.placementMode.kind]} iniciada em (${gx}, ${gy}).`
              : `Construção indisponível: ${rejection(result.reason)}.`;
          }
        } else if (pointer.button === 2) {
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = 'Modo de construção cancelado.';
        }
        this.placementMode = null;
        this.placementGhostGraphics.clear();
        this.dragStart = null;
        this.lastPointer = null;
        this.dragMode = null;
        this.selectionBoxGraphics.clear();
        this.refreshSelection();
        this.refreshTeamStatus();
        return;
      }

      if (this.dragMode === 'select' && this.dragStart) {
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const shift = pointer.event.shiftKey;
        if (this.dragged) {
          this.selection.selectRect(
            Math.floor(this.dragStart.worldX / CELL_SIZE), Math.floor(this.dragStart.worldY / CELL_SIZE),
            Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE), shift,
          );
        } else {
          const picked = this.pickAt(world.x, world.y, (entity) => entity.team === this.side)
            ?? (pointer.wasTouch ? this.ownUnitNear(world.x, world.y) : undefined);
          this.selection.selectAt(picked?.x ?? Math.floor(world.x / CELL_SIZE),
            picked?.y ?? Math.floor(world.y / CELL_SIZE), shift, pointer.event.ctrlKey);
          if (this.debug) this.inspect(pointer);
        }
        this.soundSystem.play('click');
        this.refreshSelection();
      } else if (this.dragMode === 'pan' && !this.dragged && pointer.button === 2) {
        const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const destination: [number, number] = [Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE)];
        // Only an enemy or a repair target reacts to its drawn body; other clicks stay ground orders.
        const canRepair = this.selection.selectedEntities.some((e) => e.kind === 'builder');
        const canResume = canRepair || this.selection.selectedEntities.some((e) => e.kind === 'worker');
        const archers = this.selection.selectedEntities.filter(
          (e): e is UnitEntity => e.category === 'unit' && e.kind === 'archer' && e.team === this.side);
        const clickedEntity = this.simulation.entities.atCell(destination[0], destination[1])
          ?? this.pickAt(world.x, world.y, (e) => (e.team !== this.side && this.visualFog.isEntityVisible(e))
            || (e.category === 'building' && e.team === this.side
              && ((canRepair && e.hp < e.maxHp) || (canResume && e.underConstruction)
                || (archers.length > 0 && e.kind === 'tower'))));
        const isEnemyVisible = clickedEntity && clickedEntity.team !== this.side && this.visualFog.isEntityVisible(clickedEntity);
        if (isEnemyVisible && clickedEntity) {
          const hypnotism = clickedEntity.category === 'unit' ? this.orderHypnosis(clickedEntity) : null;
          const attackers = this.selection.selectedIds.filter((id) => {
            const unit = this.simulation.entities.get(id);
            return !(unit?.category === 'unit' && unit.kind === 'hypnotist');
          });
          if (hypnotism && attackers.length === 0) {
            const feedback = document.querySelector('#command-feedback');
            if (feedback) feedback.textContent = hypnotism;
            this.refreshSelection();
            this.refreshTeamStatus();
            this.dragStart = null;
            this.lastPointer = null;
            this.dragMode = null;
            this.selectionBoxGraphics.clear();
            return;
          }
          const results = this.send({
            type: 'group-attack', team: this.side, unitIds: [...attackers], targetId: clickedEntity.id,
          });
          this.noticeIfPlatoonBlocked(results);
          const accepted = results.filter((item) => item.result.accepted).length;
          if (accepted > 0) {
            this.soundSystem.play('order');
            const targetX = clickedEntity.category === 'unit' ? clickedEntity.x + 0.5 : clickedEntity.x + clickedEntity.width / 2;
            const targetY = clickedEntity.category === 'unit' ? clickedEntity.y + 0.5 : clickedEntity.y + clickedEntity.height / 2;
            this.addWorldEffect('ring', targetX * CELL_SIZE, targetY * CELL_SIZE,
              this.side, 0xe76d5e, FX_VISUALS.orderDurationMs, 1);
          }
          const feedback = document.querySelector('#command-feedback');
          if (feedback && hypnotism) feedback.textContent = hypnotism;
          else if (feedback) feedback.textContent = results.length === 0
            ? `Selecione uma unidade ${this.sideWord} para atacar.`
            : accepted > 0 ? `${accepted} ordem(ns) de ataque contra ${LABELS[clickedEntity.kind]} enviada(s).`
              : `Ataque indisponível: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`;
          this.refreshSelection();
          this.refreshTeamStatus();
          this.dragStart = null;
          this.lastPointer = null;
          this.dragMode = null;
          this.selectionBoxGraphics.clear();
          return;
        }

        const selectedUnits = this.selection.selectedIds
          .map((id) => this.simulation.entities.get(id))
          .filter((e): e is UnitEntity => e?.category === 'unit' && e.team === this.side);
        // Right-click on an own finished tower with an archer selected: the nearest one goes in.
        if (clickedEntity && clickedEntity.team === this.side && clickedEntity.category === 'building'
          && clickedEntity.kind === 'tower' && !clickedEntity.underConstruction && archers.length > 0
          // A builder in the selection keeps the right-click on a damaged tower as a repair.
          && !(canRepair && clickedEntity.hp < clickedEntity.maxHp)) {
          const nearest = [...archers].sort((a, b) => Math.hypot(a.x - clickedEntity.x, a.y - clickedEntity.y)
            - Math.hypot(b.x - clickedEntity.x, b.y - clickedEntity.y))[0];
          const result = this.send({
            type: 'garrison', team: this.side, unitId: nearest.id, buildingId: clickedEntity.id,
          });
          if (result.accepted) this.soundSystem.play('order');
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = result.accepted
            ? 'Arqueiro indo para a torre.' : `Não foi possível guarnecer a torre: ${rejection(result.reason)}.`;
          this.refreshSelection();
          this.dragStart = null;
          this.lastPointer = null;
          this.dragMode = null;
          this.selectionBoxGraphics.clear();
          return;
        }
        const builders = selectedUnits.filter((u) => u.kind === 'builder');
        // Right-click on an unfinished building: one selected unit takes the work up again.
        if (clickedEntity && clickedEntity.team === this.side && clickedEntity.category === 'building'
          && clickedEntity.underConstruction) {
          const advanced = clickedEntity.kind === 'barricade' || clickedEntity.kind === 'tower';
          const candidates = [...builders, ...(advanced ? [] : selectedUnits.filter((u) => u.kind === 'worker'))]
            .sort((a, b) => Math.hypot(a.x - clickedEntity.x, a.y - clickedEntity.y)
              - Math.hypot(b.x - clickedEntity.x, b.y - clickedEntity.y));
          if (candidates.length > 0) {
            const result = this.send({
              type: 'first-accepted', team: this.side,
              orders: candidates.map((unit) => ({ type: 'repair', team: this.side, builderId: unit.id, buildingId: clickedEntity.id })),
            });
            if (result.accepted) this.soundSystem.play('order');
            const feedback = document.querySelector('#command-feedback');
            if (feedback) feedback.textContent = result.accepted
              ? `Obra retomada: ${LABELS[clickedEntity.kind]}.`
              : result.reason === 'under-construction' ? 'Outra unidade já está nesta obra.'
                : `Não foi possível retomar a obra: ${rejection(result.reason)}.`;
            this.refreshSelection();
            this.refreshTeamStatus();
            this.dragStart = null;
            this.lastPointer = null;
            this.dragMode = null;
            this.selectionBoxGraphics.clear();
            return;
          }
        }
        if (clickedEntity && clickedEntity.team === this.side && clickedEntity.category === 'building' && builders.length > 0) {
          if (clickedEntity.hp < clickedEntity.maxHp) {
            let acceptedCount = 0;
            let lastFailure: CommandResult = { accepted: true };
            for (const b of builders) {
              const res = this.send({
                type: 'repair', team: this.side, builderId: b.id, buildingId: clickedEntity.id,
              });
              if (res.accepted) {
                acceptedCount += 1;
              } else {
                lastFailure = res;
              }
            }
            if (acceptedCount > 0) this.soundSystem.play('order');
            const feedback = document.querySelector('#command-feedback');
            if (feedback) feedback.textContent = acceptedCount > 0
              ? `${acceptedCount > 1 ? `${acceptedCount} construtores iniciando reparo` : 'Reparo'} de ${LABELS[clickedEntity.kind]} iniciado.`
              : `Reparo indisponível: ${lastFailure.accepted ? '' : rejection(lastFailure.reason)}.`;
            this.refreshSelection();
            this.refreshTeamStatus();
            this.dragStart = null;
            this.lastPointer = null;
            this.dragMode = null;
            this.selectionBoxGraphics.clear();
            return;
          }
        }

        const selectedBuilding = this.selection.selectedEntities.find(
          (e): e is BuildingEntity => e.category === 'building' && e.team === this.side && (e.kind === 'house' || isTrainingKind(e.kind)),
        );
        if (selectedBuilding && selectedUnits.length === 0) {
          const landing = this.landClick(destination);
          if (!landing) {
            this.refreshSelection();
            this.dragStart = null;
            this.lastPointer = null;
            this.dragMode = null;
            this.selectionBoxGraphics.clear();
            return;
          }
          const res = this.send({
            type: 'set-rally-point',
            team: this.side,
            buildingId: selectedBuilding.id,
            point: landing.destination,
            ...(landing.requested ? { requested: landing.requested } : {}),
          });
          if (res.accepted) this.soundSystem.play('order');
          const feedback = document.querySelector('#command-feedback');
          if (feedback) {
            feedback.textContent = res.accepted
              ? `Ponto de reunião da ${LABELS[selectedBuilding.kind]} definido para (${landing.destination.join(', ')}).`
              : `Ponto de reunião indisponível: ${rejection(res.reason)}.`;
          }
          this.refreshSelection();
          this.dragStart = null;
          this.lastPointer = null;
          this.dragMode = null;
          this.selectionBoxGraphics.clear();
          return;
        }

        const terrain = this.visualFog.cellAt(destination[0], destination[1])?.terrain;
        const known = this.visualFog.stateAt(destination[0], destination[1]) !== 'unknown';
        const hasWorker = selectedUnits.some((u) => u.kind === 'worker');
        const workType = hasWorker && known && terrain === 'mine' ? 'mine' : hasWorker && known && (terrain === 'forest' || terrain === 'stone') ? 'gather' : null;
        const landing = workType ? { destination, requested: null } : this.landClick(destination);
        if (!landing) {
          this.refreshSelection();
          this.dragStart = null;
          this.lastPointer = null;
          this.dragMode = null;
          this.selectionBoxGraphics.clear();
          this.formationPreviewGraphics.clear();
          return;
        }
        const target = landing.destination;
        const results = workType
          ? this.selection.selectedIds.map((unitId) => ({ unitId, result: this.send({
            type: workType, team: this.side, unitId, target: destination,
          }) }))
          : this.send({
            type: 'group-move', team: this.side, unitIds: [...this.selection.selectedIds], destination: target,
            formation: this.selection.formation, requested: landing.requested,
          });
        this.noticeIfPlatoonBlocked(results);
        const accepted = results.filter((item) => item.result.accepted).length;
        if (accepted > 0) {
          this.soundSystem.play('order');
          this.addWorldEffect('ring', (target[0] + 0.5) * CELL_SIZE, (target[1] + 0.5) * CELL_SIZE, this.side, workType ? 0xfacc15 : 0x55ff55, FX_VISUALS.orderDurationMs, 1);
        }
        const feedback = document.querySelector('#command-feedback');
        const workLabel = workType === 'mine' ? 'mina' : workType === 'gather' ? (terrain === 'stone' ? 'coleta de pedra' : 'coleta') : 'movimento';
        if (feedback) feedback.textContent = results.length === 0
          ? `Selecione uma unidade ${this.sideWord} para mover.`
          : accepted > 0 ? `${accepted} ordem(ns) de ${workLabel} recebida(s) para (${target.join(', ')}).`
            : `Ordem indisponível: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`;
        this.refreshSelection();
      }
      this.dragStart = null;
      this.lastPointer = null;
      this.dragMode = null;
      this.selectionBoxGraphics.clear();
      this.formationPreviewGraphics.clear();
    };
    this.bindPointers(onDown, onMove, onUp);
    this.pauseWhenAway();
    this.input.on('wheel', (_pointer: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => {
      if (this.simulation.result) return;
      const camera = this.cameras.main;
      const pointer = this.input.activePointer;
      const before = camera.getWorldPoint(pointer.x, pointer.y);
      const zoom = Phaser.Math.Clamp(camera.zoom * (dy < 0 ? ZOOM_STEP : 1 / ZOOM_STEP), this.getMapCoverZoom(), MAX_ZOOM);
      camera.setZoom(zoom);
      this.updateCameraBounds();
      // Keep the cell under the cursor in place while zooming.
      camera.scrollX = before.x - camera.width / 2 - (pointer.x - camera.width / 2) / zoom;
      camera.scrollY = before.y - camera.height / 2 - (pointer.y - camera.height / 2) / zoom;
    });

    this.input.keyboard?.on('keydown-A', () => {
      if (this.simulation.result) return;
      if (this.hasSelectedOwnUnits()) {
        this.toggleAttackMoveMode();
      }
    });

    for (const { stance, key } of STANCES) {
      this.input.keyboard?.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (this.simulation.result || event.ctrlKey || event.metaKey || event.altKey) return;
        this.applyStance(stance);
      });
    }

    const onEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector<HTMLDialogElement>('#help-dialog')?.open) {
        if (isPauseOpen()) this.resumeGame();
        else this.handleEscape();
      }
    };
    window.addEventListener('keydown', onEscapeKey, { signal: this.domListeners.signal });
    this.events.on('shutdown', () => {
      window.removeEventListener('keydown', onEscapeKey);
    });

    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      if (this.simulation.result) return;
      const key = event.key;
      if (key >= '1' && key <= '9') {
        const digit = parseInt(key, 10);
        if (event.ctrlKey) {
          const recorded = this.selection.recordControlGroup(digit);
          const feedback = document.querySelector('#command-feedback');
          if (feedback) {
            feedback.textContent = recorded
              ? `Grupo de controle ${digit} gravado (${this.selection.getControlGroup(digit).length} tropas).`
              : `Grupo de controle ${digit} limpo.`;
          }
          if (recorded) this.soundSystem.play('click');
        } else {
          const selected = this.selection.selectControlGroup(digit, event.shiftKey);
          if (selected) {
            this.soundSystem.play('click');
            const feedback = document.querySelector('#command-feedback');
            if (feedback) {
              feedback.textContent = `Grupo ${digit} selecionado (${this.selection.selectedIds.length} tropas).`;
            }
            this.refreshSelection();
          }
        }
      }
    });

    document.querySelector('#game')?.setAttribute('data-ready', 'true');
    document.querySelector('#inspect')?.toggleAttribute('hidden', !this.debug);
    document.querySelector('#ai-debug')?.toggleAttribute('hidden', !this.debug);
    this.setupSandboxControls();
    this.tooltipManager = new TooltipManager();
    const commandFeedback = document.querySelector<HTMLElement>('#command-feedback');
    commandFeedback?.classList.remove('is-visible', 'is-warning');
    let feedbackTimer: number | null = null;
    const feedbackObserver = commandFeedback ? new MutationObserver(() => {
      const message = commandFeedback.textContent?.trim() ?? '';
      commandFeedback.classList.toggle('is-visible', message.length > 0);
      commandFeedback.classList.toggle('is-warning', /indisponível|inválid|bloquead|insuficient|erro/i.test(message));
      if (feedbackTimer !== null) window.clearTimeout(feedbackTimer);
      feedbackTimer = message ? window.setTimeout(() => {
        commandFeedback.classList.remove('is-visible');
        feedbackTimer = null;
      }, /indisponível|inválid|bloquead|insuficient|erro/i.test(message) ? 5200 : 3600) : null;
    }) : null;
    feedbackObserver?.observe(commandFeedback!, { childList: true, characterData: true, subtree: true });
    this.events.once('shutdown', () => {
      feedbackObserver?.disconnect();
      if (feedbackTimer !== null) window.clearTimeout(feedbackTimer);
    });
    const gameCanvas = document.querySelector<HTMLCanvasElement>('#game canvas');
    const hideWorldTooltip = () => {
      this.hoveredEntityId = null;
      if (this.hoverTooltipTimer !== null) window.clearTimeout(this.hoverTooltipTimer);
      this.hoverTooltipTimer = null;
      this.tooltipManager?.hideAt();
    };
    gameCanvas?.addEventListener('pointerleave', hideWorldTooltip, { signal: this.domListeners.signal });
    this.events.once('shutdown', () => {
      gameCanvas?.removeEventListener('pointerleave', hideWorldTooltip);
      this.tooltipManager?.destroy();
      if (this.hoverTooltipTimer !== null) window.clearTimeout(this.hoverTooltipTimer);
      this.tooltipManager = undefined;
    });
    this.setupHelpControls();
  }

  private setupHelpControls(): void {
    const button = document.querySelector<HTMLButtonElement>('#btn-help');
    const closeButton = document.querySelector<HTMLButtonElement>('#btn-close-help');
    const dialog = document.querySelector<HTMLDialogElement>('#help-dialog');
    button?.addEventListener('click', () => dialog?.showModal(), { signal: this.domListeners.signal });
    closeButton?.addEventListener('click', () => dialog?.close(), { signal: this.domListeners.signal });
    document.querySelector<HTMLButtonElement>('#btn-pause')?.addEventListener('click', () => this.pauseGame(), { signal: this.domListeners.signal });
    document.querySelector<HTMLButtonElement>('#btn-reopen-first-steps')?.addEventListener('click', () => {
      resetDismissed();
      this.firstSteps?.remove();
      this.firstSteps = mountFirstSteps(document.body);
      this.firstStepsNextAt = 0;
      dialog?.close();
    }, { signal: this.domListeners.signal });
    dialog?.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    }, { signal: this.domListeners.signal });
  }

  private setupSandboxControls(): void {
    if (this.roomCode) return;
    const isSandboxQuery = new URLSearchParams(window.location.search).has('sandbox')
      || new URLSearchParams(window.location.search).has('test')
      || window.location.port === '5174';

    const panel = document.querySelector<HTMLElement>('#sandbox-section');
    const toggleBtn = document.querySelector<HTMLButtonElement>('#btn-toggle-sandbox');
    const feedback = document.querySelector<HTMLElement>('#command-feedback');

    const setMsg = (text: string) => {
      if (feedback) feedback.textContent = text;
    };

    const togglePanel = (show?: boolean) => {
      if (!panel || !toggleBtn) return;
      const willShow = show ?? panel.hasAttribute('hidden');
      if (willShow) {
        panel.removeAttribute('hidden');
        toggleBtn.classList.add('active');
      } else {
        panel.setAttribute('hidden', '');
        toggleBtn.classList.remove('active');
      }
    };

    toggleBtn?.addEventListener('click', () => togglePanel(), { signal: this.domListeners.signal });

    if (isSandboxQuery) {
      togglePanel(true);
      this.simulation.addResources(this.side, 10000, 10000, 10000);
      this.refreshTeamStatus();
      setMsg('Ambiente de Testes / Sandbox carregado! Recursos extras liberados.');
    }

    // 1. Recursos
    document.querySelector('#sb-add-res')?.addEventListener('click', () => {
      this.simulation.addResources(this.side, 5000, 5000, 5000);
      this.refreshTeamStatus();
      setMsg('Sandbox: +5.000 moedas, madeira e pedra adicionados!');
    }, { signal: this.domListeners.signal });

    document.querySelector('#sb-inf-res')?.addEventListener('click', () => {
      this.simulation.teams[this.side].coins = 99999;
      this.simulation.teams[this.side].wood = 99999;
      this.simulation.teams[this.side].stone = 99999;
      this.refreshTeamStatus();
      setMsg('Sandbox: Recursos definidos para 99.999!');
    }, { signal: this.domListeners.signal });

    // 2. Produção e Obra Instantânea
    const fastProd = document.querySelector<HTMLInputElement>('#sb-fast-prod');
    fastProd?.addEventListener('change', () => {
      this.simulation.production.instantProduction = !!fastProd.checked;
      setMsg(`Sandbox: Treino instantâneo ${fastProd.checked ? 'ATIVADO' : 'desativado'}.`);
    }, { signal: this.domListeners.signal });

    const fastBuild = document.querySelector<HTMLInputElement>('#sb-fast-build');
    fastBuild?.addEventListener('change', () => {
      this.simulation.construction.instantBuild = !!fastBuild.checked;
      setMsg(`Sandbox: Obra instantânea ${fastBuild.checked ? 'ATIVADA' : 'desativada'}.`);
    }, { signal: this.domListeners.signal });

    // 3. Velocidade
    const speedButtons = [
      { id: '#sb-speed-1', speed: 1 },
      { id: '#sb-speed-2', speed: 2 },
      { id: '#sb-speed-4', speed: 4 },
    ];
    for (const { id, speed } of speedButtons) {
      document.querySelector(id)?.addEventListener('click', (e) => {
        this.simulation.gameSpeed = speed;
        document.querySelectorAll('.btn-speed').forEach((btn) => btn.classList.remove('active'));
        (e.currentTarget as HTMLElement)?.classList.add('active');
        setMsg(`Sandbox: Velocidade ajustada para ${speed}x.`);
      }, { signal: this.domListeners.signal });
    }

    // 4. Spawns Instantâneos (Azul)
    const unitSpawns: Array<{ id: string; kind: import('../core/entities/EntityStore').UnitKind }> = [
      { id: '#sb-spawn-soldier', kind: 'soldier' },
      { id: '#sb-spawn-archer', kind: 'archer' },
      { id: '#sb-spawn-shield', kind: 'shieldbearer' },
      { id: '#sb-spawn-scout', kind: 'scout' },
      { id: '#sb-spawn-knight', kind: 'knight' },
      { id: '#sb-spawn-builder', kind: 'builder' },
      { id: '#sb-spawn-worker', kind: 'worker' },
      { id: '#sb-spawn-ambusher', kind: 'ambusher' },
      { id: '#sb-spawn-hypnotist', kind: 'hypnotist' },
      { id: '#sb-spawn-strategist', kind: 'strategist' },
    ];
    for (const { id, kind } of unitSpawns) {
      document.querySelector(id)?.addEventListener('click', () => {
        const u = this.simulation.instantSpawn(this.side, kind);
        if (u) {
          this.displayPositions.set(u.id, { x: u.x, y: u.y });
          this.drawEntities();
          this.refreshTeamStatus();
          setMsg(`Sandbox: ${LABELS[kind]} ${this.sideWord} gerado em (${u.x}, ${u.y})!`);
        }
      }, { signal: this.domListeners.signal });
    }

    document.querySelector('#sb-spawn-squad')?.addEventListener('click', () => {
      for (let i = 0; i < 5; i++) {
        const u = this.simulation.instantSpawn(this.side, 'soldier');
        if (u) this.displayPositions.set(u.id, { x: u.x, y: u.y });
      }
      this.drawEntities();
      this.refreshTeamStatus();
      setMsg(`Sandbox: Esquadrão de 5 soldados ${SIDE_NAMES[this.side].many} gerado na base!`);
    }, { signal: this.domListeners.signal });

    document.querySelector('#sb-spawn-mixed-army')?.addEventListener('click', () => {
      const kinds: import('../core/entities/EntityStore').UnitKind[] = [
        'shieldbearer', 'shieldbearer',
        'soldier', 'soldier', 'soldier', 'soldier',
        'archer', 'archer',
        'scout', 'scout',
      ];
      for (const kind of kinds) {
        const u = this.simulation.instantSpawn(this.side, kind);
        if (u) this.displayPositions.set(u.id, { x: u.x, y: u.y });
      }
      this.drawEntities();
      this.refreshTeamStatus();
      setMsg('Sandbox: Exército misto de 10 tropas (2 escudeiros, 4 soldados, 2 arqueiros, 2 batedores) gerado!');
    }, { signal: this.domListeners.signal });

    // 5. Inimigos & IA
    document.querySelector('#sb-spawn-enemy-squad')?.addEventListener('click', () => {
      for (let i = 0; i < 3; i++) {
        const u = this.simulation.instantSpawn(this.foe, 'soldier', 90, 98 + i);
        if (u) this.displayPositions.set(u.id, { x: u.x, y: u.y });
      }
      this.drawEntities();
      setMsg(`Sandbox: 3 soldados inimigos ${SIDE_NAMES[this.foe].many} gerados no centro do mapa!`);
    }, { signal: this.domListeners.signal });

    const aiToggleBtn = document.querySelector<HTMLButtonElement>('#sb-toggle-ai');
    aiToggleBtn?.addEventListener('click', () => {
      this.simulation.aiPaused = !this.simulation.aiPaused;
      if (aiToggleBtn) {
        aiToggleBtn.textContent = this.simulation.aiPaused ? 'Retomar IA' : 'Pausar IA';
      }
      setMsg(`Sandbox: ${SIDE_NAMES[this.foe].ai} ${this.simulation.aiPaused ? 'PAUSADA' : 'RETOMADA'}.`);
    }, { signal: this.domListeners.signal });

    // 6. Revelar Mapa
    const revealCheck = document.querySelector<HTMLInputElement>('#sb-reveal-map');
    revealCheck?.addEventListener('change', () => {
      this.visualFog.revealAll = !!revealCheck.checked;
      this.repaintTerrain();
      this.detailsDirty = true;
      this.lastDetailBounds = '';
      this.drawFog();
      this.drawEntities();
      this.minimap.render(this.cameras.main.worldView, CELL_SIZE, this.displayPositions, true);
      setMsg(`Sandbox: Visão de mapa inteiro ${revealCheck.checked ? 'ATIVADA' : 'desativada'}.`);
    }, { signal: this.domListeners.signal });
  }

  private hasSelectedOwnUnits(): boolean {
    return this.selection.selectedEntities.some((e) => e.category === 'unit' && e.team === this.side);
  }

  /** Same command the AI could send: the stance lives in the simulation. */
  private applyStance(stance: Stance): void {
    const units = this.selection.selectedEntities.filter(
      (e): e is UnitEntity => e.category === 'unit' && e.team === this.side);
    if (units.length === 0) return;
    const accepted = units.filter((unit) => this.send(
      { type: 'set-stance', team: this.side, unitId: unit.id, stance }).accepted).length;
    if (accepted > 0) {
      this.soundSystem.play('click');
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = `Postura ${STANCES.find((item) => item.stance === stance)?.name}: ${accepted} unidade(s).`;
    }
    this.refreshSelection();
  }

  private bindStanceButtons(): void {
    for (const { stance, key, name, description } of STANCES) {
      const button = document.querySelector<HTMLButtonElement>(`#btn-stance-${stance}`);
      if (!button) continue;
      button.dataset.tooltipTitle = `${name} (${key})`;
      button.dataset.tooltipDescription = description;
      button.addEventListener('click', () => this.applyStance(stance), { signal: this.domListeners.signal });
    }
  }

  /** A click on water or mountain goes to the closest ground; with none in range the player is told the order was not accepted. */
  private landClick(clicked: Point): PlayerDestination | null {
    const landing = resolvePlayerDestination(this.simulation, clicked);
    if (!landing) {
      const feedback = document.querySelector('#command-feedback');
      if (feedback) feedback.textContent = 'Sem terra por perto: ordem não aceita.';
    }
    return landing;
  }

  private selectedOwnCivilians(): UnitEntity[] {
    return this.selection.selectedEntities.filter(
      (e): e is UnitEntity => e.category === 'unit' && e.team === this.side && (e.kind === 'worker' || e.kind === 'builder'));
  }

  private toggleSafePointMode(): void {
    this.placementMode = null;
    this.rallyPlacementMode = false;
    this.rallyBuildingId = null;
    this.attackMoveMode = false;
    this.safePointPlacementMode = !this.safePointPlacementMode;
    this.placementGhostGraphics.clear();
    const fb = document.querySelector('#command-feedback');
    if (fb) {
      fb.textContent = this.safePointPlacementMode
        ? 'Clique no mapa para definir o safe point da seleção. Botão direito cancela.'
        : 'Definição de safe point cancelada.';
    }
    this.refreshSelection();
  }

  private retreatSelectionToSafePoint(): void {
    const civilians = this.selectedOwnCivilians();
    const fb = document.querySelector('#command-feedback');
    let moved = 0;
    let withoutPoint = 0;
    for (const unit of civilians) {
      const res = this.send({ type: 'retreat-to-safe-point', team: this.side, unitId: unit.id });
      if (res.accepted) moved++;
      else if (res.reason === 'no-safe-point') withoutPoint++;
    }
    if (moved > 0) this.soundSystem.play('order');
    if (fb) {
      fb.textContent = moved > 0
        ? `${moved} unidade(s) recuando para o safe point.`
        : withoutPoint > 0 ? 'Defina um safe point antes de recuar.' : 'Nada a recuar: já estão no safe point.';
    }
    this.refreshSelection();
  }

  private toggleAttackMoveMode(): void {
    this.safePointPlacementMode = false;
    this.placementMode = null;
    this.rallyPlacementMode = false;
    this.rallyBuildingId = null;
    this.attackMoveMode = !this.attackMoveMode;
    this.placementGhostGraphics.clear();
    const fb = document.querySelector('#command-feedback');
    if (fb) {
      fb.textContent = this.attackMoveMode
        ? 'Modo Attack Move ativado: clique com botão esquerdo no mapa para definir o destino. Botão direito cancela.'
        : 'Modo Attack Move cancelado.';
    }
    this.refreshSelection();
  }

  private toggleRallyPlacementMode(buildingId: string): void {
    this.safePointPlacementMode = false;
    if (this.rallyPlacementMode && this.rallyBuildingId === buildingId) {
      this.rallyPlacementMode = false;
      this.rallyBuildingId = null;
      this.placementGhostGraphics.clear();
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = 'Definição de ponto de reunião cancelada.';
    } else {
      this.rallyPlacementMode = true;
      this.rallyBuildingId = buildingId;
      this.attackMoveMode = false;
      this.placementMode = null;
      const building = this.simulation.entities.get(buildingId);
      const bLabel = building && building.category === 'building' ? LABELS[building.kind] : 'Construção';
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = `Clique no mapa para definir o Ponto de Reunião da ${bLabel}. Botão direito cancela.`;
    }
    this.refreshSelection();
  }

  private drawDashedLine(
    graphics: Phaser.GameObjects.Graphics,
    x1: number, y1: number, x2: number, y2: number,
    dashLength = 6, gapLength = 4,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const distance = Math.hypot(dx, dy);
    if (distance === 0) return;
    const dirX = dx / distance;
    const dirY = dy / distance;
    let current = 0;
    while (current < distance) {
      const startX = x1 + dirX * current;
      const startY = y1 + dirY * current;
      const endDist = Math.min(current + dashLength, distance);
      const endX = x1 + dirX * endDist;
      const endY = y1 + dirY * endDist;
      graphics.lineBetween(startX, startY, endX, endY);
      current += dashLength + gapLength;
    }
  }

  private readonly promptedVillages = new Set<string>();

  /** A village just won asks its choice once: it is selected and its two options appear. */
  private promptVillageChoice(): void {
    for (const village of this.simulation.villages.all()) {
      const pending = this.simulation.villages.stateOf(village.id)?.pending === this.side;
      if (!pending) { this.promptedVillages.delete(village.id); continue; }
      if (this.promptedVillages.has(village.id)) continue;
      this.promptedVillages.add(village.id);
      this.selection.clear();
      this.selection.selectAt(village.x, village.y);
      this.refreshSelection();
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = 'Vila conquistada! Escolha: Aliar (tropas) ou Colonizar (recursos). A escolha é definitiva.';
    }
  }

  update(_time: number, delta: number): void {
    let barricadeCompleted = false;
    if (this.simulation.diagnostics.enabled) {
      const now = performance.now();
      if (this.lastPerformanceFrame) this.simulation.diagnostics.record('frameInterval', now - this.lastPerformanceFrame);
      this.lastPerformanceFrame = now;
    }
    const ticks = this.room ? this.room.takeTicks() : this.simulation.advance(delta, 5);
    if (ticks > 0) {
      const timer = document.querySelector('#match-timer');
      if (timer) timer.textContent = formatMatchTime(this.simulation.clock.ticks);
    }
    if (this.simulation.result && !this.resultShown) this.showResult();
    // While a reloaded match is played again, its old choices are not asked anew.
    if (this.room?.status(performance.now()) !== 'resuming') this.promptVillageChoice();
    const movementEvents = this.simulation.movement.drainEvents();
    const movementFailures = this.simulation.movement.drainFailures().filter((event) => this.simulation.entities.get(event.unitId)?.team === this.side);
    if (movementFailures.length > 0) {
      const feedback = document.querySelector('#command-feedback');
      const failure = movementFailures[0];
      const failed = this.simulation.entities.get(failure.unitId);
      const name = failed ? LABELS[failed.kind] : 'unidade';
      if (feedback) feedback.textContent = `Marcha interrompida: ${name} · ${rejection(failure.reason)}.`;
    }
    for (const event of movementEvents) {
      const unit = this.simulation.entities.get(event.unitId);
      if (unit?.category !== 'unit') continue;
      // A step that arrives before the last one is drawn starts from where the unit appears.
      const shown = this.motionTracks.has(event.unitId) ? this.displayPositions.get(event.unitId) : undefined;
      this.motionTracks.set(event.unitId, {
        path: shown ? [[shown.x, shown.y], ...event.path.slice(1)] : event.path, elapsedMs: 0,
        durationMs: event.durationTicks / TICKS_PER_SECOND * 1000,
      });
      const start = event.path[0];
      const second = Math.floor(this.simulation.clock.ticks / TICKS_PER_SECOND);
      if (second !== this.movementDustSecond) {
        this.movementDustSecond = second;
        this.movementDustCount = 0;
      }
      const lastDustAt = this.lastMovementDustAt.get(unit.id) ?? Number.NEGATIVE_INFINITY;
      if (start && this.movementDustCount < 12 && this.time.now - lastDustAt >= 700) {
        this.addWorldEffect('dust', (start[0] + 0.5) * CELL_SIZE,
          (start[1] + 0.5) * CELL_SIZE, unit.team, 0xa6bdc4, 300, 0);
        this.lastMovementDustAt.set(unit.id, this.time.now);
        this.movementDustCount += 1;
      }
    }
    this.updateMotion(delta);

    const combatEvents = this.simulation.combat.drainEvents();
    for (const event of combatEvents) {
      const target = this.simulation.entities.get(event.targetId);
      if (event.targetId === `${this.side}-base`) {
        this.soundSystem.play('baseUnderAttack');
      } else if (target?.category === 'building') {
        this.soundSystem.play('buildingAttack');
      } else if (event.attackerKind === 'archer') {
        this.soundSystem.play('rangedAttack');
      } else {
        this.soundSystem.play('meleeAttack');
      }

      const attackerX = (event.attackerX + 0.5) * CELL_SIZE;
      const attackerY = (event.attackerY + 0.5) * CELL_SIZE;
      const targetX = (event.targetX + 0.5) * CELL_SIZE;
      const targetY = (event.targetY + 0.5) * CELL_SIZE;
      if (!this.isWorldPointVisible(this.asTeam(event.attackerTeam), attackerX, attackerY)
        || !this.isWorldPointVisible(this.asTeam(event.targetTeam), targetX, targetY)) continue;

      if (event.targetTeam === this.side) this.minimap.ping(event.targetX, event.targetY, event.targetCategory, performance.now());
      this.attackVisualUntil.set(event.attackerId, this.time.now + 420);
      this.attackVisualStartedAt.set(event.attackerId, this.time.now);
      if (event.attackerKind !== 'archer' && event.targetCategory === 'unit') {
        this.addDamageNumber(targetX, targetY, this.asTeam(event.targetTeam), event.damage);
      }
      // Melee flashes on contact; arrows flash only when their projectile reaches its target.
      if (!event.targetDied && event.attackerKind !== 'archer') {
        this.damageFlashUntil.set(event.targetId, this.time.now + 115);
      }
      if (event.reflectedDamage > 0 && !event.attackerDied) {
        this.damageFlashUntil.set(event.attackerId, this.time.now + 115);
      }
      const arrowKey = event.attackerTeam === 'blue' ? 'tiny-arrowYellow' : 'tiny-arrowRed';
      const isArrow = event.attackerKind === 'archer';
      const projectile = isArrow
        ? this.acquireProjectile(this.textures.exists(arrowKey) ? arrowKey : this.fallbackArrowKey()) : undefined;
      let projectileQueued = false;
      if (isArrow && projectile && this.attackEffects.length < FX_LIMITS.activeAttackTrails) {
        const fromX = attackerX + Math.sign(event.targetX - event.attackerX) * 2;
        const fromY = attackerY - CELL_SIZE * 0.18;
        const distance = Math.hypot(targetX - fromX, targetY - fromY);
        this.attackEffects.push({
          fromX, fromY, toX: targetX, toY: targetY,
          elapsedMs: 0,
          totalMs: Phaser.Math.Clamp(distance / FX_VISUALS.arrowTravelPixelsPerMs,
            FX_VISUALS.arrowMinDurationMs, FX_VISUALS.arrowMaxDurationMs),
          projectile,
          impactKind: event.targetDied ? 'dust' : event.targetCategory === 'building' ? 'debris' : 'hit',
          targetId: event.targetDied ? undefined : event.targetId,
          targetTeam: this.asTeam(event.targetTeam),
          targetCategory: event.targetCategory,
          targetKind: event.targetKind,
          damage: event.damage,
        });
        projectileQueued = true;
      } else if (projectile) {
        projectile.setVisible(false);
        this.projectilePool.push(projectile);
      }

      if (!projectileQueued) {
        // When the projectile pool is exhausted, fall back to an immediate hit cue.
        if (isArrow && !event.targetDied) this.damageFlashUntil.set(event.targetId, this.time.now + 115);
        if (event.targetDied) {
          const deathScale = event.targetKind === 'barricade' ? 0.75 : event.targetCategory === 'building' ? 1.45 : 1.15;
          this.addWorldEffect('dust', targetX, targetY, this.asTeam(event.targetTeam), 0xd9c69a,
            FX_VISUALS.deathDurationMs, 3, deathScale);
          if (event.targetCategory === 'unit') this.addFallenShards(targetX, targetY, this.asTeam(event.targetTeam));
          if (event.targetCategory === 'building') this.addStructureDestructionEffect(
            targetX, targetY, this.asTeam(event.targetTeam), event.targetKind);
        } else if (event.targetCategory === 'unit') {
          this.addWorldEffect('hit', targetX, targetY, this.asTeam(event.targetTeam), 0xfff1cc,
            FX_VISUALS.hitDurationMs, 4, 0.8);
        } else {
          this.addWorldEffect('debris', targetX, targetY, this.asTeam(event.targetTeam), 0xb9a98a,
            FX_VISUALS.structureImpactDurationMs, 2, 1);
        }
      }
      if (event.reflectedDamage > 0) {
        if (event.attackerDied) {
          this.addWorldEffect('dust', attackerX, attackerY, this.asTeam(event.attackerTeam),
            0xd9c69a, FX_VISUALS.deathDurationMs, 3, 1.1);
          this.addFallenShards(attackerX, attackerY, this.asTeam(event.attackerTeam));
        } else this.addWorldEffect('hit', attackerX, attackerY, this.asTeam(event.attackerTeam), 0xeccf74,
          FX_VISUALS.hitDurationMs, 4, 0.8);
      }
    }
    for (const unitId of this.displayPositions.keys()) {
      if (!this.simulation.entities.get(unitId)) {
        this.displayPositions.delete(unitId);
        this.soundSystem.play('unitDeath');
      }
    }
    for (const unitId of this.motionTracks.keys()) {
      if (!this.simulation.entities.get(unitId)) this.motionTracks.delete(unitId);
    }
    for (const entity of this.simulation.entities.all()) {
      if (entity.category === 'unit' && !this.displayPositions.has(entity.id)) {
        this.displayPositions.set(entity.id, { x: entity.x, y: entity.y });
        this.addWorldEffect('ring', (entity.x + 0.5) * CELL_SIZE,
          (entity.y + 0.5) * CELL_SIZE, entity.team, UNIT_COLORS[entity.kind], 450);
        if (entity.team === this.side) {
          this.soundSystem.play('unitProduced');
        }
      }
      if (entity.category === 'building') {
        if (entity.underConstruction) {
          this.underConstructionBuildingIds.add(entity.id);
        } else if (this.underConstructionBuildingIds.has(entity.id)) {
          this.underConstructionBuildingIds.delete(entity.id);
          if (entity.kind === 'barricade') barricadeCompleted = true;
          this.addWorldEffect('dust', (entity.x + entity.width / 2) * CELL_SIZE,
            (entity.y + entity.height / 2) * CELL_SIZE, this.asTeam(entity.team), 0xcdbb91,
            FX_VISUALS.completionDurationMs, 3, entity.kind === 'barricade' ? 0.75 : 1.1);
          if (entity.team === this.side) {
            this.soundSystem.play('buildingComplete');
          }
        }
      }
    }

    const dirtyMapCells = this.map.drainDirtyCells();
    const visionChanged = this.visualFog.update(this.displayPositions, dirtyMapCells.length > 0);
    if (visionChanged || barricadeCompleted) this.barricadeTopology.invalidate();
    const dirtyCells = this.visualFog.drainDirtyTerrain();
    if (dirtyCells.length > 0) {
      this.detailsDirty = true;
      for (const [x, y] of dirtyCells) {
        const terrain = this.visualFog.cellAt(x, y)?.terrain;
        if (terrain) this.renderTerrainCell(x, y, terrain);
      }
      this.flushTerrain();
    }
    if (visionChanged) this.drawFog();
    this.updateAttackEffects(delta);
    this.addAmbientEffects();

    const ownStock = this.simulation.teams[this.side];
    if (ownStock.wood > this.lastOwnWood || ownStock.coins > this.lastOwnCoins || ownStock.stone > this.lastOwnStone) {
      this.soundSystem.play('resourceDeposited');
      const base = this.simulation.entities.get(`${this.side}-base`);
      if (base?.category === 'building') {
        const fxColor = ownStock.stone > this.lastOwnStone ? 0xb5bcc4 : ownStock.coins > this.lastOwnCoins ? 0xefce87 : 0xa4d96c;
        this.addWorldEffect('ring',
          (base.x + base.width / 2) * CELL_SIZE, (base.y + base.height / 2) * CELL_SIZE,
          this.side, fxColor, 550);
      }
    }
    this.lastOwnWood = ownStock.wood;
    this.lastOwnCoins = ownStock.coins;
    this.lastOwnStone = ownStock.stone;

    const visibleEnemies = this.visualFog.visibleEntities().filter((e) => e.team === this.foe);
    let newEnemySpotted = false;
    for (const enemy of visibleEnemies) {
      if (!this.lastVisibleEnemies.has(enemy.id)) {
        this.lastVisibleEnemies.add(enemy.id);
        newEnemySpotted = true;
      }
    }
    for (const id of Array.from(this.lastVisibleEnemies)) {
      if (!visibleEnemies.some((e) => e.id === id)) {
        this.lastVisibleEnemies.delete(id);
      }
    }
    if (newEnemySpotted) {
      this.soundSystem.play('enemySpotted');
    }
    this.updateWorldEffects(delta);
    if (this.fxDebug) {
      const root = document.querySelector('#game');
      root?.setAttribute('data-active-world-fx', String(this.worldEffects.length));
      root?.setAttribute('data-active-projectiles', String(this.attackEffects.filter((effect) => effect.projectile).length));
    }
    const motionActive = this.motionTracks.size > 0;
    const view = this.cameras.main.worldView;
    const cameraChanged = view.x !== this.lastEntityView.x || view.y !== this.lastEntityView.y || view.width !== this.lastEntityView.width || view.height !== this.lastEntityView.height;
    this.tuneFrameRate(motionActive || movementEvents.length > 0 || combatEvents.length > 0 || cameraChanged
      || this.worldEffects.length > 0 || this.attackEffects.length > 0 || this.panVelocity.x !== 0 || this.panVelocity.y !== 0);
    if (ticks > 0 || motionActive || movementEvents.length > 0 || dirtyCells.length > 0 || combatEvents.length > 0 || cameraChanged) {
      this.drawEntities();
      this.drawSelectionVisuals();
    }
    // HUD text does not need 30 updates a second; direct calls after commands stay immediate.
    if ((ticks > 0 || combatEvents.length > 0) && this.time.now >= this.nextHudRefreshAt) {
      this.nextHudRefreshAt = this.time.now + HUD_REFRESH_INTERVAL_MS;
      this.refreshSelectionDOM();
      this.refreshTeamStatus();
    }
    this.refreshFirstSteps();
    this.minimap.render(this.cameras.main.worldView, CELL_SIZE, this.displayPositions, visionChanged);
    if (this.simulation.result) return;
    const camera = this.cameras.main;
    this.updateCameraBounds();
    // Com tropas selecionadas, A pertence ao Attack Move e não move a câmera.
    const aPans = this.keys.A?.isDown && !this.hasSelectedOwnUnits();
    const left = aPans || this.keys.LEFT?.isDown;
    const right = this.keys.D?.isDown || this.keys.RIGHT?.isDown;
    const up = this.keys.W?.isDown || this.keys.UP?.isDown;
    const down = this.keys.S?.isDown || this.keys.DOWN?.isDown;
    const targetX = ((right ? 1 : 0) - (left ? 1 : 0)) * PAN_SPEED;
    const targetY = ((down ? 1 : 0) - (up ? 1 : 0)) * PAN_SPEED;
    const blend = Math.min(1, delta / PAN_SMOOTHING_MS);
    this.panVelocity.x += (targetX - this.panVelocity.x) * blend;
    this.panVelocity.y += (targetY - this.panVelocity.y) * blend;
    if (Math.abs(this.panVelocity.x) < 1) this.panVelocity.x = 0;
    if (Math.abs(this.panVelocity.y) < 1) this.panVelocity.y = 0;
    camera.scrollX += this.panVelocity.x * delta / 1000 / camera.zoom;
    camera.scrollY += this.panVelocity.y * delta / 1000 / camera.zoom;

    const root = document.querySelector('#game');
    if (ticks > 0) {
      root?.setAttribute('data-ticks', String(this.simulation.clock.ticks));
      if (this.debug) {
        const opponent = this.foe === 'red' ? this.simulation.redAI : this.simulation.blueAI;
        if (opponent) {
          const dbg = opponent.getDebugState();
          root?.setAttribute('data-ai-red-decision', dbg.decision);
          root?.setAttribute('data-ai-red-priority', String(dbg.priority));
          root?.setAttribute('data-ai-red-goal', dbg.goal);
          root?.setAttribute('data-ai-red-action', dbg.chosenAction);
          root?.setAttribute('data-ai-red-desired', `${dbg.desiredResources.coins},${dbg.desiredResources.wood},${dbg.desiredResources.stone}`);

          const aiDebugEl = document.querySelector('#ai-debug');
          if (aiDebugEl) {
            aiDebugEl.textContent = `${SIDE_NAMES[this.foe].ai}: ${dbg.decision} (P:${dbg.priority}) · ${dbg.goal} · Desejado: C:${dbg.desiredResources.coins} M:${dbg.desiredResources.wood} P:${dbg.desiredResources.stone} · Ação: ${dbg.chosenAction}`;
          }
        }
      }
    }

    const curZoom = camera.zoom.toFixed(2);
    const curCamX = camera.scrollX.toFixed(1);
    const curCamY = camera.scrollY.toFixed(1);
    if (curCamX !== this.lastCamX || curCamY !== this.lastCamY || curZoom !== this.lastZoom) {
      this.lastCamX = curCamX;
      this.lastCamY = curCamY;
      this.lastZoom = curZoom;
      root?.setAttribute('data-zoom', curZoom);
      root?.setAttribute('data-camera-x', curCamX);
      root?.setAttribute('data-camera-y', curCamY);
      const zoomLabel = document.querySelector('#zoom-value');
      if (zoomLabel) zoomLabel.textContent = `${Math.round(camera.zoom * 100)}%`;
    }
  }

  /** Renders at full rate only while something moves or the player interacts. */
  private tuneFrameRate(sceneActive: boolean): void {
    const now = performance.now();
    if (sceneActive) this.frameGovernor.poke(now);
    applyFrameCap(this.game.loop as unknown as Parameters<typeof applyFrameCap>[0], this.frameGovernor.targetFps(now));
  }

  private installInteractionWake(): void {
    const wake = () => this.frameGovernor.poke(performance.now());
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'touchstart', 'touchmove']) {
      window.addEventListener(type, wake, { passive: true, signal: this.domListeners.signal });
    }
  }

  private installDiagnostics(): void {
    const api = {
      setEnabled: (enabled: boolean) => {
        this.simulation.setDiagnostics(enabled);
        this.lastPerformanceFrame = 0;
        if (!enabled) return;
        const monitor = this.simulation.diagnostics;
        const scene = this as unknown as Record<string, unknown>;
        monitor.watch(this.sys as unknown as Record<string, unknown>, 'sceneUpdate', 'sceneUpdate');
        for (const name of ['drawEntities', 'drawFog', 'drawSelectionVisuals', 'refreshSelectionDOM', 'refreshTeamStatus']) {
          monitor.watch(scene, name, name);
        }
        monitor.watch(this.visualFog, 'update', 'visualFog');
        monitor.watch(this.minimap, 'render', 'minimap');
        let renderStart = 0;
        const before = () => { renderStart = performance.now(); };
        const after = () => { monitor.record('rendererCPU', performance.now() - renderStart); };
        this.game.events.on('prerender', before);
        this.game.events.on('postrender', after);
        monitor.onDisable(() => {
          this.game.events.off('prerender', before);
          this.game.events.off('postrender', after);
        });
      },
      reset: () => this.simulation.diagnostics.reset(),
      snapshot: () => ({ ...this.simulation.diagnostics.snapshot(),
        entities: this.simulation.entities.all().length,
        units: this.simulation.entities.all().filter(e => e.category === 'unit').length,
        formations: this.simulation.formations.getAllGroups().length,
        droppedSimulationMs: this.simulation.clock.droppedMs }),
    };
    const host = window as unknown as { rtsPerformance?: typeof api };
    host.rtsPerformance = api;
    api.setEnabled(true);
    this.events.once('shutdown', () => {
      api.setEnabled(false);
      if (host.rtsPerformance === api) delete host.rtsPerformance;
    });
  }

  private showResult(): void {
    const result = this.simulation.result;
    if (!result) return;
    this.resultShown = true;
    this.placementMode = null;
    this.placementGhostGraphics.clear();
    const victory = result.winner === this.side;
    if (victory) {
      this.soundSystem.play('victory');
    } else {
      this.soundSystem.play('defeat');
    }
    const title = document.querySelector('#result-title');
    const summary = document.querySelector('#result-summary');
    const stats = document.querySelector('#result-stats tbody');
    const panel = document.querySelector('#game-result');
    if (title) title.textContent = victory ? 'Vitória!' : 'Derrota';
    if (summary) {
      summary.textContent = result.reason === 'surrender' ? (victory ? 'O adversário desistiu.' : 'Você desistiu.')
        : result.reason === 'abandon' ? 'O adversário abandonou a partida.'
          : victory ? 'Você destruiu a base inimiga.' : 'Sua base foi destruída.';
    }
    const visualReport = document.querySelector<HTMLElement>('#result-visual');
    if (visualReport) {
      const seconds = Math.floor(result.elapsedTicks / TICKS_PER_SECOND);
      renderResult(visualReport, {
        winner: result.winner,
        player: this.side,
        stats: result.stats,
        races: {
          blue: raceOf(this.simulation.races, 'blue'),
          red: raceOf(this.simulation.races, 'red'),
        },
        duration: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      });
    }
    if (stats) {
      stats.replaceChildren();
      const entries = [
        ['Tropas produzidas', result.stats.blue.troopsProduced, result.stats.red.troopsProduced],
        ['Tropas abatidas', result.stats.blue.troopsKilled, result.stats.red.troopsKilled],
        ['Operários produzidos', result.stats.blue.workersProduced, result.stats.red.workersProduced],
        ['Operários abatidos', result.stats.blue.workersKilled, result.stats.red.workersKilled],
        ['Ouro coletado', Math.floor(result.stats.blue.coinsCollected), Math.floor(result.stats.red.coinsCollected)],
        ['Ouro gasto', Math.floor(result.stats.blue.coinsSpent), Math.floor(result.stats.red.coinsSpent)],
        ['Madeira coletada', Math.floor(result.stats.blue.woodCollected), Math.floor(result.stats.red.woodCollected)],
        ['Madeira gasta', Math.floor(result.stats.blue.woodSpent), Math.floor(result.stats.red.woodSpent)],
        ['Pedra coletada', Math.floor(result.stats.blue.stoneCollected), Math.floor(result.stats.red.stoneCollected)],
        ['Pedra gasta', Math.floor(result.stats.blue.stoneSpent), Math.floor(result.stats.red.stoneSpent)],
        ['Unidades restantes', result.blueUnits, result.redUnits],
        ['Ouro restante', Math.floor(result.blueCoins), Math.floor(result.redCoins)],
        ['Madeira restante', Math.floor(result.blueWood), Math.floor(result.redWood)],
        ['Pedra restante', Math.floor(result.blueStone), Math.floor(result.redStone)],
      ];
      for (const [label, blue, red] of entries) {
        const row = document.createElement('tr');
        const heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = String(label);
        // The columns read "you" and "enemy".
        const cells = (this.side === 'blue' ? [blue, red] : [red, blue]).map((value) => {
          const cell = document.createElement('td');
          cell.textContent = String(value);
          return cell;
        });
        row.append(heading, ...cells);
        stats.append(row);
      }
    }
    panel?.removeAttribute('hidden');
    document.querySelector('#restart-game')?.addEventListener('click', () => window.location.reload(), { once: true , signal: this.domListeners.signal });
    (document.querySelector('#restart-game') as HTMLButtonElement | null)?.focus();
  }

  private drawMap(): void {
    const width = this.map.width * CELL_SIZE, height = this.map.height * CELL_SIZE;
    if (this.textures.exists('tiny-terrain')) {
      this.terrainTiles = this.add.tileSprite(0, 0, width, height, 'tiny-terrain', 'grass').setOrigin(0);
      this.terrainTiles.setTileScale(CELL_SIZE / 64);
      if (this.terrainTexture) {
        this.terrainTexture.draw(this.terrainTiles);
        this.terrainTiles.setVisible(false);
      }
    }
    const renderer = this.game.renderer;
    const supported = !(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)
      || renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE) >= Math.max(width, height);
    if (supported) this.terrainTexture = this.add.renderTexture(0, 0, width, height).setOrigin(0);
    this.mapGraphics = this.add.graphics();
    if (this.terrainTexture) this.mapGraphics.setVisible(false);
    // Playable public demo should still show a natural landscape when the
    // separately licensed art is not installed in this browser.
    if (!this.terrainTiles) this.mapGraphics.fillStyle(COLORS.plain).fillRect(0, 0, width, height);
    const dirty = this.visualFog.drainDirtyTerrain();
    for (const [x, y] of dirty) {
      const terrain = this.visualFog.cellAt(x, y)?.terrain;
      if (terrain) this.renderTerrainCell(x, y, terrain);
    }

    this.flushTerrain();
  }

  /** Rebuilds the painted terrain after the sandbox toggles full-map vision. */
  private repaintTerrain(): void {
    this.contour?.clear();
    if (this.terrainTexture && this.terrainTiles) {
      this.terrainTiles.setVisible(true);
      this.terrainTexture.clear().draw(this.terrainTiles);
      this.terrainTiles.setVisible(false);
    }
    for (let y = 0; y < this.map.height; y += 1) {
      for (let x = 0; x < this.map.width; x += 1) {
        const terrain = this.visualFog.rawTerrain(x, y);
        if (terrain) this.renderTerrainCell(x, y, terrain);
      }
    }
    this.flushTerrain();
  }

  private flushTerrain(): void {
    this.contour?.flush((x, y) => this.visualFog.rawTerrain(x, y));
    if (!this.terrainTexture) return;
    this.terrainTexture.draw([this.mapGraphics]);
    this.mapGraphics.clear();
  }

  private renderTerrainCell(x: number, y: number, terrain: Terrain): void {
    const px = x * CELL_SIZE;
    const py = y * CELL_SIZE;
    // Tiny Swords already has the full vegetation and rock visual layer.
    this.contour?.markDirty(x, y);
    if (this.terrainTiles && (terrain !== 'water' || this.contour)) {
      if ((terrain === 'plain' || terrain === 'water') && this.terrainTexture) paintMeadowCell(this.mapGraphics, x, y, CELL_SIZE);
      return;
    }
    const hash = ((x * 73856093) ^ (y * 19349663)) >>> 0;
    const green = [0x659653, 0x629152, 0x699a55][hash % 3];
    this.mapGraphics.fillStyle(terrain === 'plain' ? green : COLORS[terrain])
      .fillRect(px, py, CELL_SIZE, CELL_SIZE);
    if (this.terrainTiles) return;
    if (terrain === 'forest' && hash % 5 === 0) {
      this.mapGraphics.fillStyle(0x24553a, 0.9).fillCircle(px + 7, py + 7, 4);
      this.mapGraphics.fillStyle(0x408551, 0.95).fillCircle(px + 5, py + 4, 3);
    } else if (terrain === 'mountain' && hash % 6 === 0) {
      this.mapGraphics.fillStyle(0xa0a490, 0.85)
        .fillTriangle(px + 1, py + 10, px + 6, py + 2, px + 11, py + 10);
    } else if (terrain === 'water' && hash % 6 === 0) {
      this.mapGraphics.fillStyle(0x8ac6c4, 0.75).fillRect(px + 2, py + 5, 7, 1);
    } else if (terrain === 'stone' && hash % 4 === 0) {
      this.mapGraphics.fillStyle(0xb8baa6, 0.8)
        .fillTriangle(px + 2, py + 10, px + 6, py + 3, px + 10, py + 10);
    } else if (terrain === 'mine') {
      this.mapGraphics.fillStyle(0xe5c06a, 0.9).fillCircle(px + 6, py + 6, 3);
    } else if (terrain === 'plain' && hash % 11 === 0) {
      this.mapGraphics.fillStyle(0x85b56a, 0.6).fillRect(px + 3, py + 5, 1, 3);
    }
  }

  /** The player's healing circles; each pulse runs once from the centre to the edge. */
  private drawSanctuaries(graphics: Phaser.GameObjects.Graphics): void {
    const circles = this.simulation.sanctuaries.circles(this.side);
    if (circles.length === 0) return;
    const pulse = this.simulation.sanctuaries.lastPulse.get(this.side);
    const age = pulse === undefined ? 1 : (this.simulation.clock.ticks - pulse) / TICKS_PER_SECOND;
    const seconds = this.simulation.clock.ticks / TICKS_PER_SECOND;
    for (const circle of circles) {
      drawSanctuary(graphics, (circle.x + 0.5) * CELL_SIZE, (circle.y + 0.5) * CELL_SIZE,
        circle.radius * CELL_SIZE, seconds, age);
    }
  }

  private abilityStatus(unit: UnitEntity): string {
    if (unit.kind === 'ambusher') return unit.hidden ? ' · Escondido' : ' · À vista';
    if (unit.kind !== 'hypnotist') return '';
    const tick = this.simulation.clock.ticks;
    if (this.simulation.abilities.channelOf(unit.id, tick)) return ' · Hipnotizando';
    if (this.simulation.abilities.pursuitOf(unit.id)) return ' · Indo até o alvo';
    const recharge = this.simulation.abilities.rechargeSeconds(unit.id, tick);
    return recharge > 0 ? ` · Recarregando (${Math.ceil(recharge)}s)`
      : ' · Hipnose pronta: clique num inimigo com o botão direito';
  }

  /** The nearest selected hypnotist that can takes the target; returns what to tell the player. */
  private orderHypnosis(target: UnitEntity): string | null {
    const hypnotists = this.selection.selectedEntities
      .filter((e): e is UnitEntity => e.category === 'unit' && e.team === this.side && e.kind === 'hypnotist')
      .sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
    if (this.room && hypnotists.length > 0) {
      // The outcome is only known when the order runs: offer it to every hypnotist, nearest first.
      this.send({
        type: 'first-accepted', team: this.side,
        orders: hypnotists.map((unit) => ({ type: 'hypnotize', team: this.side, unitId: unit.id, targetId: target.id })),
      });
      this.soundSystem.play('order');
      return `Ordem de hipnose enviada contra ${LABELS[target.kind]}.`;
    }
    let failure: string | null = null;
    for (const hypnotist of hypnotists) {
      const result = this.send({ type: 'hypnotize', team: this.side, unitId: hypnotist.id, targetId: target.id });
      if (result.accepted) {
        this.soundSystem.play('order');
        return this.simulation.abilities.pursuitOf(hypnotist.id)
          ? `Hipnotizador a caminho de ${LABELS[target.kind]}: a hipnose começa a ${RACE_CONFIG.units.hypnotist.range} casas.`
          : `Hipnotizando ${LABELS[target.kind]}: mantenha o alvo a até ${RACE_CONFIG.units.hypnotist.range} casas.`;
      }
      failure ??= `Hipnose indisponível: ${rejection(result.reason)}.`;
    }
    return failure;
  }

  /** Badges that tell the unique units apart, the strategist's aura and a hypnosis under way. */
  private drawUniqueUnit(graphics: Phaser.GameObjects.Graphics, unit: UnitEntity, position: { x: number; y: number }): void {
    const x = (position.x + 0.5) * CELL_SIZE;
    const top = (position.y + 1) * CELL_SIZE - UNIT_VISUALS[unit.kind].visibleHeight - 6;
    // The code badges only stand in when the pack's art is missing.
    const painted = this.textures.exists(variantKey(unit.team, unit.kind, 'idle'));
    if (unit.kind === 'ambusher') {
      if (painted) return;
      graphics.fillStyle(0x15172b, 1).fillTriangle(x - 4, top, x, top - 4, x + 4, top);
      graphics.fillTriangle(x - 4, top, x, top + 4, x + 4, top);
      graphics.fillStyle(0xff5d5d, 1).fillCircle(x, top, 1.3);
    } else if (unit.kind === 'hypnotist') {
      if (!painted) {
        graphics.lineStyle(1.2, UNIT_COLORS.hypnotist, 1).strokeCircle(x, top, 4);
        graphics.fillStyle(UNIT_COLORS.hypnotist, 1).fillCircle(x, top, 1.6);
      }
      const channel = this.simulation.abilities.channelOf(unit.id, this.simulation.clock.ticks);
      const target = channel ? this.simulation.entities.get(channel.targetId) : null;
      if (channel && target && this.visualFog.isEntityVisible(target)) {
        const to = this.displayPositions.get(target.id) ?? target;
        const tx = (to.x + 0.5) * CELL_SIZE;
        const ty = (to.y + 0.5) * CELL_SIZE;
        graphics.lineStyle(1.5, UNIT_COLORS.hypnotist, 0.85)
          .lineBetween(x, (position.y + 0.5) * CELL_SIZE, tx, ty);
        graphics.lineStyle(2, 0xf0d9ff, 1).beginPath();
        graphics.arc(tx, ty, 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * channel.progress).strokePath();
      }
    } else if (unit.kind === 'strategist') {
      if (!painted) {
        graphics.lineStyle(1, 0x5a4310, 1).lineBetween(x - 3, top - 4, x - 3, top + 4);
        graphics.fillStyle(UNIT_COLORS.strategist, 1).fillTriangle(x - 3, top - 4, x + 5, top - 1.5, x - 3, top + 1);
      }
      if (unit.team === this.side) {
        graphics.lineStyle(1, UNIT_COLORS.strategist, 0.28)
          .strokeCircle(x, (position.y + 0.5) * CELL_SIZE, RACE_CONFIG.units.strategist.auraRadius * CELL_SIZE);
      }
    }
  }

  private uniqueUnitButton(): string {
    const kind = uniqueUnitOf(this.simulation.races[this.side]);
    return kind
      ? `<button id="btn-produce-unique" type="button">${actionLabel(`blue-${kind}`, '★', LABELS[kind])}</button>` : '';
  }

  private villageWorksKey(villageId: string): string {
    const job = this.simulation.upgrades.jobOf(villageId);
    return `${this.simulation.upgrades.nextKind(villageId) ?? 'done'}:${job ? (job.delivering ? 'delivery' : 'work') : 'idle'}`;
  }

  /** Where the troops an allied village makes gather after they appear. */
  /** Who raises a building: the selected builder, or, for an order from the village centre, the closest free one. */
  private builderForPlacement(kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower', at: readonly [number, number]): UnitEntity | null {
    if (this.placementMode?.auto) return pickBuilder(this.simulation, this.side, kind, at);
    return this.selection.selectedEntities.find(
      (e): e is UnitEntity => e.category === 'unit' && e.team === this.side && canBuildKind(e, kind)
        && (kind === 'barricade' ? e.kind === 'builder' : true),
    ) ?? null;
  }

  /** Tells the player, on screen, that the order needs a builder they do not have. */
  private warnNoBuilder(kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower'): void {
    const needsBuilder = kind === 'barricade' || kind === 'tower';
    const text = needsBuilder
      ? `Você precisa de um construtor livre para erguer: ${LABELS[kind]}.`
      : `Você precisa de um operário ou construtor para erguer: ${LABELS[kind]}.`;
    const feedback = document.querySelector('#command-feedback');
    if (feedback) feedback.textContent = text;
    this.showNotice(text);
  }

  /** Tells the player, on screen, that the platoon lock turned an order back. */
  private noticeIfPlatoonBlocked(results: ReadonlyArray<{ unitId: string; result: CommandResult }>): void {
    if (results.some((item) => !item.result.accepted && item.result.reason === 'platoon-defending')) {
      this.showNotice(`Pelotão em defesa: fica a até ${PLATOON.defenseRadius} casas da base. Volte ao ataque para sair.`);
      return;
    }
    const blocked = results.find((item) => !item.result.accepted && item.result.reason === 'platoon-too-small');
    if (!blocked) return;
    const size = this.simulation.platoons.platoonOf(blocked.unitId)?.memberIds.length ?? 0;
    this.showNotice(`Pelotão com ${size} ${size === 1 ? 'unidade' : 'unidades'}: são necessárias ${PLATOON.minToLeave} para sair da base.`);
  }

  /** A short message in the middle of the screen that fades by itself. */
  private showNotice(text: string): void {
    const old = document.querySelector('#screen-notice');
    old?.remove();
    const el = document.createElement('div');
    el.id = 'screen-notice';
    el.setAttribute('role', 'alert');
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed', left: '50%', top: '18%', transform: 'translateX(-50%)', zIndex: '50',
      padding: '10px 18px', background: 'rgba(40,28,16,0.92)', color: '#ffe9b0', border: '2px solid #c89b4a',
      borderRadius: '6px', font: '600 15px sans-serif', pointerEvents: 'none', transition: 'opacity 0.6s',
    });
    document.body.append(el);
    window.setTimeout(() => { el.style.opacity = '0'; }, 2600);
    window.setTimeout(() => el.remove(), 3300);
  }

  /** Building buttons for the base and for villages that are ours: the closest free builder takes the job. */
  private addCentralBuildControls(actionBar: Element): void {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="action-bar-header">Construir · o construtor livre mais próximo vai</div>
      <button id="btn-central-house" type="button">${actionLabel('blue-house', '⌂', 'Casa')}</button>
      <button id="btn-central-barracks" type="button">${actionLabel('blue-barracks', '⚔', 'Quartel')}</button>
      <button id="btn-central-archery" type="button">${actionLabel('blue-archery', '➶', 'Campo de Tiro')}</button>
      <button id="btn-central-stable" type="button">${actionLabel('blue-stable', '♞', 'Estábulo')}</button>
      <button id="btn-central-barricade" type="button">${actionLabel('blue-barricade', '▰', 'Barricada')}</button>
      <button id="btn-central-tower" type="button">${actionLabel('blue-tower', '♜', 'Torre')}</button>
    `;
    actionBar.append(...Array.from(wrapper.children));
    const bind = (id: string, kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower', size: number, label: string) => {
      document.querySelector(id)?.addEventListener('click', () => {
        this.soundSystem.play('click');
        this.placementMode = { kind, width: size, height: size, auto: true };
        const fb = document.querySelector('#command-feedback');
        if (fb) fb.textContent = `Clique no mapa para posicionar ${label} (${size}×${size}). Botão direito cancela.`;
      }, { signal: this.domListeners.signal });
    };
    bind('#btn-central-house', 'house', 2, 'a Casa');
    bind('#btn-central-barracks', 'barracks', 3, 'o Quartel');
    bind('#btn-central-archery', 'archery', 3, 'o Campo de Tiro');
    bind('#btn-central-stable', 'stable', 3, 'o Estábulo');
    bind('#btn-central-barricade', 'barricade', 1, 'a Barricada');
    bind('#btn-central-tower', 'tower', 2, 'a Torre de Vigilância');
  }

  /** The platoon every selected unit belongs to, or null when the selection is not exactly one platoon's. */
  private selectedPlatoon(units: readonly UnitEntity[]) {
    const first = units.length > 0 ? this.simulation.platoons.platoonOf(units[0].id) : undefined;
    return first && units.every((u) => this.simulation.platoons.platoonOf(u.id)?.id === first.id) ? first : null;
  }

  /** Changes whenever what the platoon panel shows changes, so the panel is drawn again. */
  private platoonKey(units: readonly UnitEntity[]): string {
    if (!this.simulation.platoons.enabled) return 'plt-off';
    const platoon = this.selectedPlatoon(units);
    const one = units.length === 1 ? units[0].id : '';
    return platoon ? `plt${platoon.id}:${platoon.memberIds.join('.')}:${platoon.commanderId}:${platoon.mode}:${one}` : `plt-none:${units.map((u) => u.id).join('.')}`;
  }

  private platoonPanelHtml(units: readonly UnitEntity[]): string {
    if (!this.simulation.platoons.enabled) return '';
    const platoons = this.simulation.platoons;
    const platoon = this.selectedPlatoon(units);
    const glyph: Partial<Record<UnitKind, string>> = { soldier: '⚔', archer: '➶', shieldbearer: '⛨' };
    const members = platoon
      ? platoon.memberIds.flatMap((id) => {
          const unit = this.simulation.entities.get(id);
          return unit && unit.category === 'unit' ? [unit] : [];
        })
      : [];
    const header = platoon
      ? `Pelotão ${platoon.id}${platoon.mode === 'defense' ? ' · defesa' : ''} · ${platoon.memberIds.length}/${PLATOON.max}`
      : 'Pelotão';
    const lacking = platoon && platoon.memberIds.length < PLATOON.minToLeave
      ? `<p class="platoon-warn">Faltam ${PLATOON.minToLeave - platoon.memberIds.length} para sair da base.</p>` : '';
    const icons = members.map((m) => {
      const name = `${m.id === platoon?.commanderId ? 'Comandante: ' : ''}${LABELS[m.kind]}`;
      return `<button type="button" class="platoon-member${m.id === platoon?.commanderId ? ' commander' : ''}" data-unit="${m.id}" title="Selecionar só este (${name})" aria-label="${name}"><span class="act-art" aria-hidden="true" data-glyph="${glyph[m.kind] ?? '●'}" style="--art: var(--art-blue-${m.kind})"></span></button>`;
    }).join('');
    const eligible = units.filter((u) => canJoinPlatoon(u.kind));
    const single = units.length === 1 && eligible.length === 1 ? units[0] : null;
    const commanderButton = single && platoons.platoonOf(single.id)?.commanderId !== single.id
      ? '<button id="btn-set-commander" type="button" title="Abre um pelotão novo: as próximas unidades vão para ele">★ Comandante</button>' : '';
    const receiveButton = single && platoons.platoonOf(single.id)?.commanderId === single.id
      ? '<button id="btn-set-commander" type="button" title="As próximas unidades entram no pelotão dele">★ Receber novos</button>' : '';
    const formButton = eligible.length >= 2 && eligible.length === units.length
      ? '<button id="btn-form-platoon" type="button" title="Junta as unidades selecionadas num pelotão novo (até 12)">+ Formar pelotão</button>' : '';
    const retreatButton = platoon
      ? '<button id="btn-platoon-retreat" type="button" title="Todos voltam para a base; lá o pelotão volta a receber unidades novas">↩ Recuar</button>' : '';
    const modeButton = platoon
      ? (platoon.mode === 'defense'
        ? '<button id="btn-platoon-mode" type="button" title="Volta a poder sair da base (a trava de 6 vale)">⚔ Atacar</button>'
        : `<button id="btn-platoon-mode" type="button" title="Fica na área da base (até ${PLATOON.defenseRadius} casas), reage ao que entrar e não persegue para fora">⛨ Defender</button>`)
      : '';
    if (!platoon && !commanderButton && !formButton) return '';
    const actions = `${retreatButton}${modeButton}${commanderButton}${receiveButton}${formButton}`;
    return `<section class="ab-group ab-platoon"><div class="action-bar-header">${header}</div>${icons ? `<div class="platoon-members">${icons}</div>` : ''}${lacking}<div class="platoon-actions">${actions}</div></section>`;
  }

  private bindPlatoonControls(units: readonly UnitEntity[]): void {
    document.querySelectorAll<HTMLElement>('.platoon-member').forEach((el) => {
      el.addEventListener('click', () => {
        this.soundSystem.play('click');
        const id = el.dataset.unit;
        if (id) this.selection.selectEntity(id);
        this.refreshSelection();
      }, { signal: this.domListeners.signal });
    });
    const feedback = (text: string) => { const fb = document.querySelector('#command-feedback'); if (fb) fb.textContent = text; };
    document.querySelector('#btn-set-commander')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const res = this.send({ type: 'set-commander', team: this.side, unitId: units[0].id });
      feedback(res.accepted ? 'Comandante definido: as próximas unidades entram no pelotão dele.' : `Não foi possível: ${rejection(res.reason)}.`);
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-platoon-retreat')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const platoon = this.selectedPlatoon(units);
      if (!platoon) return;
      const res = this.send({ type: 'retreat-platoon', team: this.side, platoonId: platoon.id });
      if (res.accepted) this.soundSystem.play('order');
      feedback(res.accepted ? `Pelotão ${platoon.id} recua para a base e volta a receber unidades novas.` : `Não foi possível recuar: ${rejection(res.reason)}.`);
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-platoon-mode')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const platoon = this.selectedPlatoon(units);
      if (!platoon) return;
      const mode = platoon.mode === 'defense' ? 'attack' : 'defense';
      const res = this.send({ type: 'set-platoon-mode', team: this.side, platoonId: platoon.id, mode });
      feedback(res.accepted
        ? (mode === 'defense' ? `Pelotão ${platoon.id} em defesa: fica a até ${PLATOON.defenseRadius} casas da base.` : `Pelotão ${platoon.id} volta ao ataque.`)
        : `Não foi possível: ${rejection(res.reason)}.`);
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-form-platoon')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const res = this.send({ type: 'form-platoon', team: this.side, unitIds: units.map((u) => u.id) });
      if (res.accepted) this.selection.selectIds(units.map((u) => u.id));
      feedback(res.accepted ? 'Pelotão formado. Clique num membro para selecioná-lo inteiro.' : `Não foi possível formar o pelotão: ${rejection(res.reason)}.`);
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
  }

  private addVillageRallyControls(actionBar: Element, village: BuildingEntity): void {
    const active = this.rallyPlacementMode && this.rallyBuildingId === village.id;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <button id="btn-set-rally" type="button" aria-label="Definir ponto de reunião" class="btn-set-rally ${active ? 'active' : ''}">${actionLabel('rally', '⚑', 'Reunião')}</button>
      ${village.rallyPoint ? `<button id="btn-clear-rally" type="button" aria-label="Remover ponto de reunião" class="btn-clear-rally">${actionLabel('clear', '×', 'Remover')}</button>` : ''}
    `;
    actionBar.append(...Array.from(wrapper.children));
    document.querySelector('#btn-set-rally')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      this.toggleRallyPlacementMode(village.id);
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-clear-rally')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const res = this.send({ type: 'set-rally-point', team: this.side, buildingId: village.id, point: null });
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = res.accepted ? 'Ponto de reunião removido: as tropas voltam a reunir na frente da base.' : 'Erro ao remover ponto de reunião.';
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
  }

  /** A side with a race pays here for the village's next work. */
  private addVillageUpgradeControls(actionBar: Element, villageId: string): void {
    const village = this.simulation.entities.get(villageId);
    if (!this.simulation.races[this.side] || village?.team !== this.side || !this.simulation.villages.stateOf(villageId)?.choice) return;
    const job = this.simulation.upgrades.jobOf(villageId);
    const kind = job?.kind ?? this.simulation.upgrades.nextKind(villageId);
    const note = document.createElement('div');
    note.className = 'queue-info';
    if (job) note.textContent = job.delivering ? `Ouro a caminho: ${UPGRADE_NAMES[job.kind]}` : `Erguendo: ${UPGRADE_NAMES[job.kind]}`;
    else if (!kind) note.textContent = 'Vila totalmente melhorada';
    if (job || !kind) {
      actionBar.append(note);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'btn-village-upgrade';
    button.innerHTML = actionLabel(`blue-${kind === 'goldmine' ? 'house' : kind}`, '⚒', UPGRADE_NAMES[kind]);
    button.dataset.tooltipTitle = UPGRADE_NAMES[kind];
    button.dataset.tooltipDescription = `${UPGRADE_TEXT[kind]} Custa ${RACE_CONFIG.villageUpgrades.cost} de ouro; `
      + `a obra começa ${RACE_CONFIG.villageUpgrades.deliverySeconds}s depois do pagamento.`;
    button.append(costBadges(RACE_CONFIG.villageUpgrades.cost, 0, 0));
    button.addEventListener('click', () => {
      const result = this.send({ type: 'village-upgrade', team: this.side, villageId });
      if (result.accepted) this.soundSystem.play('order');
      const feedback = document.querySelector('#command-feedback');
      if (feedback) feedback.textContent = result.accepted
        ? `Ouro enviado: ${UPGRADE_NAMES[kind]}.` : `Melhoria indisponível: ${rejection(result.reason)}.`;
      this.refreshSelection();
      this.refreshTeamStatus();
    }, { signal: this.domListeners.signal });
    actionBar.append(button);
  }

  private drawCoin(graphics: Phaser.GameObjects.Graphics, mine: BuildingEntity): void {
    const x = (mine.x + mine.width / 2) * CELL_SIZE;
    const y = (mine.y + mine.height) * CELL_SIZE - 5;
    graphics.fillStyle(0x6b4b0c, 1).fillCircle(x, y, 4.5);
    graphics.fillStyle(0xffd75e, 1).fillCircle(x, y, 3.2);
  }

  /**
   * The villagers raising a village work, with the pack's own hammering animation and a scaffold.
   * Only a picture: they take no room, cannot be hit and leave when the work is done.
   * Without the pack the work shows just its frame and progress bar.
   */
  private drawVillageBuilders(works: BuildingEntity): void {
    if (works.team === 'neutral') return;
    const team = works.team;
    const key = [builderUnitSheetKey(team, 'build'), availableUnitKey(this, team, 'builder', 'build')]
      .find((candidate): candidate is string => !!candidate && this.textures.exists(candidate));
    if (!key) return;
    const left = works.x * CELL_SIZE;
    const right = (works.x + works.width) * CELL_SIZE;
    const ground = (works.y + works.height) * CELL_SIZE;
    let crew = this.worksCrews.get(works.id);
    if (!crew) {
      crew = [0, 1, 2].map(() => this.add.image(0, 0, key));
      const scaffold = scaffoldTexture(this, team, works.width);
      if (scaffold) crew.push(this.add.image(0, 0, scaffold).setOrigin(0.5, 0.93).setScale(WORKS_SCALE));
      this.worksCrews.set(works.id, crew);
    }
    const spots = [
      { x: left - 7, y: ground - 1, flip: false },
      { x: right + 7, y: ground - 4, flip: true },
      { x: (left + right) / 2 + 5, y: ground + 8, flip: true },
    ];
    const visual = UNIT_VISUALS.builder;
    spots.forEach(({ x, y, flip }, index) => {
      // Each one swings at its own pace, driven by the match clock, so it pauses with the game.
      const frame = Math.floor(this.simulation.clock.ticks / 5 + index) % frameCount('builder', 'build');
      crew[index]!.setTexture(key, frame).setOrigin(0.5, visual.originY).setFlipX(flip)
        .setDisplaySize(visual.frameDisplaySize, visual.frameDisplaySize)
        .setPosition(x, y).setDepth(ySortedWorldDepth(y / CELL_SIZE, 1)).setVisible(true);
    });
    crew[3]?.setPosition((left + right) / 2, ground).setDepth(ySortedWorldDepth(works.y + works.height, 2)).setVisible(true);
    this.visibleCrews.add(works.id);
  }

  /** Hides the crews that were not drawn this frame and drops those whose work is over. */
  private tidyVillageBuilders(): void {
    for (const [id, crew] of this.worksCrews) {
      const works = this.simulation.entities.get(id);
      if (!works || works.category !== 'building' || !works.underConstruction) {
        for (const image of crew) image.destroy();
        this.worksCrews.delete(id);
      } else if (!this.visibleCrews.has(id)) {
        for (const image of crew) image.setVisible(false);
      }
    }
  }

  private drawEntities(): void {
    const graphics = this.entityGraphics;
    graphics.clear();
    this.drawTerrainDetails();
    this.drawSanctuaries(graphics);
    // Keep sprites that stay on-screen visible; avoid a needless hide/show of
    // every displayed object on each render pass.
    this.visibleSpriteIds.clear();
    this.visibleCrews.clear();
    Object.assign(this.lastEntityView, this.cameras.main.worldView);
    const visibleEntities = this.visualFog.visibleEntities();
    const visibleIds = new Set(visibleEntities.map((entity) => entity.id));
    const tauntedIds: string[] = [];
    this.barricadeTopology.sync(this.simulation.entities.revision, visibleEntities
      .filter((entity): entity is BuildingEntity => entity.category === 'building'
        && entity.kind === 'barricade' && !entity.underConstruction));
    for (const entity of visibleEntities) {
      const position = entity.category === 'unit' ? this.displayPositions.get(entity.id) ?? entity : entity;
      if (!this.intersectsViewport(position.x, position.y, entity.category === 'building' ? entity.width : 1, entity.category === 'building' ? entity.height : 1)) continue;
      const color = entity.team === 'blue' ? 0x9bdbff : 0xffada9;
      if (entity.category === 'unit') {
        const position = this.displayPositions.get(entity.id) ?? entity;
        const sprite = this.updateUnitSprite(entity, position.x, position.y);
        if (sprite) {
          this.visibleSpriteIds.add(entity.id);
          graphics.lineStyle(1, entity.team === this.side ? 0x3a9f67 : 0xa84b4c, 0.9);
          graphics.strokeEllipse((position.x + 0.5) * CELL_SIZE, (position.y + 0.96) * CELL_SIZE,
            UNIT_VISUALS[entity.kind].visibleWidth + 2, WORLD_VISUAL_METRICS.unitSelectionEllipseHeight);
        }
        if (!sprite) {
          graphics.fillStyle(color).fillRect(position.x * CELL_SIZE + 1, position.y * CELL_SIZE + 1, CELL_SIZE - 2, CELL_SIZE - 2);
          graphics.fillStyle(UNIT_COLORS[entity.kind]).fillRect(position.x * CELL_SIZE + 3, position.y * CELL_SIZE + 3, CELL_SIZE - 6, CELL_SIZE - 6);
        }
        this.drawUniqueUnit(graphics, entity, position);
        if (!sprite && entity.kind === 'builder') {
          graphics.fillStyle(0xffe600, 1).fillRect(position.x * CELL_SIZE + 3, position.y * CELL_SIZE + 1, CELL_SIZE - 6, 2.5);
          graphics.fillStyle(0xffffff, 0.9).fillRect(position.x * CELL_SIZE + 5, position.y * CELL_SIZE + 4, 2, 3);
        }
        const hpPct = Math.max(0, Math.min(1, entity.hp / entity.maxHp));
        const visual = UNIT_VISUALS[entity.kind];
        const barW = Math.max(9, visual.visibleWidth * 0.75);
        const barX = (position.x + 0.5) * CELL_SIZE - barW / 2;
        const barY = (position.y + 1) * CELL_SIZE - visual.visibleHeight - WORLD_VISUAL_METRICS.unitHpBarGap;
        graphics.fillStyle(0x160f12, 0.9).fillRect(barX, barY, barW, WORLD_VISUAL_METRICS.unitHpBarHeight);
        graphics.fillStyle(entity.team === this.side ? 0x55ff55 : 0xff5555, 0.95)
          .fillRect(barX, barY, Math.max(1, barW * hpPct), WORLD_VISUAL_METRICS.unitHpBarHeight);
        // The enemy's stances are its own; a civilian only shows one when it will fight.
        if (entity.team === this.side && (entity.stance !== 'passive' || (entity.kind !== 'worker' && entity.kind !== 'builder' && entity.kind !== 'scout'))) {
          this.drawStanceIcon(entity.stance, barX - 4, barY + WORLD_VISUAL_METRICS.unitHpBarHeight / 2);
        }
        if (entity.team === this.side && this.simulation.platoons.platoonOf(entity.id)?.mode === 'defense') {
          this.drawDefenseIcon(barX + barW + 4, barY + WORLD_VISUAL_METRICS.unitHpBarHeight / 2);
        }
        const taunter = this.simulation.tauntHolding(entity);
        if (taunter && visibleIds.has(taunter.id)) {
          tauntedIds.push(entity.id);
          this.drawTauntMarker((position.x + 0.5) * CELL_SIZE, barY - 6);
        }
      } else {
        const sprite = this.updateBuildingSprite(entity);
        if (sprite) this.visibleSpriteIds.add(entity.id);
        if (entity.garrison) this.drawGarrison(entity, entity.garrison);
        // The coin only marks the plain house that stands in when the mine art is missing.
        if (entity.kind === 'goldmine' && sprite?.texture.key === buildingKey(entity.team, 'goldmine')) {
          this.drawCoin(graphics, entity);
        }
        if (sprite && !entity.underConstruction) {
          graphics.lineStyle(1, entity.team === 'neutral' ? 0xd8d2c0 : entity.team === this.side ? 0x3a9f67 : 0xa84b4c,
            entity.team === 'neutral' ? 0.45 : 0.8);
          graphics.strokeRect(entity.x * CELL_SIZE, entity.y * CELL_SIZE,
            entity.width * CELL_SIZE, entity.height * CELL_SIZE);
        }
        if (entity.underConstruction) {
          if (!entity.outpost) graphics.lineStyle(2, 0xeccf74, 0.85).strokeRect(
            entity.x * CELL_SIZE + 2, entity.y * CELL_SIZE + 2,
            entity.width * CELL_SIZE - 4, entity.height * CELL_SIZE - 4,
          );
          // Village works show their scaffold instead of the colour wash.
          if (!entity.outpost) graphics.fillStyle(color, 0.35).fillRect(
            entity.x * CELL_SIZE + 2, entity.y * CELL_SIZE + 2,
            entity.width * CELL_SIZE - 4, entity.height * CELL_SIZE - 4,
          );
          const pct = Math.min(1, entity.buildProgressTicks / Math.max(1, entity.buildTotalTicks));
          graphics.fillStyle(0x38505a, 0.95).fillRect(
            entity.x * CELL_SIZE + 3, entity.y * CELL_SIZE + 3,
            entity.width * CELL_SIZE - 6, 3,
          );
          graphics.fillStyle(0xeccf74, 1).fillRect(
            entity.x * CELL_SIZE + 3, entity.y * CELL_SIZE + 3,
            (entity.width * CELL_SIZE - 6) * pct, 3,
          );
          if (entity.outpost) this.drawVillageBuilders(entity);
        } else {
          if (!sprite) graphics.lineStyle(2, color, 1).strokeRect(
            entity.x * CELL_SIZE + 2, entity.y * CELL_SIZE + 2,
            entity.width * CELL_SIZE - 4, entity.height * CELL_SIZE - 4,
          );
          if (!sprite && entity.kind === 'barricade') {
            graphics.fillStyle(0x7a634e, 0.9).fillRect(
              entity.x * CELL_SIZE + 2, entity.y * CELL_SIZE + 2,
              entity.width * CELL_SIZE - 4, entity.height * CELL_SIZE - 4,
            );
            graphics.lineStyle(1.5, 0x3d2c1e, 1);
            graphics.lineBetween(
              entity.x * CELL_SIZE + 2, entity.y * CELL_SIZE + 2,
              (entity.x + 1) * CELL_SIZE - 2, (entity.y + 1) * CELL_SIZE - 2,
            );
            graphics.lineBetween(
              (entity.x + 1) * CELL_SIZE - 2, entity.y * CELL_SIZE + 2,
              entity.x * CELL_SIZE + 2, (entity.y + 1) * CELL_SIZE - 2,
            );
            graphics.fillStyle(0x231810, 1).fillRect(entity.x * CELL_SIZE + 3, entity.y * CELL_SIZE + 3, 2, 2);
            graphics.fillStyle(0x231810, 1).fillRect((entity.x + 1) * CELL_SIZE - 5, entity.y * CELL_SIZE + 3, 2, 2);
            graphics.fillStyle(0x231810, 1).fillRect(entity.x * CELL_SIZE + 3, (entity.y + 1) * CELL_SIZE - 5, 2, 2);
            graphics.fillStyle(0x231810, 1).fillRect((entity.x + 1) * CELL_SIZE - 5, (entity.y + 1) * CELL_SIZE - 5, 2, 2);
          } else if (!sprite && entity.kind === 'tower') {
            graphics.fillStyle(0x4a5568, 0.95).fillRect(
              entity.x * CELL_SIZE + 2, entity.y * CELL_SIZE + 2,
              entity.width * CELL_SIZE - 4, entity.height * CELL_SIZE - 4,
            );
            graphics.lineStyle(1.5, 0x2d3748, 1).strokeRect(
              entity.x * CELL_SIZE + 4, entity.y * CELL_SIZE + 4,
              entity.width * CELL_SIZE - 8, entity.height * CELL_SIZE - 8,
            );
            graphics.fillStyle(0x38bdf8, 1).fillCircle(
              (entity.x + entity.width / 2) * CELL_SIZE,
              (entity.y + entity.height / 2) * CELL_SIZE, 3.5,
            );
            graphics.fillStyle(0xfffbeb, 0.9).fillCircle(
              (entity.x + entity.width / 2) * CELL_SIZE,
              (entity.y + entity.height / 2) * CELL_SIZE, 1.5,
            );
          } else if (!sprite) {
            graphics.fillStyle(color).fillRect(
              (entity.x + entity.width / 2) * CELL_SIZE - 3,
              (entity.y + entity.height / 2) * CELL_SIZE - 3, 6, 6,
            );
          }
          if (entity.hp < entity.maxHp) {
            const hpPct = Math.max(0, entity.hp / entity.maxHp);
            const visual = BUILDING_VISUALS[entity.kind];
            const barW = visual.visibleWidth * 0.78;
            const barX = (entity.x + entity.width / 2) * CELL_SIZE - barW / 2;
            const barY = (entity.y + entity.height) * CELL_SIZE - visual.visibleHeight - WORLD_VISUAL_METRICS.buildingHpBarGap;
            graphics.fillStyle(0x3a0000, 0.9).fillRect(barX, barY, barW, WORLD_VISUAL_METRICS.buildingHpBarHeight);
            graphics.fillStyle(entity.team === this.side ? 0x55ff55 : 0xff5555, 0.95)
              .fillRect(barX, barY, Math.max(1, barW * hpPct), WORLD_VISUAL_METRICS.buildingHpBarHeight);
          }
          if (this.simulation.construction.isBeingRepaired(entity.id)) {
            graphics.lineStyle(2, 0x52c41a, 0.95).strokeRect(
              entity.x * CELL_SIZE + 1, entity.y * CELL_SIZE + 1,
              entity.width * CELL_SIZE - 2, entity.height * CELL_SIZE - 2,
            );
            graphics.fillStyle(0x52c41a, 1).fillCircle(entity.x * CELL_SIZE + entity.width * CELL_SIZE - 1, entity.y * CELL_SIZE - 1.5, 3);
            graphics.fillStyle(0xffffff, 1).fillCircle(entity.x * CELL_SIZE + entity.width * CELL_SIZE - 1, entity.y * CELL_SIZE - 1.5, 1.2);
          }
        }
      }
    }
    const root = document.querySelector('#game');
    root?.setAttribute('data-taunted-ids', tauntedIds.join(','));
    const visibleEnemies = this.visualFog.visibleEntities().filter((entity) => entity.team === this.foe);
    root?.setAttribute('data-visible-enemy-ids', visibleEnemies.map((entity) => entity.id).join(','));
    root?.setAttribute('data-visible-enemy-positions', visibleEnemies.filter((entity) => entity.category === 'unit').map((entity) => {
      const position = this.displayPositions.get(entity.id) ?? entity;
      return `${entity.id}:${position.x.toFixed(2)},${position.y.toFixed(2)}`;
    }).join(';'));
    this.tidyVillageBuilders();
    for (const [id, sprite] of this.entitySprites) {
      if (!this.simulation.entities.get(id)) {
        sprite.destroy();
        this.entitySprites.delete(id);
        this.spriteVisualCache.delete(id);
        this.attackVisualUntil.delete(id);
        this.attackVisualStartedAt.delete(id);
        this.damageFlashUntil.delete(id);
      } else if (!this.visibleSpriteIds.has(id) && sprite.visible) {
        sprite.setVisible(false);
      }
    }
  }

  /** Alert is an eye-catching triangle, hold a square block, passive a flat bar: shape and color both tell them apart. */
  private drawStanceIcon(stance: Stance, x: number, y: number): void {
    const graphics = this.entityGraphics;
    graphics.fillStyle(0x160f12, 0.9).fillCircle(x, y, 3.6);
    if (stance === 'alert') graphics.fillStyle(0xffd23f, 1).fillTriangle(x, y - 2.6, x - 2.5, y + 1.8, x + 2.5, y + 1.8);
    else if (stance === 'hold') graphics.fillStyle(0x7cc7ff, 1).fillRect(x - 2, y - 2, 4, 4);
    else graphics.fillStyle(0xd5d9dc, 1).fillRect(x - 2.2, y - 0.7, 4.4, 1.4);
  }

  /** A small shield beside the life bar of a unit whose platoon is on defence. */
  private drawDefenseIcon(x: number, y: number): void {
    const graphics = this.entityGraphics;
    graphics.fillStyle(0x160f12, 0.9).fillCircle(x, y, 3.6);
    graphics.fillStyle(0x7cc7ff, 1).fillRect(x - 2, y - 2.2, 4, 2.6).fillTriangle(x - 2, y + 0.4, x + 2, y + 0.4, x, y + 2.6);
  }

  /** An orange "!" over a unit that a shieldbearer is forcing to fight it. */
  private drawTauntMarker(x: number, y: number): void {
    const graphics = this.entityGraphics;
    graphics.fillStyle(0x160f12, 0.95).fillCircle(x, y, 4.6);
    graphics.fillStyle(TAUNT_COLOR, 1).fillCircle(x, y, 3.8);
    graphics.fillStyle(0x160f12, 1).fillRect(x - 0.7, y - 2.6, 1.4, 3.3).fillRect(x - 0.7, y + 1.4, 1.4, 1.4);
  }

  private updateUnitSprite(unit: UnitEntity, x: number, y: number): Phaser.GameObjects.Image | null {
    let state: UnitVisualState = unit.kind === 'shieldbearer' ? 'guard' : 'idle';
    const motion = this.motionTracks.get(unit.id);
    if (motion) state = unit.carriedWood > 0 ? 'carryWood' : unit.carriedStone > 0 ? 'carryStone' : 'move';
    else if (unit.kind === 'worker') {
      const task = this.simulation.economy.taskFor(unit.id);
      if (task?.kind === 'mine' && task.phase === 'working') state = 'mine';
      else if (task?.kind === 'gather' && task.phase === 'gathering') state = task.resourceKind === 'stone' ? 'gatherStone' : 'gatherWood';
    } else if (unit.kind === 'builder') {
      const task = this.simulation.construction.taskFor(unit.id);
      if (task?.phase === 'building' || task?.phase === 'repairing') state = 'build';
    }
    const attackActive = (this.attackVisualUntil.get(unit.id) ?? 0) > this.time.now;
    if (attackActive) state = 'attack';
    else if (this.attackVisualStartedAt.has(unit.id)) {
      this.attackVisualStartedAt.delete(unit.id);
      this.attackVisualUntil.delete(unit.id);
    }
    const builderKey = unit.kind === 'builder' ? builderUnitSheetKey(unit.team, state) : null;
    const key = builderKey && this.textures.exists(builderKey)
      ? builderKey : availableUnitKey(this, unit.team, unit.kind, state, raceOf(this.simulation.races, unit.team));
    if (!key) return null;
    const visual = UNIT_VISUALS[unit.kind];
    let sprite = this.entitySprites.get(unit.id);
    if (!sprite) {
      sprite = this.add.image(0, 0, key).setOrigin(0.5, visual.originY);
      this.entitySprites.set(unit.id, sprite);
    } else if (sprite.texture.key !== key) sprite.setTexture(key);
    // An attack always begins at frame zero, rather than at an arbitrary global-clock frame.
    // This makes attack cues consistent while damage timing stays wholly in the simulation.
    const frames = frameCount(unit.kind, state);
    const frame = state === 'attack' && attackActive
      ? Math.min(frames - 1, Math.floor((this.time.now - (this.attackVisualStartedAt.get(unit.id) ?? this.time.now)) / 85))
      : Math.floor(this.time.now / 130) % frames;
    const size = visual.frameDisplaySize;
    const px = (x + 0.5) * CELL_SIZE;
    const py = (y + 1) * CELL_SIZE;
    const depth = ySortedWorldDepth(y + 1, 1);
    const cached = this.spriteVisualCache.get(unit.id);
    if (!cached || cached.key !== key || cached.frame !== frame) sprite.setFrame(frame);
    if (!cached || cached.size !== size) sprite.setDisplaySize(size, size);
    if (!cached || cached.depth !== depth) sprite.setDepth(depth);
    if (!cached || cached.x !== px || cached.y !== py) sprite.setPosition(px, py);
    // A step straight up or down keeps the side the unit was already facing.
    const heading = motion ? motion.path[motion.path.length - 1][0] - motion.path[0][0] : 0;
    if (heading !== 0) sprite.setFlipX(heading < 0);
    if (!sprite.visible) sprite.setVisible(true);
    // A hidden ambusher is drawn faded.
    const alpha = unit.hidden ? 0.45 : 1;
    if (sprite.alpha !== alpha) sprite.setAlpha(alpha);
    this.applyDamageFlash(sprite, unit.id);
    this.spriteVisualCache.set(unit.id, { key, frame, x: px, y: py, size, depth });
    return sprite;
  }

  /** The archer standing on top of a manned tower; a marker when the art is not installed. */
  private drawGarrison(tower: BuildingEntity, archer: UnitEntity): void {
    const x = tower.x + (tower.width - 1) / 2;
    const y = tower.y + tower.height - 1;
    const sprite = this.updateUnitSprite(archer, x, y);
    const top = (tower.y + tower.height) * CELL_SIZE - BUILDING_VISUALS.tower.visibleHeight * 0.68;
    if (sprite) {
      this.visibleSpriteIds.add(archer.id);
      sprite.setPosition((x + 0.5) * CELL_SIZE, top).setDepth(ySortedWorldDepth(y + 1, 2));
      // The cached position no longer matches, so the next frame places it again.
      this.spriteVisualCache.delete(archer.id);
    } else {
      this.entityGraphics.fillStyle(0x160f12, 0.95).fillCircle((x + 0.5) * CELL_SIZE, tower.y * CELL_SIZE, 5);
      this.entityGraphics.fillStyle(UNIT_COLORS.archer, 1).fillCircle((x + 0.5) * CELL_SIZE, tower.y * CELL_SIZE, 3.5);
    }
  }

  /** Tint is visual-only and is cleared immediately when the short flash expires. */
  private applyDamageFlash(sprite: Phaser.GameObjects.Image, entityId: string): void {
    const until = this.damageFlashUntil.get(entityId);
    if (until !== undefined && until > this.time.now) {
      if (!sprite.isTinted) sprite.setTintFill(0xffffff);
    } else {
      if (until !== undefined) this.damageFlashUntil.delete(entityId);
      if (sprite.isTinted) sprite.clearTint();
    }
  }

  private villageKey(village: BuildingEntity): string {
    return villageTexture(this, {
      owner: village.team,
      choice: this.simulation.villages.stateOf(village.id)?.choice ?? null,
      race: raceOf(this.simulation.races, village.team),
    });
  }

  private updateBuildingSprite(building: BuildingEntity): Phaser.GameObjects.Image | null {
    const key = building.kind === 'barricade'
      ? barricadeTextureKey(building.underConstruction ? 0 : this.barricadeTopology.maskFor(building.id))
      : building.kind === 'village' ? this.villageKey(building)
      : building.kind === 'goldmine' && building.team !== 'neutral' ? mineTexture(this, building.team) ?? buildingKey(building.team, 'goldmine')
      : buildingKey(building.team, building.kind);
    const resolvedKey = this.textures.exists(key) ? key : buildingKey(building.team, building.kind);
    if (!this.textures.exists(resolvedKey)) return null;
    const visual = BUILDING_VISUALS[building.kind];
    let sprite = this.entitySprites.get(building.id);
    if (!sprite) {
      sprite = this.add.image(0, 0, resolvedKey).setOrigin(visual.originX, visual.originY);
      this.entitySprites.set(building.id, sprite);
    } else if (sprite.texture.key !== resolvedKey) sprite.setTexture(resolvedKey);
    const width = visual.width;
    const height = visual.height;
    const px = (building.x + building.width / 2) * CELL_SIZE;
    const py = (building.y + building.height) * CELL_SIZE;
    const depth = ySortedWorldDepth(building.y + building.height, 1);
    const cached = this.spriteVisualCache.get(building.id);
    if (!cached || cached.size !== width) sprite.setDisplaySize(width, height);
    if (!cached || cached.depth !== depth) sprite.setDepth(depth);
    if (!cached || cached.x !== px || cached.y !== py) sprite.setPosition(px, py);
    this.spriteVisualCache.set(building.id, { key: resolvedKey, frame: 0, x: px, y: py, size: width, depth });
    if (!sprite.visible) sprite.setVisible(true);
    const opacity = building.underConstruction ? 0.52 : 1;
    if (sprite.alpha !== opacity) sprite.setAlpha(opacity);
    this.applyDamageFlash(sprite, building.id);
    // Village art fades itself; the plain house it falls back to still needs greying.
    if (building.team === 'neutral' && resolvedKey === buildingKey('neutral', building.kind) && !sprite.isTinted) {
      sprite.setTint(0x9a9a9a);
    }
    if (resolvedKey === buildingKey(building.team, 'goldmine') && building.kind === 'goldmine' && !sprite.isTinted) {
      sprite.setTint(0xffd36b);
    }
    return sprite;
  }

  private drawTerrainDetails(): void {
    const view = this.cameras.main.worldView;
    const detailMargin = WORLD_VISUAL_METRICS.terrainViewportMarginCells;
    const minX = Math.max(0, Math.floor(view.x / CELL_SIZE) - detailMargin);
    const minY = Math.max(0, Math.floor(view.y / CELL_SIZE) - detailMargin);
    const maxX = Math.min(this.map.width - 1, Math.ceil(view.right / CELL_SIZE) + detailMargin);
    const maxY = Math.min(this.map.height - 1, Math.ceil(view.bottom / CELL_SIZE) + detailMargin);
    const bounds = `${minX},${minY},${maxX},${maxY}`;
    if (!this.detailsDirty && bounds === this.lastDetailBounds) return;
    this.detailsDirty = false;
    this.lastDetailBounds = bounds;
    this.groundGraphics.clear();
    const terrainAt = (x: number, y: number): Terrain | null => this.map.cellAt(x, y)?.terrain ?? null;
    let used = 0;
    let foliageUsed = 0;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        // Unexplored ground shows nothing: a base clearing must not give the enemy away.
        const terrain = this.visualFog.rawTerrain(x, y);
        if (!terrain) continue;
        if (terrain === 'mine' && this.terrainTiles) paintMineGround(this.groundGraphics, x, y, CELL_SIZE);
        const hash = visualHash(x, y);
        let key = '';
        let frame: number | string = 0;
        let width = 0;
        let height = 0;
        let originX = 0.5;
        let originY = 1;
        if (terrain === 'forest') {
          const variant = hash % 8;
          if (hash % RESOURCE_VISUALS.forestTreeSpacingModulo !== 0) {
            if (hash % 13 !== 0) continue;
            key = `tiny-bush${1 + hash % 4}`;
            ({ width, height, originX, originY } = RESOURCE_VISUALS.bush);
            frame = hash % 8;
          } else if (variant < 2) {
            key = `tiny-bush${1 + hash % 4}`;
            ({ width, height, originX, originY } = RESOURCE_VISUALS.bush);
            frame = hash % 8;
          } else if (variant < 5) {
            key = hash % 2 ? 'tiny-tree3' : 'tiny-tree4';
            ({ width, height, originX, originY } = RESOURCE_VISUALS.forestTreeB);
            frame = hash % 8;
          } else {
            key = hash % 2 ? 'tiny-tree1' : 'tiny-tree2';
            ({ width, height, originX, originY } = RESOURCE_VISUALS.forestTreeA);
            frame = hash % 8;
          }
        } else if (terrain === 'mine') {
          key = ['tiny-gold', 'tiny-gold4', 'tiny-gold5', 'tiny-gold6'][hash % 4];
          ({ width, height, originX, originY } = RESOURCE_VISUALS.gold);
        } else if (terrain === 'stone') {
          if (hash % RESOURCE_VISUALS.stoneSpacingModulo !== 0) continue;
          key = ['tiny-stone', 'tiny-stone1', 'tiny-stone3', 'tiny-stone4'][hash % 4];
          ({ width, height, originX, originY } = RESOURCE_VISUALS.stoneDeposit);
        } else if (terrain === 'mountain') {
          const north = terrainAt(x, y - 1);
          const south = terrainAt(x, y + 1);
          const west = terrainAt(x - 1, y);
          const east = terrainAt(x + 1, y);
          key = 'tiny-terrainHigh'; width = CELL_SIZE;
          const southEdge = (south !== null && south !== 'mountain') || y === this.map.height - 1;
          const westEdge = west !== 'mountain';
          const eastEdge = east !== 'mountain';
          const northEdge = (north !== null && north !== 'mountain') || y === 0;
          if (southEdge) {
            // Only the lower rim shows a rock wall; the other sides are grassy plateau edges.
            frame = westEdge ? 'cliff-left' : eastEdge ? 'cliff-right' : 'cliff-center';
            height = CELL_SIZE * WORLD_VISUAL_METRICS.mountainCliffHeightCells;
          } else {
            // The contour layer already paints the rounded plateau top.
            if (this.contour) continue;
            height = CELL_SIZE;
            frame = plateauFrame(northEdge, false, westEdge, eastEdge);
          }
        } else if (terrain === 'water') {
          const waterEdge = hasDifferentTerrainNeighbor(terrainAt, x, y, 'water');
          if (!waterEdge && hash % 53 === 0) {
            key = hash % 2 ? 'tiny-waterRock' : 'tiny-waterRock2';
            ({ width, height, originX, originY } = RESOURCE_VISUALS.waterRock); frame = hash % 16;
          }
        } else if (terrain === 'plain' && hash % RESOURCE_VISUALS.plainDecorationModulo === 0 && meadowNoise(x, y, 7) > 0.55) {
          if (hash % 11 === 0) {
            key = hash % 2 ? 'tiny-tree1' : 'tiny-tree2'; ({ width, height, originX, originY } = RESOURCE_VISUALS.smallTree); frame = hash % 8;
          } else if (hash % 5 === 0) {
            key = ['tiny-stone1', 'tiny-stone4'][hash % 2]; ({ width, height, originX, originY } = RESOURCE_VISUALS.decorationStone);
          } else {
            key = `tiny-bush${1 + hash % 4}`; ({ width, height, originX, originY } = RESOURCE_VISUALS.bush); frame = hash % 8;
          }
        }
        else continue;
        if (!this.textures.exists(key)) continue;
        let sprite = this.terrainDetails[used];
        if (!sprite) {
          sprite = this.add.image(0, 0, key).setOrigin(0.5, 1);
          this.terrainDetails.push(sprite);
        }
        if (sprite.texture.key !== key) sprite.setTexture(key);
        if (sprite.frame.name !== String(frame)) sprite.setFrame(frame);
        sprite.setOrigin(originX, originY);
        sprite.setDisplaySize(width, height);
        const mountainCell = terrain === 'mountain';
        // Trees and rocks are jittered and resized so patches do not read as a grid.
        const natural = terrain === 'forest' || terrain === 'stone';
        const offsetX = mountainCell || terrain === 'mine' ? 0 : natural ? ((hash >>> 8) % 11) - 5 : ((hash >>> 8) % 7) - 3;
        const offsetY = natural ? ((hash >>> 12) % 9) - 4 : 0;
        if (natural) {
          const scale = 0.82 + ((hash >>> 16) % 9) * 0.045;
          sprite.setDisplaySize(width * scale, height * scale);
        }
        const mountainWall = mountainCell && typeof frame === 'string' && frame.startsWith('cliff-');
        const wallOverhang = mountainWall ? CELL_SIZE : 0;
        sprite.setFlipX(false);
        sprite.setFlipY(false);
        sprite.setAlpha(1);
        sprite.setPosition((x + 0.5) * CELL_SIZE + offsetX, (y + 1) * CELL_SIZE + offsetY + wallOverhang);
        sprite.setDepth(mountainCell && !mountainWall ? WORLD_LAYER_DEPTHS.ground + 0.1 : ySortedWorldDepth((y + 1) + wallOverhang / CELL_SIZE));
        sprite.setVisible(true);
        used += 1;
        if (terrain === 'mountain' && typeof frame === 'number' && hash % 19 === 0 && this.textures.exists('tiny-bush3')) {
          let bush = this.mountainFoliage[foliageUsed];
          if (!bush) {
            bush = this.add.image(0, 0, 'tiny-bush3');
            this.mountainFoliage.push(bush);
          }
          if (bush.frame.name !== String(hash % 8)) bush.setFrame(hash % 8);
          bush.setDisplaySize(RESOURCE_VISUALS.mountainBush.width, RESOURCE_VISUALS.mountainBush.height)
            .setOrigin(RESOURCE_VISUALS.mountainBush.originX, RESOURCE_VISUALS.mountainBush.originY)
            .setFlipX(hash % 2 === 0);
          bush.setPosition((x + 0.5) * CELL_SIZE + 1, (y + 1) * CELL_SIZE);
          bush.setDepth(ySortedWorldDepth(y + 1));
          bush.setVisible(true);
          foliageUsed += 1;
        }
      }
    }
    for (let i = used; i < this.terrainDetails.length; i += 1) this.terrainDetails[i].setVisible(false);
    for (let i = foliageUsed; i < this.mountainFoliage.length; i += 1) this.mountainFoliage[i].setVisible(false);
  }

  private intersectsViewport(x: number, y: number, width: number, height: number): boolean {
    const view = this.cameras.main.worldView;
    // Tall anchored sprites extend beyond their logical footprint when close to the viewport edge.
    const margin = WORLD_VISUAL_METRICS.entityViewportMarginCells;
    return (x + width + margin) * CELL_SIZE >= view.x && (x - margin) * CELL_SIZE <= view.right
      && (y + height + margin) * CELL_SIZE >= view.y && (y - margin) * CELL_SIZE <= view.bottom;
  }

  private updateAttackEffects(delta: number): void {
    for (let i = this.attackEffects.length - 1; i >= 0; i -= 1) {
      const fx = this.attackEffects[i];
      const fromVisible = this.visualFog.isRevealed(Math.floor(fx.fromX / CELL_SIZE), Math.floor(fx.fromY / CELL_SIZE));
      const toVisible = this.visualFog.isRevealed(Math.floor(fx.toX / CELL_SIZE), Math.floor(fx.toY / CELL_SIZE));
      if (!fromVisible || !toVisible) {
        if (fx.projectile) {
          fx.projectile.setVisible(false);
          this.projectilePool.push(fx.projectile);
        }
        this.attackEffects.splice(i, 1);
        continue;
      }
      fx.elapsedMs += delta;
      if (fx.elapsedMs >= fx.totalMs) {
        // Delay ranged hit feedback until the visible arrow actually lands.
        if (fx.targetId && this.simulation.entities.get(fx.targetId)) {
          this.damageFlashUntil.set(fx.targetId, this.time.now + 115);
        }
        if (fx.projectile) {
          fx.projectile.setVisible(false);
          this.projectilePool.push(fx.projectile);
        }
        this.addWorldEffect(fx.impactKind, fx.toX, fx.toY, fx.targetTeam,
          fx.impactKind === 'hit' ? 0xfff1cc : fx.targetTeam === 'blue' ? 0xb4c1c4 : 0xc89a67,
          fx.impactKind === 'dust' ? FX_VISUALS.deathDurationMs : FX_VISUALS.impactDurationMs,
          fx.impactKind === 'hit' ? 4 : fx.impactKind === 'dust' ? 3 : 2,
          fx.impactKind === 'dust' ? 1.2 : 0.8);
        if (fx.impactKind === 'dust' && fx.targetCategory === 'unit') this.addFallenShards(fx.toX, fx.toY, fx.targetTeam);
        if (fx.targetCategory === 'unit') this.addDamageNumber(fx.toX, fx.toY, fx.targetTeam, fx.damage);
        if (fx.impactKind === 'dust' && fx.targetCategory === 'building') {
          this.addStructureDestructionEffect(fx.toX, fx.toY, fx.targetTeam, fx.targetKind);
        }
        this.attackEffects.splice(i, 1);
        continue;
      }
      if (fx.projectile) {
        const progress = fx.elapsedMs / fx.totalMs;
        const x = Phaser.Math.Linear(fx.fromX, fx.toX, progress);
        const y = Phaser.Math.Linear(fx.fromY, fx.toY, progress);
        if (!this.visualFog.isRevealed(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE))) {
          fx.projectile.setVisible(false);
          this.projectilePool.push(fx.projectile);
          this.attackEffects.splice(i, 1);
          continue;
        }
        fx.projectile.setPosition(x, y);
        fx.projectile.setRotation(Math.atan2(fx.toY - fx.fromY, fx.toX - fx.fromX));
        fx.projectile.setVisible(true);
      }
    }
  }

  /** One restrained destruction accent for buildings, distinct from unit death dust.
   * Respects existing world-FX priority limits and fog checks. */
  private addStructureDestructionEffect(x: number, y: number, team: Team, kind: UnitKind | BuildingKind): void {
    const isBarricade = kind === 'barricade';
    this.addWorldEffect('debris', x, y, team, 0x9b8569,
      FX_VISUALS.structureImpactDurationMs, 2, isBarricade ? 0.7 : 1.4);
    if (!isBarricade) {
      this.addWorldEffect('ring', x, y, team, 0xd7b789,
        FX_VISUALS.structureImpactDurationMs, 2, 1.3);
    }
  }

  private addWorldEffect(kind: WorldEffect['kind'], x: number, y: number,
    team: Team, color: number, totalMs: number, priority: 0 | 1 | 2 | 3 | 4 = 0, sizeScale = 1, value?: number): void {
    if (team === this.foe && !this.visualFog.isRevealed(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE))) return;
    if (this.worldEffects.length >= FX_LIMITS.activeWorldEffects) {
      let replaceAt = this.worldEffects.findIndex((effect) => effect.priority < priority);
      if (replaceAt < 0 && priority > 0) replaceAt = this.worldEffects.findIndex((effect) => effect.priority === priority);
      if (replaceAt < 0) return;
      const [removed] = this.worldEffects.splice(replaceAt, 1);
      if (removed?.sprite) this.releaseEffect(removed.sprite);
    }
    const key = kind === 'dust' ? 'tiny-dust' : '';
    const sprite = key && this.textures.exists(key) ? this.acquireEffect(key) : undefined;
    if (sprite) {
      sprite.setPosition(x, y).setDisplaySize(FX_VISUALS.dust.width * sizeScale, FX_VISUALS.dust.height * sizeScale);
    }
    this.worldEffects.push({ kind, x, y, team, color, elapsedMs: 0, totalMs, sprite, priority, sizeScale, value });
    // Combat accents ride along with the basic cues; each one respects the same limits and fog.
    if (kind === 'hit') this.addWorldEffect('burst', x, y, team, color, COMBAT_FX.burstMs, 3, sizeScale * 1.1);
    else if (kind === 'debris') this.addWorldEffect('chunks', x, y, team, color, COMBAT_FX.chunksMs, 1, sizeScale);
  }

  /** A small pixel number that floats up from a unit that was just hurt. */
  private addDamageNumber(x: number, y: number, team: Team, damage: number): void {
    if (!(damage > 0)) return;
    const color = team === this.side ? 0xff7a6b : 0xfff0b0;
    this.addWorldEffect('number', x, y - CELL_SIZE * 0.45, team, color, DAMAGE_NUMBER.durationMs, 2, 1, Math.round(damage));
  }

  /** Cloth and gear flying off a fallen unit, in its team colour. */
  private addFallenShards(x: number, y: number, team: Team, scale = 1): void {
    this.addWorldEffect('shards', x, y, team, teamShardColor(team), COMBAT_FX.shardsMs, 3, scale);
  }

  private installFxDebugPanel(): void {
    const panel = document.createElement('section');
    panel.setAttribute('aria-label', 'Teste de efeitos visuais');
    panel.dataset.fxDebug = 'true';
    Object.assign(panel.style, {
      position: 'fixed', right: '14px', top: '88px', zIndex: '1000', width: '226px',
      padding: '10px', border: '2px solid #c59a5b', borderRadius: '8px',
      background: 'rgba(18, 51, 57, .94)', color: '#fff1ce',
      font: 'bold 12px Arial, sans-serif', boxShadow: '0 4px 14px rgba(0,0,0,.35)',
    });
    const title = document.createElement('div');
    title.textContent = 'TESTE DE FEEDBACK VISUAL';
    title.style.marginBottom = '8px';
    panel.append(title);

    const grid = document.createElement('div');
    Object.assign(grid.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' });
    const anchor = this.simulation.entities.all().find((entity): entity is UnitEntity =>
      entity.category === 'unit' && entity.team === this.side) ?? this.simulation.entities.get(`${this.side}-base`);
    const x = ((anchor?.x ?? 24) + (anchor?.category === 'building' ? anchor.width / 2 : 0.5)) * CELL_SIZE;
    const y = ((anchor?.y ?? 100) + (anchor?.category === 'building' ? anchor.height / 2 : 0.5)) * CELL_SIZE;
    this.cameras.main.setZoom(Math.max(this.cameras.main.zoom, 1.35)).centerOn(x, y);
    const previewX = x + CELL_SIZE * 0.65;
    const previewY = y - CELL_SIZE * 0.35;
    const buttons: Array<{ label: string; color: string; run: () => void }> = [
      { label: 'Impacto', color: '#a94c43', run: () => {
        this.addWorldEffect('hit', previewX, previewY, this.side, 0xfff1cc, FX_VISUALS.hitDurationMs, 4, 1);
        this.addDamageNumber(previewX, previewY, this.side, 5);
      } },
      { label: 'Morte', color: '#6d6659', run: () => {
        this.addWorldEffect('dust', previewX, previewY, this.side, 0xd9c69a, FX_VISUALS.deathDurationMs, 3, 1.15);
        this.addFallenShards(previewX, previewY, this.side);
      } },
      { label: 'Destruição', color: '#806953', run: () => {
        this.addWorldEffect('dust', previewX, previewY, this.side, 0xd9c69a, FX_VISUALS.deathDurationMs, 3, 1.45);
        this.addStructureDestructionEffect(previewX, previewY, this.side, 'barracks');
      } },
      { label: 'Flecha', color: '#426f7d', run: () => {
        const fromX = previewX - CELL_SIZE * 2;
        const fromY = previewY;
        const toX = previewX + CELL_SIZE * 2;
        const projectile = this.acquireProjectile(
          this.textures.exists('tiny-arrowYellow') ? 'tiny-arrowYellow' : this.fallbackArrowKey());
        if (!projectile || this.attackEffects.length >= FX_LIMITS.activeAttackTrails) {
          if (projectile) this.projectilePool.push(projectile.setVisible(false));
          return;
        }
        this.attackEffects.push({ fromX, fromY, toX, toY: y, elapsedMs: 0,
          totalMs: FX_VISUALS.arrowMaxDurationMs, projectile, targetTeam: this.side, targetCategory: 'unit', targetKind: 'soldier', impactKind: 'hit', damage: 5 });
      } },
      { label: 'Construção', color: '#786140', run: () => this.addWorldEffect('dust', previewX, previewY, this.side, 0xcdbb91, FX_VISUALS.completionDurationMs, 3, 1) },
      { label: 'Madeira', color: '#786140', run: () => this.addWorldEffect('chips', previewX, previewY, this.side, 0xc89a67, FX_VISUALS.gatherIntervalMs, 1, 1) },
      { label: 'Ouro', color: '#786140', run: () => this.addWorldEffect('chips', previewX, previewY, this.side, 0xefce87, FX_VISUALS.gatherIntervalMs, 1, 1) },
      { label: 'Pedra', color: '#786140', run: () => this.addWorldEffect('chips', previewX, previewY, this.side, 0xb5bcc4, FX_VISUALS.gatherIntervalMs, 1, 1) },
      { label: 'Ordem', color: '#426f7d', run: () => this.addWorldEffect('ring', previewX, previewY, this.side, 0x55ff55, FX_VISUALS.orderDurationMs, 1) },
      { label: 'Limpar', color: '#554653', run: () => {
        for (const effect of this.worldEffects) if (effect.sprite) this.releaseEffect(effect.sprite);
        this.worldEffects.length = 0;
        for (const effect of this.attackEffects) if (effect.projectile) this.projectilePool.push(effect.projectile.setVisible(false));
        this.attackEffects.length = 0;
      } },
    ];
    for (const item of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.label;
      Object.assign(button.style, {
        minHeight: '28px', border: '1px solid #d4b06a', borderRadius: '4px',
        background: item.color, color: '#fff4d4', font: 'bold 12px Arial, sans-serif', cursor: 'pointer',
      });
      button.addEventListener('click', item.run, { signal: this.domListeners.signal });
      grid.append(button);
    }
    panel.append(grid);
    document.body.append(panel);
    this.events.once('shutdown', () => panel.remove());
  }

  private isWorldPointVisible(team: Team, x: number, y: number): boolean {
    return team === this.side || this.visualFog.isRevealed(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE));
  }

  private acquireEffect(key: string): Phaser.GameObjects.Image | undefined {
    const activeSprites = this.worldEffects.reduce((count, effect) => count + (effect.sprite ? 1 : 0), 0);
    if (this.effectPool.length === 0 && activeSprites >= FX_LIMITS.activeWorldEffects) return undefined;
    const sprite = this.effectPool.pop() ?? this.add.image(0, 0, key).setDepth(WORLD_LAYER_DEPTHS.worldEffects);
    if (sprite.texture.key !== key) sprite.setTexture(key);
    return sprite.setAlpha(1).setRotation(0).setVisible(true);
  }

  private releaseEffect(sprite: Phaser.GameObjects.Image): void {
    sprite.setVisible(false);
    this.effectPool.push(sprite);
  }

  /** Procedural arrow keeps archer FX readable without redistributing Tiny Swords. */
  private fallbackArrowKey(): string {
    const key = 'rts-fallback-arrow';
    if (!this.textures.exists(key)) {
      const graphic = this.add.graphics();
      graphic.fillStyle(0xe9d6a1, 1).fillRect(1, 3, 10, 2);
      graphic.fillTriangle(9, 0, 15, 4, 9, 7);
      graphic.generateTexture(key, 16, 8);
      graphic.destroy();
    }
    return key;
  }

  private acquireProjectile(key: string): Phaser.GameObjects.Image | null {
    const activeProjectiles = this.attackEffects.reduce((count, effect) => count + (effect.projectile ? 1 : 0), 0);
    if (activeProjectiles >= FX_LIMITS.activeProjectiles) return null;
    const sprite = this.projectilePool.pop() ?? this.add.image(0, 0, key).setDepth(WORLD_LAYER_DEPTHS.worldEffects);
    if (sprite.texture.key !== key) sprite.setTexture(key);
    return sprite.setAlpha(1).setRotation(0)
      .setDisplaySize(FX_VISUALS.projectile.width, FX_VISUALS.projectile.height).setVisible(true);
  }

  private addAmbientEffects(): void {
    const second = Math.floor(this.simulation.clock.ticks / TICKS_PER_SECOND);
    if (second <= this.lastAmbientSecond) return;
    this.lastAmbientSecond = second;
    let emitted = 0;
    for (const entity of this.simulation.entities.all()) {
      if (entity.category === 'unit' && entity.kind === 'worker') {
        const task = this.simulation.economy.taskFor(entity.id);
        if (task?.phase === 'working' || task?.phase === 'gathering') {
          if (emitted >= FX_LIMITS.ambientEffectsPerSecond) break;
          const position = task.source;
          const offset = ((second + entity.id.length) % 3 - 1) * 3;
          const color = task.kind === 'mine' ? 0xefce87 : task.resourceKind === 'stone' ? 0xb5bcc4 : 0xc89a67;
          this.addWorldEffect('chips', (position[0] + 0.5) * CELL_SIZE + offset,
            (position[1] + 0.5) * CELL_SIZE - 3, entity.team, color,
            FX_VISUALS.gatherIntervalMs, 1, 0.8);
          emitted += 1;
        }
      } else if (entity.category === 'building' && entity.underConstruction) {
        if (emitted >= FX_LIMITS.ambientEffectsPerSecond) break;
        this.addWorldEffect('dust', (entity.x + entity.width - 0.3) * CELL_SIZE,
          (entity.y + entity.height - 0.25) * CELL_SIZE, this.asTeam(entity.team), 0xcdbb91,
          FX_VISUALS.constructionIntervalMs, 1, entity.kind === 'barricade' ? 0.6 : 0.85);
        emitted += 1;
      } else if (entity.category === 'building' && this.simulation.construction.isBeingRepaired(entity.id)) {
        if (emitted >= FX_LIMITS.ambientEffectsPerSecond) break;
        this.addWorldEffect('spark', (entity.x + entity.width / 2) * CELL_SIZE,
          (entity.y + entity.height / 2) * CELL_SIZE, this.asTeam(entity.team), 0x52c41a, 400);
        emitted += 1;
      }
    }
  }

  private updateWorldEffects(delta: number): void {
    this.worldGraphics.clear();
    for (let index = this.worldEffects.length - 1; index >= 0; index -= 1) {
      const effect = this.worldEffects[index];
      effect.elapsedMs += delta;
      if (effect.elapsedMs >= effect.totalMs) {
        if (effect.sprite) this.releaseEffect(effect.sprite);
        this.worldEffects.splice(index, 1);
        continue;
      }
      if (effect.team === this.foe && !this.isWorldPointVisible(effect.team, effect.x, effect.y)) {
        if (effect.sprite) this.releaseEffect(effect.sprite);
        this.worldEffects.splice(index, 1);
        continue;
      }
      const progress = effect.elapsedMs / effect.totalMs;
      const alpha = 1 - progress;
      if (effect.sprite) {
        effect.sprite.setFrame(Math.min(7, Math.floor(progress * 8)));
        effect.sprite.setAlpha(alpha).setVisible(true);
      } else if (effect.kind === 'ring') {
        this.worldGraphics.lineStyle(FX_VISUALS.worldRingLineWidth, effect.color, alpha);
        this.worldGraphics.strokeCircle(effect.x, effect.y,
          FX_VISUALS.worldRingStartRadius + progress * FX_VISUALS.worldRingGrowth);
      } else if (effect.kind === 'spark') {
        this.worldGraphics.lineStyle(FX_VISUALS.sparkLineWidth, effect.color, alpha);
        this.worldGraphics.lineBetween(effect.x - FX_VISUALS.sparkHalfLength, effect.y,
          effect.x + FX_VISUALS.sparkHalfLength, effect.y);
        this.worldGraphics.lineBetween(effect.x, effect.y - FX_VISUALS.sparkHalfLength,
          effect.x, effect.y + FX_VISUALS.sparkHalfLength);
      } else if (effect.kind === 'hit') {
        const radius = FX_VISUALS.hitMarkerRadius * effect.sizeScale;
        this.worldGraphics.fillStyle(effect.color, alpha);
        this.worldGraphics.fillRect(effect.x - radius, effect.y - 1.25, radius * 2, 2.5);
        this.worldGraphics.fillRect(effect.x - 1.25, effect.y - radius, 2.5, radius * 2);
        this.worldGraphics.lineStyle(1.25, effect.color, alpha * 0.75);
        this.worldGraphics.strokeCircle(effect.x, effect.y,
          radius * 0.8 + progress * FX_VISUALS.hitMarkerRingGrowth);
        this.worldGraphics.fillStyle(0xfff9e5, alpha * 0.9).fillCircle(effect.x, effect.y, 1.25 * effect.sizeScale);
      } else if (effect.kind === 'debris' || effect.kind === 'chips') {
        const half = (effect.kind === 'debris' ? 4 : 2.5) * effect.sizeScale;
        this.worldGraphics.lineStyle(1.5, effect.color, alpha);
        this.worldGraphics.lineBetween(effect.x - half, effect.y + half * 0.35, effect.x - half * 0.25, effect.y - half * 0.5);
        this.worldGraphics.lineBetween(effect.x + half * 0.2, effect.y + half * 0.4, effect.x + half, effect.y - half * 0.2);
        if (effect.kind === 'debris') this.worldGraphics.lineBetween(effect.x - half * 0.1, effect.y - half, effect.x + half * 0.25, effect.y - half * 0.35);
      } else if (effect.kind === 'number') {
        const { pixels } = numberLayout(effect.value ?? 0);
        const motion = numberMotion(progress);
        const unit = DAMAGE_NUMBER.pixel;
        const baseY = effect.y - motion.rise;
        // Dark outline first (four shifted copies), then the digits, so it reads on any terrain.
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          this.worldGraphics.fillStyle(0x161c2e, motion.alpha * 0.9);
          for (const px of pixels) this.worldGraphics.fillRect(effect.x + px.x * unit + dx, baseY + px.y * unit + dy, unit, unit);
        }
        this.worldGraphics.fillStyle(effect.color, motion.alpha);
        for (const px of pixels) this.worldGraphics.fillRect(effect.x + px.x * unit, baseY + px.y * unit, unit, unit);
      } else if (effect.kind === 'burst' || effect.kind === 'shards' || effect.kind === 'chunks') {
        const seed = seedFor(effect.x, effect.y);
        const base = effect.kind === 'burst' ? 0xffc94d : effect.kind === 'chunks' ? shade(effect.color, 0.62) : effect.color;
        for (const [i, p] of particles(effect.kind, seed, progress, effect.sizeScale).entries()) {
          const color = p.bright ? 0xfff6dc : effect.kind === 'burst' ? base : i % 2 ? shade(base, 0.72) : base;
          const half = p.size / 2;
          this.worldGraphics.fillStyle(0x161c2e, p.alpha * 0.55)
            .fillRect(effect.x + p.x - half - 0.5, effect.y + p.y - half - 0.5, p.size + 1, p.size + 1);
          this.worldGraphics.fillStyle(color, p.alpha)
            .fillRect(effect.x + p.x - half, effect.y + p.y - half, p.size, p.size);
        }
      } else {
        this.worldGraphics.fillStyle(effect.color, alpha * 0.45);
        this.worldGraphics.fillCircle(effect.x, effect.y,
          FX_VISUALS.sparkRadius + progress * FX_VISUALS.sparkGrowth);
      }
    }
  }

  /** Feeds the first-steps card from the running match, a couple of times per second. */
  private refreshFirstSteps(): void {
    if (!this.firstSteps || this.time.now < this.firstStepsNextAt) return;
    this.firstStepsNextAt = this.time.now + 400;
    if (this.selection.selectedEntities.some((entity) => entity.team === this.side && entity.category === 'unit' && entity.kind === 'worker')) {
      this.everSelectedWorker = true;
    }
    const own = this.simulation.stats.snapshot()[this.side];
    this.firstSteps.update({
      everSelectedWorker: this.everSelectedWorker,
      coinsCollected: own.coinsCollected,
      woodCollected: own.woodCollected,
      ownBuildings: this.simulation.entities.all().filter((entity) => entity.team === this.side && entity.category === 'building'
        && entity.kind !== 'base' && entity.kind !== 'village').length,
      troopsProduced: own.troopsProduced,
      troopsKilled: own.troopsKilled,
    });
  }

  private updateMotion(delta: number): void {
    for (const [unitId, track] of this.motionTracks) {
      track.elapsedMs += delta;
      const segments = track.path.length - 1;
      const progress = Math.min(segments, track.elapsedMs / track.durationMs * segments);
      const segment = Math.min(segments - 1, Math.floor(progress));
      const fraction = Math.min(1, progress - segment);
      const from = track.path[segment];
      const to = track.path[segment + 1];
      this.displayPositions.set(unitId, {
        x: Phaser.Math.Linear(from[0], to[0], fraction),
        y: Phaser.Math.Linear(from[1], to[1], fraction),
      });
      if (track.elapsedMs >= track.durationMs + STEP_POSE_GRACE_MS) this.motionTracks.delete(unitId);
    }
  }

  private drawFog(): void {
    let visibleCount = 0;
    let exploredCount = 0;
    const pixels = this.fogPixels;
    // Desaturada e translúcida: a névoa cobre o terreno sem virar um bloco preto.
    const FOG_PIXEL = ((Math.round(0.74 * 255) << 24) | (0x5c << 16) | (0x50 << 8) | 0x24) >>> 0;
    let ptr = 0;
    for (let y = 0; y < this.map.height; y += 1) {
      for (let x = 0; x < this.map.width; x += 1, ptr += 1) {
        const state = this.visualFog.rawState(x, y);
        if (state === 2) visibleCount += 1;
        else if (state === 1) exploredCount += 1;
        pixels[ptr] = state === 0 ? FOG_PIXEL : 0;
      }
    }
    this.fogTexture.getContext().putImageData(this.fogImageData, 0, 0);
    this.fogTexture.refresh();
    if (visibleCount !== this.lastVisibleCount || exploredCount !== this.lastExploredCount) {
      this.lastVisibleCount = visibleCount;
      this.lastExploredCount = exploredCount;
      const root = document.querySelector('#game');
      root?.setAttribute('data-visible-cells', String(visibleCount));
      root?.setAttribute('data-explored-cells', String(exploredCount));
      const fogStatus = document.querySelector('#fog-status');
      if (fogStatus) fogStatus.textContent = `Visíveis: ${visibleCount} · exploradas: ${exploredCount}`;
    }
  }

  private drawSelectionBox(x1: number, y1: number, x2: number, y2: number): void {
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    this.selectionBoxGraphics.clear();
    this.selectionBoxGraphics.fillStyle(0xeccf74, 0.12).fillRect(x, y, width, height);
    this.selectionBoxGraphics.lineStyle(1, 0xeccf74, 1).strokeRect(x, y, width, height);
  }

  private drawSelectionVisuals(): void {
    this.selectionGraphics.clear();
    const selected = this.selection.selectedEntities;
    for (const unit of this.selectedOwnCivilians()) {
      if (!unit.safePoint) continue;
      const cx = (unit.safePoint[0] + 0.5) * CELL_SIZE;
      const cy = (unit.safePoint[1] + 0.5) * CELL_SIZE;
      const r = CELL_SIZE * 0.4;
      this.selectionGraphics.lineStyle(2, 0x38bdf8, 0.9).strokeCircle(cx, cy, r);
      this.selectionGraphics.fillStyle(0x38bdf8, 0.35).fillCircle(cx, cy, r * 0.5);
    }
    const selectedUnits = selected.filter((e): e is UnitEntity => e.category === 'unit' && e.team === this.side);
    if (this.selectedPlatoon(selectedUnits)?.mode === 'defense') {
      const base = this.simulation.entities.get(`${this.side}-base`);
      if (base && base.category === 'building') {
        const cx = (base.x + (base.width - 1) / 2 + 0.5) * CELL_SIZE;
        const cy = (base.y + (base.height - 1) / 2 + 0.5) * CELL_SIZE;
        this.selectionGraphics.fillStyle(0x4f9dd8, 0.1).fillCircle(cx, cy, PLATOON.defenseRadius * CELL_SIZE);
        this.selectionGraphics.lineStyle(2, 0x4f9dd8, 0.8).strokeCircle(cx, cy, PLATOON.defenseRadius * CELL_SIZE);
      }
    }
    for (const entity of selected) {
      const position = entity.category === 'unit' ? this.displayPositions.get(entity.id) ?? entity : entity;
      const width = entity.category === 'unit' ? UNIT_VISUALS[entity.kind].visibleWidth : BUILDING_VISUALS[entity.kind].visibleWidth;
      const height = entity.category === 'unit' ? UNIT_VISUALS[entity.kind].visibleHeight : BUILDING_VISUALS[entity.kind].visibleHeight;
      const footX = entity.category === 'unit'
        ? (position.x + 0.5) * CELL_SIZE
        : (entity.x + entity.width / 2) * CELL_SIZE;
      const footY = entity.category === 'unit'
        ? (position.y + 1) * CELL_SIZE
        : (entity.y + entity.height) * CELL_SIZE;
      this.selectionGraphics.lineStyle(2, 0xffdf70, 1).strokeRect(
        footX - width / 2 - WORLD_VISUAL_METRICS.unitSelectionPadding,
        footY - height - WORLD_VISUAL_METRICS.unitSelectionPadding,
        width + WORLD_VISUAL_METRICS.unitSelectionPadding * 2,
        height + WORLD_VISUAL_METRICS.unitSelectionPadding * 2,
      );
      if (entity.category === 'building') {
        const centerX = (entity.x + entity.width / 2) * CELL_SIZE;
        const centerY = (entity.y + entity.height / 2) * CELL_SIZE;
        if (entity.kind === 'tower') {
          const halfSpan = buildingSight(this.simulation.races[this.side], 9);
          const span = entity.width + halfSpan * 2;
          const minX = entity.x - halfSpan;
          const minY = entity.y - halfSpan;
          this.selectionGraphics.lineStyle(1.5, 0x38bdf8, 0.6);
          this.selectionGraphics.strokeRect(
            minX * CELL_SIZE, minY * CELL_SIZE,
            span * CELL_SIZE, span * CELL_SIZE,
          );
          this.selectionGraphics.fillStyle(0x38bdf8, 0.05);
          this.selectionGraphics.fillRect(
            minX * CELL_SIZE, minY * CELL_SIZE,
            span * CELL_SIZE, span * CELL_SIZE,
          );
        } else {
          const radius = buildingSight(this.simulation.races[this.side], BALANCE.buildings[entity.kind].vision);
          this.selectionGraphics.lineStyle(1.5, 0x9bdbff, 0.35);
          this.selectionGraphics.strokeCircle(centerX, centerY, radius * CELL_SIZE);
        }
        if (entity.kind === 'base') {
          this.selectionGraphics.lineStyle(1.5, 0x6da2b5, 0.3);
          this.selectionGraphics.strokeCircle(centerX, centerY, BALANCE.construction.maxDistanceFromBase * CELL_SIZE);
        }
        if (entity.rallyPoint) {
          const [rx, ry] = entity.rallyPoint;
          const targetPxX = (rx + 0.5) * CELL_SIZE;
          const targetPxY = (ry + 0.5) * CELL_SIZE;
          this.selectionGraphics.lineStyle(1.5, 0xfacc15, 0.85);
          this.drawDashedLine(this.selectionGraphics, centerX, centerY, targetPxX, targetPxY, 6, 4);

          this.selectionGraphics.fillStyle(0xfacc15, 0.9);
          this.selectionGraphics.fillCircle(targetPxX, targetPxY, 4);
          this.selectionGraphics.lineStyle(2, 0xeab308, 1);
          this.selectionGraphics.strokeCircle(targetPxX, targetPxY, 7);

          this.selectionGraphics.lineStyle(2, 0xffffff, 0.95);
          this.selectionGraphics.lineBetween(targetPxX, targetPxY, targetPxX, targetPxY - 14);
          this.selectionGraphics.fillStyle(0xfacc15, 0.95);
          this.selectionGraphics.fillTriangle(
            targetPxX, targetPxY - 14,
            targetPxX + 10, targetPxY - 10,
            targetPxX, targetPxY - 6,
          );
        }
        if (entity.category === 'building' && entity.garrison && entity.team === this.side) {
          this.selectionGraphics.lineStyle(1.5, 0xfacc15, 0.55);
          this.selectionGraphics.strokeCircle((entity.x + entity.width / 2) * CELL_SIZE,
            (entity.y + entity.height / 2) * CELL_SIZE, (TOWER_GARRISON.range + 0.5) * CELL_SIZE);
        }
      } else if (entity.category === 'unit') {
        const radius = entity.vision;
        const centerX = (position.x + 0.5) * CELL_SIZE;
        const centerY = (position.y + 0.5) * CELL_SIZE;
        this.selectionGraphics.lineStyle(1.5, 0x9bdbff, 0.35);
        this.selectionGraphics.strokeCircle(centerX, centerY, radius * CELL_SIZE);
        if (entity.kind === 'shieldbearer') {
          // The simulation measures the taunt from cell center to cell center.
          const taunt = BALANCE.units.shieldbearer.tauntRadius * CELL_SIZE;
          this.selectionGraphics.fillStyle(TAUNT_COLOR, 0.1).fillCircle(centerX, centerY, taunt);
          this.selectionGraphics.lineStyle(1.5, TAUNT_COLOR, 0.95).strokeCircle(centerX, centerY, taunt);
        }
      }
    }
    const root = document.querySelector('#game');
    root?.setAttribute('data-selected-ids', this.selection.selectedIds.join(','));
    const first = selected[0];
    const visual = first?.category === 'unit' ? this.displayPositions.get(first.id) ?? first : null;
    if (visual) root?.setAttribute('data-selected-visual-x', visual.x.toFixed(2));
    else root?.removeAttribute('data-selected-visual-x');
  }

  private refreshSelectionDOM(): void {
    const selected = this.selection.selectedEntities;
    const root = document.querySelector('#game');
    root?.setAttribute('data-selected-ids', this.selection.selectedIds.join(','));
    const first = selected[0];
    const hud = document.querySelector<HTMLElement>('#bottom-command-hud');
    const selectionPanel = document.querySelector<HTMLElement>('#selection-panel');
    const count = document.querySelector<HTMLElement>('#selection-count');
    const details = document.querySelector('#selection-details');
    const actionPanel = document.querySelector<HTMLElement>('#action-panel');
    const actionPlaceholder = document.querySelector<HTMLElement>('#action-placeholder');
    const grouped = new Map<string, number>();
    for (const entity of selected) grouped.set(entity.kind, (grouped.get(entity.kind) ?? 0) + 1);
    hud?.setAttribute('data-state', selected.length > 0 ? 'selected' : 'empty');
    selectionPanel?.removeAttribute('hidden');
    const groupSummary = [...grouped].map(([kind, amount]) => `${LABELS[kind]} ×${amount}`).join(' · ');
    if (count) {
      count.textContent = selected.length === 0 ? 'Nenhuma seleção'
        : selected.length === 1 ? LABELS[first.kind]
          : grouped.size === 1 ? groupSummary : `${selected.length} unidades`;
      count.removeAttribute('data-tooltip-title');
      count.removeAttribute('data-tooltip-description');
      if (selected.length === 1) {
        count.dataset.tooltipTitle = LABELS[first.kind];
        count.dataset.tooltipDescription = first.category === 'unit'
          ? (() => {
            const stats = BALANCE.units[first.kind];
            return `Vida ${Math.round(first.hp)}/${first.maxHp}; dano ${stats.damage}; alcance ${stats.range}; movimento ${stats.movement} casas/s; visão ${stats.vision}.`;
          })()
          : (() => {
            const stats = BALANCE.buildings[first.kind];
            const rally = first.rallyPoint ? ` Ponto de reunião: ${first.rallyPoint[0]}, ${first.rallyPoint[1]}.` : '';
            const queue = this.simulation.production.queueFor(first.id);
            const queueStatus = queue.length > 0 ? ` Fila: ${queue.map((item) => LABELS[item.unitKind]).join(', ')}.` : '';
            const vision = first.kind === 'tower' ? `${BALANCE.buildings.tower.vision} casas e detecção de batedores` : `${stats.vision} casas`;
            return `Vida ${Math.round(first.hp)}/${first.maxHp}; visão ${vision}.${rally}${queueStatus}`;
          })();
      }
    }
    if (details) {
      if (selected.length > 1) details.textContent = grouped.size > 1 ? groupSummary : '';
      else if (first) {
        const health = `HP ${Math.round(first.hp)}/${first.maxHp}`;
        if (first.category === 'unit') {
          const task = this.simulation.economy.taskFor(first.id);
          const buildTask = this.simulation.construction.taskFor(first.id);
          const target = this.simulation.combat.manualTargetFor(first.id);
          const engagement = this.simulation.engagements.statusFor(first.id);
          const reaction = this.simulation.stances.statusFor(first.id);
          const state = this.simulation.garrisons.isHeadingTo(first.id) ? 'Indo para a torre'
            : this.simulation.tauntHolding(first) ? 'Provocado pelo escudeiro'
            : reaction ? (reaction.targetId ? 'Em combate' : 'Voltando à posição')
            : engagement || target ? 'Em combate'
            : buildTask ? 'Construindo'
              : task ? task.kind === 'mine' ? 'Minerando ouro' : `Coletando ${task.resourceKind === 'stone' ? 'pedra' : 'madeira'}`
                : first.moveTarget ? 'Movendo' : 'Parado';
          const stance = first.team === this.side ? ` · ${STANCES.find((item) => item.stance === first.stance)?.name}` : '';
          details.textContent = `${health} · ${state}${stance}${this.abilityStatus(first)}`;
        } else {
          const build = first.underConstruction
            ? ` · ${Math.round(first.buildProgressTicks / Math.max(1, first.buildTotalTicks) * 100)}% concluída`
            : '';
          const garrison = first.kind !== 'tower' || first.underConstruction || first.team !== this.side ? ''
            : first.garrison
              ? ` · Arqueiro na torre (alcance ${TOWER_GARRISON.range}, dano ${TOWER_GARRISON.damage})`
              : ' · Sem arqueiro: selecione um e clique na torre com o botão direito';
          details.textContent = `${health}${build}${garrison}`;
        }
      } else details.textContent = 'Selecione uma unidade ou estrutura para ver seus detalhes.';
    }

    this.refreshSelectionVisual(selected, grouped);
    this.refreshPortrait(first);

    const status = document.querySelector('#selection-status');
    if (status) {
      status.replaceChildren();
      const add = (label: string, value: string) => {
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        status.append(dt, dd);
      };
      if (first && selected.length > 0) {
        const military = selected.filter((entity): entity is UnitEntity => entity.category === 'unit' && entity.team === this.side && isMilitaryKind(entity.kind));
        const formation = military.length >= 2
          ? this.selection.formation
          : selected.length === 1 && first.category === 'unit' && isMilitaryKind(first.kind)
            ? this.simulation.formations.getFormationForUnit(first.id)?.type
            : undefined;
        if (formation) {
          const names: Record<FormationType, string> = { line: 'Linha', wedge: 'Cunha', block: 'Bloco', 'double-rank': 'Duas fileiras' };
          add('Formação', names[formation]);
        }
      }
    }

    const actionBar = document.querySelector('#action-bar');
    if (actionBar) {
      let targetMode = 'none';
      const ownBuildingsSelected = selected.filter((ent): ent is BuildingEntity => ent.category === 'building' && ent.team === this.side);
      const ownBuilders = selected.filter((ent): ent is UnitEntity => ent.category === 'unit' && ent.kind === 'builder' && ent.team === this.side);
      const ownWorkers = selected.filter((ent): ent is UnitEntity => ent.category === 'unit' && ent.kind === 'worker' && ent.team === this.side);
      const ownUnits = selected.filter((ent): ent is UnitEntity => ent.category === 'unit' && ent.team === this.side);

      if (ownBuildingsSelected.length > 0) {
        const building = ownBuildingsSelected[0];
        const rallyKey = building.rallyPoint ? `${building.rallyPoint[0]},${building.rallyPoint[1]}` : 'none';
        const rallyModeKey = this.rallyPlacementMode && this.rallyBuildingId === building.id ? 'active' : 'idle';
        const garrisonKey = building.garrison ? ':manned' : '';
        const village = building.kind === 'village' ? this.simulation.villages.stateOf(building.id) : undefined;
        targetMode = village
          ? `village:${building.id}:${village.pending ? 'pending' : village.choice ?? 'none'}:${this.villageWorksKey(building.id)}:${rallyKey}:${rallyModeKey}`
          : `${building.kind}:${building.id}:${building.underConstruction ? 'building' : 'ready'}:${rallyKey}:${rallyModeKey}${garrisonKey}`;
      } else if (ownUnits.some((u) => isMilitaryKind(u.kind))) {
        const militaryCount = ownUnits.filter((u) => isMilitaryKind(u.kind)).length;
        targetMode = `units:${ownUnits.length}:${militaryCount}:${this.attackMoveMode ? 'on' : 'off'}:${this.selection.formation ?? 'none'}:${sharedStance(ownUnits) ?? 'mixed'}:${this.platoonKey(ownUnits)}`;
      } else if (ownBuilders.length > 0) {
        targetMode = `builder:${ownBuilders[0].id}:${this.safePointPlacementMode ? 'sp' : 'nosp'}:${this.attackMoveMode ? 'on' : 'off'}:${sharedStance(ownUnits) ?? 'mixed'}`;
      } else if (ownWorkers.length > 0) {
        targetMode = `worker:${ownWorkers[0].id}:${this.safePointPlacementMode ? 'sp' : 'nosp'}:${this.attackMoveMode ? 'on' : 'off'}:${sharedStance(ownUnits) ?? 'mixed'}`;
      } else if (ownUnits.length > 0) {
        const militaryCount = ownUnits.filter((u) => isMilitaryKind(u.kind)).length;
        targetMode = `units:${ownUnits.length}:${militaryCount}:${this.attackMoveMode ? 'on' : 'off'}:${this.selection.formation ?? 'none'}:${sharedStance(ownUnits) ?? 'mixed'}:${this.platoonKey(ownUnits)}`;
      }

      if (actionPanel) actionPanel.hidden = false;
      if (actionPlaceholder) {
        actionPlaceholder.hidden = targetMode !== 'none';
        actionPlaceholder.textContent = selected.length === 0
          ? 'Selecione uma unidade ou estrutura para ver os comandos disponíveis.'
          : 'Esta seleção não possui comandos disponíveis.';
      }

      if (this.currentActionBarMode !== targetMode) {
        this.currentActionBarMode = targetMode;
        if (targetMode === 'none') {
          actionBar.setAttribute('hidden', '');
          actionBar.innerHTML = '';
        } else if (targetMode.startsWith('builder:') || targetMode.startsWith('worker:')) {
          if (actionPanel) actionPanel.hidden = false;
          actionBar.removeAttribute('hidden');
          actionBar.innerHTML = `
            <section class="ab-group ab-orders"><div class="ab-row">
              <button id="btn-attack-move" type="button" class="btn-attack-move ${this.attackMoveMode ? 'active' : ''}">${actionLabel('sword', '⚔', 'Atacar e mover')}</button>
              ${stanceButtons(sharedStance(ownUnits))}
            </div></section>
            <section class="ab-group ab-safe"><div class="action-bar-header">Safe point</div><div class="ab-row">
              <button id="btn-set-safe-point" type="button" aria-label="Definir safe point" class="btn-set-rally ${this.safePointPlacementMode ? 'active' : ''}">${actionLabel('rally', '⚑', 'Definir')}</button>
              <button id="btn-retreat-safe-point" type="button" aria-label="Recuar para o safe point">${actionLabel('rally', '↩', 'Recuar')}</button>
            </div></section>
            <p class="action-hint-line">Para construir, clique na base.</p>
          `;
          document.querySelector('#btn-attack-move')?.addEventListener('click', () => {
            this.soundSystem.play('click');
            this.toggleAttackMoveMode();
          }, { signal: this.domListeners.signal });
          document.querySelector('#btn-set-safe-point')?.addEventListener('click', () => {
            this.soundSystem.play('click');
            this.toggleSafePointMode();
          }, { signal: this.domListeners.signal });
          document.querySelector('#btn-retreat-safe-point')?.addEventListener('click', () => {
            this.soundSystem.play('click');
            this.retreatSelectionToSafePoint();
          }, { signal: this.domListeners.signal });
          this.bindStanceButtons();
        } else if (targetMode.startsWith('units:')) {
          const militaryCount = ownUnits.filter((u) => isMilitaryKind(u.kind)).length;
          const currentFmt = this.selection.formation;
          if (actionPanel) actionPanel.hidden = false;
          actionBar.removeAttribute('hidden');
          actionBar.innerHTML = `
            <section class="ab-group ab-orders"><div class="ab-row">
              <button id="btn-attack-move" type="button" class="btn-attack-move ${this.attackMoveMode ? 'active' : ''}">${actionLabel('sword', '⚔', 'Atacar e mover')}</button>
              ${stanceButtons(sharedStance(ownUnits))}
            </div></section>
            ${this.platoonPanelHtml(ownUnits)}
            ${militaryCount >= 2 ? `
              <section class="ab-group ab-formation"><div class="action-bar-header">Formação</div>
              <div class="formation-buttons">
                <button id="btn-formation-none" type="button" class="btn-formation btn-formation-none ${currentFmt === null ? 'active' : ''}"><span class="fmt-art fmt-none" aria-hidden="true"></span><span class="act-name">Livre</span></button>
                <button id="btn-formation-line" type="button" class="btn-formation ${currentFmt === 'line' ? 'active' : ''}"><span class="fmt-art fmt-line" aria-hidden="true"></span><span class="act-name">Linha</span></button>
                <button id="btn-formation-wedge" type="button" class="btn-formation ${currentFmt === 'wedge' ? 'active' : ''}"><span class="fmt-art fmt-wedge" aria-hidden="true"></span><span class="act-name">Cunha</span></button>
                <button id="btn-formation-block" type="button" class="btn-formation ${currentFmt === 'block' ? 'active' : ''}"><span class="fmt-art fmt-block" aria-hidden="true"></span><span class="act-name">Bloco</span></button>
                <button id="btn-formation-double-rank" type="button" class="btn-formation ${currentFmt === 'double-rank' ? 'active' : ''}"><span class="fmt-art fmt-double-rank" aria-hidden="true"></span><span class="act-name">2 fileiras</span></button>
              </div></section>
            ` : ''}
          `;
          document.querySelector('#btn-attack-move')?.addEventListener('click', () => {
            this.soundSystem.play('click');
            this.toggleAttackMoveMode();
          }, { signal: this.domListeners.signal });
          this.bindStanceButtons();
          this.bindPlatoonControls(ownUnits);
          if (militaryCount >= 2) {
            document.querySelector('#btn-formation-none')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              this.selection.setFormation(null);
              this.send({ type: 'release-formation', team: this.side, unitIds: [...this.selection.selectedIds] });
              this.formationPreviewGraphics.clear();
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = 'Modo Livre selecionado (sem formação). Movimentação e ataque livres.';
              this.refreshSelection();
            }, { signal: this.domListeners.signal });
            const bindFormation = (id: string, fmt: FormationType, label: string) => {
              document.querySelector(id)?.addEventListener('click', () => {
                this.soundSystem.play('click');
                this.selection.setFormation(fmt);
                const fb = document.querySelector('#command-feedback');
                if (fb) fb.textContent = `Formação ${label} selecionada. Clique com o botão direito para movimentar.`;
                this.refreshSelection();
              }, { signal: this.domListeners.signal });
            };
            bindFormation('#btn-formation-line', 'line', 'Linha');
            bindFormation('#btn-formation-wedge', 'wedge', 'Cunha');
            bindFormation('#btn-formation-block', 'block', 'Bloco');
            bindFormation('#btn-formation-double-rank', 'double-rank', 'Duas Fileiras');
          }
        } else if (targetMode.startsWith('base:')) {
          actionBar.removeAttribute('hidden');
          actionBar.innerHTML = '';
          this.addCentralBuildControls(actionBar);
        } else if (targetMode.startsWith('house:')) {
          const house = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.kind === 'house' && e.team === this.side) ?? selected[0]) as BuildingEntity;
          actionBar.removeAttribute('hidden');
          if (house.underConstruction) {
            actionBar.setAttribute('hidden', '');
            actionBar.innerHTML = '';
          } else {
            actionBar.innerHTML = `
              <div class="action-bar-header">Treinar</div>
              <button id="btn-produce-worker" type="button">${actionLabel('blue-worker', '⛏', 'Operário')}</button>
              <button id="btn-produce-builder" type="button">${actionLabel('blue-builder', '⚒', 'Construtor')}</button>
              <div class="secondary-actions">
                <button id="btn-set-rally" type="button" aria-label="Definir ponto de reunião" class="btn-set-rally ${this.rallyPlacementMode && this.rallyBuildingId === house.id ? 'active' : ''}">${actionLabel('rally', '⚑', 'Reunião')}</button>
                ${house.rallyPoint ? `<button id="btn-clear-rally" type="button" aria-label="Remover ponto de reunião" class="btn-clear-rally">${actionLabel('clear', '×', 'Remover')}</button>` : ''}
              </div>
              <div id="queue-info-label" class="queue-info"></div>
            `;
            document.querySelector('#btn-produce-worker')?.addEventListener('click', () => {
              const res = this.send({ type: 'produce', team: this.side, buildingId: house.id, unitKind: 'worker' });
              if (res.accepted) this.soundSystem.play('order');
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? 'Operário adicionado à fila de produção.' : `Produção indisponível: ${rejection(res.reason)}.`;
              this.refreshSelection();
              this.refreshTeamStatus();
            }, { signal: this.domListeners.signal });
            document.querySelector('#btn-produce-builder')?.addEventListener('click', () => {
              const res = this.send({ type: 'produce', team: this.side, buildingId: house.id, unitKind: 'builder' });
              if (res.accepted) this.soundSystem.play('order');
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? 'Construtor adicionado à fila de produção.' : `Produção indisponível: ${rejection(res.reason)}.`;
              this.refreshSelection();
              this.refreshTeamStatus();
            }, { signal: this.domListeners.signal });
            document.querySelector('#btn-set-rally')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              this.toggleRallyPlacementMode(house.id);
            }, { signal: this.domListeners.signal });
            document.querySelector('#btn-clear-rally')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              const res = this.send({ type: 'set-rally-point', team: this.side, buildingId: house.id, point: null });
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? 'Ponto de reunião removido.' : 'Erro ao remover ponto de reunião.';
              this.refreshSelection();
            }, { signal: this.domListeners.signal });
          }
        } else if (/^(barracks|archery|stable):/.test(targetMode)) {
          const barracks = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.team === this.side) ?? selected[0]) as BuildingEntity;
          actionBar.removeAttribute('hidden');
          if (barracks.underConstruction || (barracks.outpost && this.simulation.upgrades.isIdle(barracks))) {
            actionBar.setAttribute('hidden', '');
            actionBar.innerHTML = '';
          } else {
            // A village's barracks trains every troop; the base's buildings train their own.
            const trains = (kind: UnitKind) => barracks.outpost !== undefined || buildingTrains(barracks.kind, kind);
            actionBar.innerHTML = `
              <div class="action-bar-header">Treinar</div>
              ${trains('soldier') ? `<button id="btn-produce-soldier" type="button">${actionLabel('blue-soldier', '⚔', 'Soldado')}</button>` : ''}
              ${trains('archer') ? `<button id="btn-produce-archer" type="button">${actionLabel('blue-archer', '➶', 'Arqueiro')}</button>` : ''}
              ${trains('shieldbearer') ? `<button id="btn-produce-shieldbearer" type="button">${actionLabel('blue-shieldbearer', '🛡', 'Escudeiro')}</button>` : ''}
              ${trains('scout') ? `<button id="btn-produce-scout" type="button">${actionLabel('blue-scout', '◉', 'Batedor')}</button>` : ''}
              ${trains('knight') ? `<button id="btn-produce-knight" type="button">${actionLabel('blue-knight', '♞', 'Cavaleiro')}</button>` : ''}
              ${barracks.kind === 'barracks' ? this.uniqueUnitButton() : ''}
              <div class="secondary-actions">
                <button id="btn-set-rally" type="button" aria-label="Definir ponto de reunião" class="btn-set-rally ${this.rallyPlacementMode && this.rallyBuildingId === barracks.id ? 'active' : ''}">${actionLabel('rally', '⚑', 'Reunião')}</button>
                ${barracks.rallyPoint ? `<button id="btn-clear-rally" type="button" aria-label="Remover ponto de reunião" class="btn-clear-rally">${actionLabel('clear', '×', 'Remover')}</button>` : ''}
              </div>
              <div id="queue-info-label" class="queue-info"></div>
            `;
            const bindProduce = (id: string, kind: UnitKind) => {
              document.querySelector(id)?.addEventListener('click', () => {
                const res = this.send({ type: 'produce', team: this.side, buildingId: barracks.id, unitKind: kind });
                if (res.accepted) this.soundSystem.play('order');
                const fb = document.querySelector('#command-feedback');
                if (fb) fb.textContent = res.accepted ? `${LABELS[kind]} adicionado à fila de produção.` : `Produção indisponível: ${rejection(res.reason)}.`;
                this.refreshSelection();
                this.refreshTeamStatus();
              }, { signal: this.domListeners.signal });
            };
            bindProduce('#btn-produce-soldier', 'soldier');
            bindProduce('#btn-produce-archer', 'archer');
            bindProduce('#btn-produce-shieldbearer', 'shieldbearer');
            bindProduce('#btn-produce-scout', 'scout');
            bindProduce('#btn-produce-knight', 'knight');
            const unique = uniqueUnitOf(this.simulation.races[this.side]);
            if (unique) bindProduce('#btn-produce-unique', unique);
            document.querySelector('#btn-set-rally')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              this.toggleRallyPlacementMode(barracks.id);
            }, { signal: this.domListeners.signal });
            document.querySelector('#btn-clear-rally')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              const res = this.send({ type: 'set-rally-point', team: this.side, buildingId: barracks.id, point: null });
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? 'Ponto de reunião removido.' : 'Erro ao remover ponto de reunião.';
              this.refreshSelection();
            }, { signal: this.domListeners.signal });
          }
        } else if (targetMode.startsWith('village:')) {
          const village = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.kind === 'village') ?? selected[0]) as BuildingEntity;
          const state = this.simulation.villages.stateOf(village.id);
          const offer = this.simulation.villages.offerFor(village.id, this.side);
          actionBar.removeAttribute('hidden');
          if (state?.pending === this.side) {
            actionBar.innerHTML = `
              <div class="action-bar-header">Escolha definitiva: aliar (${offer.levy.count} tropas repostas) ou colonizar (${colonizeText(offer)})</div>
              <button id="btn-village-ally" type="button" title="Aliar: tropas da vila se juntam ao seu exército">${actionLabel('blue-soldier', '⚔', 'Aliar')}</button>
              <button id="btn-village-colonize" type="button" title="Colonizar: a vila rende recursos">${actionLabel('blue-house', '⛏', 'Colonizar')}</button>
            `;
            const bindChoice = (id: string, choice: 'ally' | 'colonize') => {
              document.querySelector(id)?.addEventListener('click', () => {
                const res = this.send({ type: 'village-choice', team: this.side, villageId: village.id, choice });
                if (res.accepted) this.soundSystem.play('order');
                const fb = document.querySelector('#command-feedback');
                if (fb) fb.textContent = res.accepted
                  ? (choice === 'ally' ? 'Vila aliada: as tropas dela se juntam ao seu exército.'
                    : offer.income ? 'Vila colonizada: ela passa a render recursos.' : 'Santuário aberto: a aura cura suas tropas.')
                  : 'Não foi possível escolher agora.';
                this.refreshSelection();
              }, { signal: this.domListeners.signal });
            };
            bindChoice('#btn-village-ally', 'ally');
            bindChoice('#btn-village-colonize', 'colonize');
          } else {
            const text = state?.choice === 'ally' ? `Vila aliada: ${state.levy.size}/${offer.levy.count} tropas`
              : state?.choice === 'colonize' ? `Vila colonizada: ${colonizeText(offer)}` : 'Vila';
            actionBar.innerHTML = `<div class="action-bar-header">${text}</div>`;
            if (state?.choice === 'ally') this.addVillageRallyControls(actionBar, village);
            if (state?.choice) this.addCentralBuildControls(actionBar);
            this.addVillageUpgradeControls(actionBar, village.id);
          }
        } else if (targetMode.startsWith('tower:')) {
          const tower = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.kind === 'tower' && e.team === this.side) ?? selected[0]) as BuildingEntity;
          if (tower.underConstruction || !tower.garrison) {
            actionBar.setAttribute('hidden', '');
            actionBar.innerHTML = '';
          } else {
            actionBar.removeAttribute('hidden');
            actionBar.innerHTML = `
              <div class="action-bar-header">Guarnição</div>
              <button id="btn-ungarrison" type="button">${actionLabel('blue-archer', '➶', 'Retirar arqueiro')}</button>
            `;
            document.querySelector('#btn-ungarrison')?.addEventListener('click', () => {
              const res = this.send({ type: 'ungarrison', team: this.side, buildingId: tower.id });
              if (res.accepted) this.soundSystem.play('order');
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? 'Arqueiro saiu da torre.' : `Não foi possível retirar: ${rejection(res.reason)}.`;
              this.refreshSelection();
            }, { signal: this.domListeners.signal });
          }
        }
        this.decorateActionBar(actionBar);
        this.refreshAffordability();
      }

      if (actionPanel) actionPanel.hidden = false;
      if (actionPlaceholder) {
        const hasActions = !actionBar.hasAttribute('hidden');
        actionPlaceholder.hidden = hasActions;
        if (!hasActions) {
          actionPlaceholder.textContent = selected.length === 0
            ? 'Selecione uma unidade ou estrutura para ver os comandos disponíveis.'
            : first?.category === 'building' && first.underConstruction
              ? 'Os comandos ficam disponíveis quando a construção terminar.'
              : 'Esta seleção não possui comandos disponíveis.';
        }
      }

      if (targetMode.includes(':building:')) {
        const building = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.team === this.side) ?? selected[0]) as BuildingEntity;
        if (building) {
          const rem = Math.ceil((building.buildTotalTicks - building.buildProgressTicks) / TICKS_PER_SECOND);
          const label = document.querySelector('#build-progress-label');
          if (label) label.textContent = `${LABELS[building.kind]} em construção... (${rem}s restantes)`;
        }
      } else if (targetMode.includes(':ready:') && !targetMode.startsWith('base:')) {
        const building = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.team === this.side) ?? selected[0]) as BuildingEntity;
        if (building) {
          const queue = this.simulation.production.queueFor(building.id);
          const queueStr = queue.length > 0
            ? `Fila: ${queue.map((item, i) => `${LABELS[item.unitKind]} (${i === 0 ? Math.ceil((item.totalTicks - item.progressTicks) / TICKS_PER_SECOND) + 's' : 'na fila'})`).join(', ')}`
            : '';
          const label = document.querySelector('#queue-info-label');
          if (label) label.textContent = queueStr;
        }
      }
    }
  }

  /** The icon-based summary of the selection (health bar, state chips, work and training bars). */
  private refreshSelectionVisual(selected: readonly GameEntity[], grouped: Map<string, number>): void {
    const container = document.querySelector<HTMLElement>('#selection-visual');
    if (!container) return;
    const first = selected[0];
    let view: SelectionView | null = null;
    if (selected.length > 1) {
      view = {
        chips: [], bars: [],
        pieces: [...grouped].map(([kind, count]) => {
          const sample = selected.find((entity) => entity.kind === kind)!;
          return { icon: `${sample.team}-${kind}`, label: LABELS[kind], count };
        }),
      };
    } else if (first?.category === 'unit') {
      const task = this.simulation.economy.taskFor(first.id);
      const reaction = this.simulation.stances.statusFor(first.id);
      const engaged = this.simulation.engagements.statusFor(first.id) || this.simulation.combat.manualTargetFor(first.id);
      const key: StateKey = this.simulation.garrisons.isHeadingTo(first.id) ? 'tower'
        : this.simulation.tauntHolding(first) ? 'taunted'
        : reaction ? (reaction.targetId ? 'combat' : 'returning')
        : engaged ? 'combat'
        : this.simulation.construction.taskFor(first.id) ? 'building'
        : task ? (task.kind === 'mine' ? 'mine' : task.resourceKind === 'stone' ? 'stone' : 'wood')
        : first.moveTarget ? 'moving' : 'idle';
      const chips: Chip[] = [stateChip(key)];
      const stance = first.team === this.side ? stanceChip(STANCES.find((item) => item.stance === first.stance)?.name) : null;
      if (stance) chips.push(stance);
      const ability = this.abilityStatus(first).replace(/^ · /, '');
      if (ability) chips.push({ icon: null, glyph: '✦', label: ability, tone: 'info' });
      view = { hp: { value: first.hp, max: first.maxHp }, chips, bars: [], pieces: [] };
    } else if (first) {
      const view0: SelectionView = { hp: { value: first.hp, max: first.maxHp }, chips: [], bars: [], pieces: [] };
      if (first.underConstruction) {
        const ratio = ratioOf(first.buildProgressTicks, first.buildTotalTicks);
        view0.bars.push({ icon: 'hammer', glyph: '⚒', label: `Obra ${Math.round(ratio * 100)}%`, ratio });
      } else if (first.team === this.side) {
        const queue = this.simulation.production.queueFor(first.id);
        if (queue.length > 0) {
          const current = queue[0];
          view0.bars.push({
            icon: `blue-${current.unitKind}`, glyph: LABELS[current.unitKind].charAt(0),
            label: `Treinando ${LABELS[current.unitKind]}`, ratio: ratioOf(current.progressTicks, current.totalTicks),
          });
          view0.pieces = queue.slice(1, 6).map((item) => ({ icon: `blue-${item.unitKind}`, label: LABELS[item.unitKind] }));
          if (view0.pieces.length > 0) view0.piecesLabel = 'Na fila';
        }
        if (first.kind === 'tower') {
          view0.chips.push(first.garrison
            ? { icon: 'sword', glyph: '⚔', label: 'Arqueiro na torre', tone: 'good' }
            : { icon: null, glyph: '!', label: 'Sem arqueiro', tone: 'warn' });
        }
      }
      view = view0;
    }
    const signature = view ? selectionSignature(view) : '';
    if (signature === this.selectionVisualSignature) return;
    this.selectionVisualSignature = signature;
    renderSelectionVisual(container, view);
  }

  private refreshPortrait(first: GameEntity | undefined): void {
    const portrait = document.querySelector<HTMLElement>('#selection-portrait');
    if (!portrait) return;
    portrait.hidden = !first;
    if (!first) return;
    if (portrait.dataset.art !== `${first.team}-${first.kind}`) {
      portrait.dataset.art = `${first.team}-${first.kind}`;
      portrait.dataset.glyph = LABELS[first.kind].charAt(0);
      portrait.dataset.team = first.team;
      portrait.style.setProperty('--art', `var(--art-${first.team}-${first.kind})`);
    }
    const ratio = Math.max(0, Math.min(1, first.hp / first.maxHp));
    portrait.style.setProperty('--hp', `${Math.round(ratio * 100)}%`);
    portrait.dataset.hp = ratio > 0.6 ? 'high' : ratio > 0.3 ? 'mid' : 'low';
  }

  /** Marca em vermelho o preço que a equipe ainda não consegue pagar. */
  private refreshAffordability(): void {
    const team = this.simulation.teams[this.side];
    const owned: Record<string, number> = { gold: team.coins, wood: team.wood, stone: team.stone };
    document.querySelectorAll<HTMLElement>('#action-bar .cost').forEach((badge) => {
      badge.classList.toggle('short', owned[badge.dataset.res ?? ''] < Number(badge.dataset.amount));
    });
  }

  private refreshSelection(): void {
    this.drawSelectionVisuals();
    this.refreshSelectionDOM();
  }

  private decorateActionBar(actionBar: Element): void {
    const unitDetails: Record<string, { kind: UnitKind; description: string }> = {
      'btn-produce-worker': { kind: 'worker', description: `Coleta madeira e pedra e minera ouro (${BALANCE.economy.mine.coinsPerCycle} moedas a cada ${BALANCE.economy.mine.cycleSeconds}s). É a única forma de o operário gerar ouro.` },
      'btn-produce-builder': { kind: 'builder', description: 'Constrói casas e quartéis; também ergue barricadas e torres.' },
      'btn-produce-soldier': { kind: 'soldier', description: 'Infantaria de combate corpo a corpo.' },
      'btn-produce-archer': { kind: 'archer', description: 'Ataca à distância com alcance superior.' },
      'btn-produce-shieldbearer': { kind: 'shieldbearer', description: `Unidade resistente e sem ataque: inimigos a até ${BALANCE.units.shieldbearer.tauntRadius} casas são obrigados a mirar nele; reflete ${BALANCE.units.shieldbearer.reflectionPercent}% do dano de atacantes adjacentes.` },
      'btn-produce-knight': { kind: 'knight', description: `Cavalaria veloz (movimento ${BALANCE.units.knight.movement}), forte contra arqueiros. Perde para o escudeiro, que devolve ${BALANCE.units.shieldbearer.reflectionPercent}% do dano a quem bate de perto.` },
      'btn-produce-scout': { kind: 'scout', description: `Unidade rápida com visão ${BALANCE.units.scout.vision}; detecta batedores furtivos a ${BALANCE.units.scout.stealthDetectionDistance} casas.` },
    };
    const buildingDetails: Record<string, { kind: keyof typeof BALANCE.buildings; description: string }> = {
      'btn-central-house': { kind: 'house', description: `Treina operários e construtores; adiciona ${BALANCE.buildings.house.civilianCapacity} vagas civis.` },
      'btn-central-barracks': { kind: 'barracks', description: `Treina soldados e escudeiros; adiciona ${BALANCE.buildings.barracks.militaryCapacity} vagas militares.` },
      'btn-central-archery': { kind: 'archery', description: `Treina arqueiros; adiciona ${BALANCE.buildings.archery.militaryCapacity} vagas militares.` },
      'btn-central-stable': { kind: 'stable', description: `Treina cavaleiros e batedores; adiciona ${BALANCE.buildings.stable.militaryCapacity} vagas militares.` },
      'btn-central-barricade': { kind: 'barricade', description: 'Defesa fixa que bloqueia passagem.' },
      'btn-central-tower': { kind: 'tower', description: `Revela ${BALANCE.buildings.tower.vision} casas de visão e detecta batedores; não ataca.` },
      'btn-build-house': { kind: 'house', description: `Treina operários e construtores; adiciona ${BALANCE.buildings.house.civilianCapacity} vagas civis.` },
      'btn-build-barracks': { kind: 'barracks', description: `Treina tropas; adiciona ${BALANCE.buildings.barracks.militaryCapacity} vagas militares.` },
      'btn-build-barricade': { kind: 'barricade', description: 'Defesa fixa que bloqueia passagem.' },
      'btn-build-tower': { kind: 'tower', description: `Revela ${BALANCE.buildings.tower.vision} casas de visão e detecta batedores; não ataca.` },
    };
    const unique = uniqueUnitOf(this.simulation.races[this.side]);
    if (unique) unitDetails['btn-produce-unique'] = { kind: unique, description: UNIQUE_UNIT_TEXT[unique] ?? '' };
    for (const [id, item] of Object.entries(unitDetails)) {
      const button = actionBar.querySelector<HTMLButtonElement>(`#${id}`);
      if (!button) continue;
      const race = this.simulation.races[this.side];
      const stats = { ...BALANCE.units[item.kind], ...unitCost(race, item.kind), hp: unitMaxHp(race, item.kind) };
      button.dataset.tooltipTitle = LABELS[item.kind];
      button.dataset.tooltipDescription = `${item.description} Vida ${stats.hp}; dano ${stats.damage}; alcance ${stats.range}; movimento ${stats.movement} casas/s; visão ${stats.vision}. Custa ${stats.coins} ouro; treino ${stats.productionSeconds}s.`;
      const cost = costBadges(stats.coins, stats.wood, 0);
      const time = document.createElement('span');
      time.className = 'cost-time';
      time.textContent = `${stats.productionSeconds}s`;
      cost.append(time);
      button.append(cost);
    }
    for (const [id, item] of Object.entries(buildingDetails)) {
      const button = actionBar.querySelector<HTMLButtonElement>(`#${id}`);
      if (!button) continue;
      const stats = { ...BALANCE.buildings[item.kind], ...buildingCost(this.simulation.races[this.side], item.kind) };
      button.dataset.tooltipTitle = LABELS[item.kind];
      button.dataset.tooltipDescription = `${item.description} Custa ${resourceCost(stats.coins, stats.wood, stats.stone)}; construção ${stats.buildSeconds}s.`;
      button.append(costBadges(stats.coins, stats.wood, stats.stone));
    }
    const tips: Record<string, [string, string]> = {
      'btn-attack-move': ['Avançar e atacar', 'Move até o destino e engaja inimigos encontrados pelo caminho.'],
      'btn-formation-none': ['Modo livre', 'Remove a formação e deixa cada unidade mover e atacar livremente.'],
      'btn-formation-line': ['Linha', 'Organiza as unidades em uma linha ao receber uma ordem de movimento.'],
      'btn-formation-wedge': ['Cunha', 'Organiza as unidades em formação de cunha.'],
      'btn-formation-block': ['Bloco', 'Organiza as unidades em formação compacta.'],
      'btn-formation-double-rank': ['Duas fileiras', 'Organiza as unidades em duas fileiras.'],
      'btn-set-rally': ['Ponto de reunião', 'Escolha uma célula no mapa para enviar as unidades recém-produzidas.'],
      'btn-clear-rally': ['Remover ponto', 'Remove o ponto de reunião desta estrutura.'],
    };
    for (const [id, [title, description]] of Object.entries(tips)) {
      const button = actionBar.querySelector<HTMLButtonElement>(`#${id}`);
      if (!button) continue;
      button.dataset.tooltipTitle = title;
      button.dataset.tooltipDescription = description;
    }
  }

  private updateWorldTooltip(pointer: Phaser.Input.Pointer): void {
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const entity = this.simulation.entities.atCell(Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE));
    const visible = entity && this.visualFog.isEntityVisible(entity);
    if (!visible || !entity) {
      this.hoveredEntityId = null;
      if (this.hoverTooltipTimer !== null) window.clearTimeout(this.hoverTooltipTimer);
      this.hoverTooltipTimer = null;
      this.tooltipManager?.hideAt();
      return;
    }
    if (entity.id === this.hoveredEntityId) return;
    this.hoveredEntityId = entity.id;
    if (this.hoverTooltipTimer !== null) window.clearTimeout(this.hoverTooltipTimer);
    this.tooltipManager?.hideAt();
    const title = LABELS[entity.kind];
    const description = entity.category === 'unit'
      ? `${entity.hp}/${entity.maxHp} vida · ${entity.damage ? `${entity.damage} dano · alcance ${entity.range}` : 'sem ataque'} · movimento ${entity.movement} casas/s · visão ${entity.vision}${entity.kind === 'worker' ? ' · coleta madeira/pedra e minera ouro' : entity.kind === 'builder' ? ' · constrói estruturas defensivas' : ''}`
      : `${Math.round(entity.hp)}/${entity.maxHp} vida${entity.underConstruction ? ' · em construção' : entity.kind === 'tower' ? ` · visão ampla · detecta batedores${entity.outpost ? ' · atira sozinha' : ''}` : ''}`;
    this.hoverTooltipTimer = window.setTimeout(() => {
      if (this.hoveredEntityId === entity.id) this.tooltipManager?.showAt(title, description, pointer.x, pointer.y);
      this.hoverTooltipTimer = null;
    }, 260);
  }

  private refreshTeamStatus(): void {
    const team = this.simulation.teams[this.side];
    const cap = this.simulation.production.getCapacity(this.side);
    const units = this.simulation.entities.all().filter((entity) => entity.team === this.side && entity.category === 'unit').length;
    const setValue = (selector: string, value: string) => {
      const element = document.querySelector(selector);
      if (element && element.textContent !== value) element.textContent = value;
    };
    setValue('#gold-value', Math.floor(team.coins).toLocaleString('pt-BR'));
    setValue('#wood-value', Math.floor(team.wood).toLocaleString('pt-BR'));
    setValue('#stone-value', Math.floor(team.stone).toLocaleString('pt-BR'));
    setValue('#population-value', `${cap.totalUnits} / ${cap.maxTotalUnits}`);
    this.refreshAffordability();
    for (const [selector, label, value] of [
      ['#gold-value', 'Ouro', Math.floor(team.coins).toLocaleString('pt-BR')],
      ['#wood-value', 'Madeira', Math.floor(team.wood).toLocaleString('pt-BR')],
      ['#stone-value', 'Pedra', Math.floor(team.stone).toLocaleString('pt-BR')],
      ['#population-value', 'População', `${cap.totalUnits} de ${cap.maxTotalUnits}`],
    ] as const) {
      document.querySelector(selector)?.parentElement?.setAttribute('aria-label', `${label}: ${value}`);
    }
    document.querySelector<HTMLElement>('.population-pill')?.setAttribute('data-tooltip-description',
      `População: ${cap.totalUnits}/${cap.maxTotalUnits}. Civil: ${cap.civilianUnits}/${cap.civilianCapacity}. Militar: ${cap.militaryUnits}/${cap.militaryCapacity}. Casas ampliam vagas civis; quartéis ampliam vagas militares.`);
    setValue('#team-status', `${SIDE_NAMES[this.side].title} · ${Math.floor(team.coins)} moedas · ${Math.floor(team.wood)} madeira · ${Math.floor(team.stone)} pedra · ${units}/${BALANCE.map.unitCapPerTeam} unidades`);
    const capStatus = document.querySelector('#capacity-status');
    if (capStatus) {
      const fullCapacity = `Civil: ${cap.civilianUnits}/${cap.civilianCapacity} · Militar: ${cap.militaryUnits}/${cap.militaryCapacity} · Total: ${cap.totalUnits}/${cap.maxTotalUnits}`;
      capStatus.textContent = `Civil ${cap.civilianUnits}/${cap.civilianCapacity} · Mil ${cap.militaryUnits}/${cap.militaryCapacity}`;
      capStatus.setAttribute('title', fullCapacity);
      const isCivilianCapped = cap.civilianCapacity > 0 && cap.civilianUnits >= cap.civilianCapacity;
      const isMilitaryCapped = cap.militaryCapacity > 0 && cap.militaryUnits >= cap.militaryCapacity;
      const isTotalCapped = cap.totalUnits >= cap.maxTotalUnits;
      const isCapped = isCivilianCapped || isMilitaryCapped || isTotalCapped;
      capStatus.classList.toggle('capacity-warning', isCapped);
    }
  }

  private inspect(pointer: Phaser.Input.Pointer): void {
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const x = Math.floor(world.x / CELL_SIZE);
    const y = Math.floor(world.y / CELL_SIZE);
    const cell = this.map.cellAt(x, y);
    if (!cell) return;
    const panel = document.querySelector('#inspect');
    const occupant = this.simulation.entities.atCell(x, y);
    const fogState = this.simulation.fog.stateAt(this.side, x, y);
    if (panel) panel.textContent = `Célula ${x}, ${y} · ${cell.terrain} · fog ${fogState} · ${cell.blocked || occupant ? 'ocupada/bloqueada' : 'livre'}${occupant ? ` · ${occupant.id}` : ''}`;
    document.querySelector('#game')?.setAttribute('data-cell', `${x},${y}`);
  }

  private lastEscapeTime = 0;

  /** Mouse events go straight through; fingers become gestures that replay as mouse events. */
  private bindPointers(onDown: PointerHandler, onMove: PointerHandler, onUp: PointerHandler): void {
    const fake = (x: number, y: number, button: number, isDown: boolean) => ({
      x, y, button, isDown, wasTouch: true, event: { shiftKey: this.touchBar?.additive ?? false, ctrlKey: false },
    }) as unknown as Phaser.Input.Pointer;
    const touch = new TouchGestures({
      mode: () => {
        if (this.placementMode?.kind === 'barricade') return 'line';
        return this.hasPendingCommand() ? 'target' : 'normal';
      },
      boxArmed: () => this.touchBar?.box ?? false,
      press: (x, y, button: TouchButton) => onDown(fake(x, y, button, true)),
      drag: (x, y, button) => onMove(fake(x, y, button, true)),
      release: (x, y, button) => {
        onUp(fake(x, y, button, false));
        if (button === 0) this.touchBar?.endBox();
      },
      hover: (x, y) => onMove(fake(x, y, 0, false)),
      abort: () => this.abortPress(),
      tapAt: (x, y) => this.touchTap(x, y),
      selectSameKind: (x, y) => this.selectSameKind(x, y),
      pinch: (scale, fromX, fromY, toX, toY) => this.pinchCamera(scale, fromX, fromY, toX, toY),
    });
    this.input.addPointer(1);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch) return onDown(p);
      this.soundSystem.unlock();
      if (!this.simulation.result) touch.down(p.id, p.x, p.y);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => (p.wasTouch ? touch.move(p.id, p.x, p.y) : onMove(p)));
    const up = (p: Phaser.Input.Pointer) => (p.wasTouch ? touch.up(p.id, p.x, p.y) : onUp(p));
    this.input.on('pointerup', up);
    // A finger that lifts over the HUD still has to end its gesture.
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => { if (p.wasTouch) touch.up(p.id, p.x, p.y); });
    if (window.matchMedia('(pointer: coarse)').matches) {
      this.touchBar = mountTouchBar(document.body, () => {
        if (this.hasPendingCommand()) {
          this.lastEscapeTime = 0;
          this.handleEscape();
          return;
        }
        this.selection.clear();
        this.refreshSelection();
      });
    }
    const minimapSection = document.querySelector<HTMLElement>('#minimap-section');
    const disposeMinimapZoom = window.matchMedia('(pointer: coarse)').matches && minimapSection
      ? mountMinimapZoom(minimapSection) : null;
    this.events.once('shutdown', () => {
      disposeMinimapZoom?.();
      touch.dispose();
      this.touchBar?.dispose();
      this.touchBar = null;
    });
  }

  /** On phones the match stops while the app is in the background or held upright. */
  private pauseWhenAway(): void {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const upright = window.matchMedia('(orientation: portrait) and (max-width: 600px)');
    const pauseIfAway = () => { if (document.hidden || upright.matches) this.pauseGame(); };
    const { signal } = this.domListeners;
    document.addEventListener('visibilitychange', pauseIfAway, { signal });
    upright.addEventListener('change', pauseIfAway, { signal });
  }

  private hasPendingCommand(): boolean {
    return Boolean(this.placementMode || this.attackMoveMode || this.rallyPlacementMode || this.safePointPlacementMode);
  }

  private abortPress(): void {
    this.dragStart = null;
    this.lastPointer = null;
    this.dragMode = null;
    this.barricadeDragStart = null;
    this.barricadeLineCells = [];
    this.barricadeLastEndCell = null;
    this.barricadeLineValidation = null;
    this.placementGhostGraphics.clear();
    this.selectionBoxGraphics.clear();
  }

  private entityUnderFinger(x: number, y: number): GameEntity | undefined {
    const world = this.cameras.main.getWorldPoint(x, y);
    return this.simulation.entities.atCell(Math.floor(world.x / CELL_SIZE), Math.floor(world.y / CELL_SIZE))
      ?? this.pickAt(world.x, world.y, (e) => e.team === this.side || this.visualFog.isEntityVisible(e))
      ?? this.ownUnitNear(world.x, world.y);
  }

  /** A fingertip is wider than a unit, so a near miss still counts. */
  private ownUnitNear(worldX: number, worldY: number): GameEntity | undefined {
    const reach = 22 / this.cameras.main.zoom;
    let best: GameEntity | undefined;
    let bestDistance = reach;
    for (const unit of this.simulation.entities.all()) {
      if (unit.category !== 'unit' || unit.team !== this.side) continue;
      const at = this.displayPositions.get(unit.id) ?? unit;
      const distance = Math.hypot(worldX - (at.x + 0.5) * CELL_SIZE, worldY - (at.y + 0.5) * CELL_SIZE);
      if (distance <= bestDistance) {
        best = unit;
        bestDistance = distance;
      }
    }
    return best;
  }

  /**
   * Workers on a mine or in a forest are drawn over it. With workers selected, a tap on
   * a resource is an order, unless a unit really stands on that very cell.
   */
  private isWorkTap(x: number, y: number, units: readonly GameEntity[]): boolean {
    if (!units.some((u) => u.kind === 'worker')) return false;
    const world = this.cameras.main.getWorldPoint(x, y);
    const cx = Math.floor(world.x / CELL_SIZE);
    const cy = Math.floor(world.y / CELL_SIZE);
    const there = this.simulation.entities.atCell(cx, cy);
    // A worker already working on that very cell does not block the order either.
    const blocked = there && !(there.category === 'unit' && there.kind === 'worker' && there.team === this.side);
    if (this.visualFog.stateAt(cx, cy) === 'unknown' || blocked) return false;
    const terrain = this.visualFog.cellAt(cx, cy)?.terrain;
    return terrain === 'mine' || terrain === 'forest' || terrain === 'stone';
  }

  /** With workers selected, a tap anywhere around a mine goes to the mine, whoever stands there. */
  private touchTap(x: number, y: number): { button: 0 | 2; x: number; y: number } {
    const mine = this.mineNearFinger(x, y);
    if (!mine) return { button: this.touchTapButton(x, y), x, y };
    this.touchBar?.endAdd();
    return { button: 2, ...mine };
  }

  /** Screen position of the known mine whose drawing is under the finger, if workers are selected. */
  private mineNearFinger(x: number, y: number): { x: number; y: number } | null {
    if (!this.selection.selectedEntities.some((e) => e.category === 'unit' && e.team === this.side && e.kind === 'worker')) return null;
    const camera = this.cameras.main;
    const world = camera.getWorldPoint(x, y);
    const reach = MINE_TOUCH_RADIUS / camera.zoom;
    const span = Math.ceil(reach / CELL_SIZE) + 1;
    const cx = Math.floor(world.x / CELL_SIZE);
    const cy = Math.floor(world.y / CELL_SIZE);
    let best: { x: number; y: number } | null = null;
    let bestDistance = reach;
    for (let my = cy - span; my <= cy + span; my += 1) {
      for (let mx = cx - span; mx <= cx + span; mx += 1) {
        if (this.visualFog.stateAt(mx, my) === 'unknown' || this.visualFog.cellAt(mx, my)?.terrain !== 'mine') continue;
        const centerX = (mx + 0.5) * CELL_SIZE;
        const centerY = (my + 0.5) * CELL_SIZE;
        // The gold is drawn rising above its cell, so the target is centred a little higher.
        const distance = Math.hypot(world.x - centerX, world.y - (centerY - CELL_SIZE / 2));
        if (distance > bestDistance) continue;
        bestDistance = distance;
        best = {
          x: x + (centerX - world.x) * camera.zoom,
          y: y + (centerY - world.y) * camera.zoom,
        };
      }
    }
    return best;
  }

  /** A tap selects, unless units are selected and the tapped spot is something they can act on. */
  private touchTapButton(x: number, y: number): 0 | 2 {
    const units = this.selection.selectedEntities.filter((e) => e.category === 'unit' && e.team === this.side);
    // While adding to the selection a tap never orders, so a miss cannot send the troops away.
    if (units.length === 0 || this.touchBar?.additive) return 0;
    if (this.isWorkTap(x, y, units)) return 2;
    const target = this.entityUnderFinger(x, y);
    if (!target || target.team !== this.side) return 2;
    if (target.category !== 'building') return 0;
    const has = (kind: UnitKind) => units.some((u) => u.kind === kind);
    const works = (has('builder') && (target.hp < target.maxHp || target.underConstruction))
      || (has('worker') && target.underConstruction)
      || (has('archer') && target.kind === 'tower' && !target.underConstruction);
    return works ? 2 : 0;
  }

  private selectSameKind(x: number, y: number): boolean {
    const target = this.entityUnderFinger(x, y);
    if (!target || target.team !== this.side || target.category !== 'unit') return false;
    const view = this.cameras.main.worldView;
    this.selection.selectIds(this.simulation.entities.all()
      .filter((e) => e.category === 'unit' && e.team === this.side && e.kind === target.kind
        && view.contains((e.x + 0.5) * CELL_SIZE, (e.y + 0.5) * CELL_SIZE))
      .map((e) => e.id));
    this.soundSystem.play('click');
    this.refreshSelection();
    return true;
  }

  private pinchCamera(scale: number, fromX: number, fromY: number, toX: number, toY: number): void {
    if (this.simulation.result) return;
    const camera = this.cameras.main;
    const worldX = camera.scrollX + camera.width / 2 + (fromX - camera.width / 2) / camera.zoom;
    const worldY = camera.scrollY + camera.height / 2 + (fromY - camera.height / 2) / camera.zoom;
    const zoom = Phaser.Math.Clamp(camera.zoom * scale, this.getMapCoverZoom(), MAX_ZOOM);
    camera.setZoom(zoom);
    this.updateCameraBounds();
    camera.scrollX = worldX - camera.width / 2 - (toX - camera.width / 2) / zoom;
    camera.scrollY = worldY - camera.height / 2 - (toY - camera.height / 2) / zoom;
  }

  handleEscape(): void {
    if (this.simulation.result) return;
    const now = performance.now();
    if (now - this.lastEscapeTime < 150) return;
    this.lastEscapeTime = now;

    let cancelled = false;
    if (this.placementMode) {
      this.placementMode = null;
      this.barricadeDragStart = null;
      this.barricadeLineCells = [];
      this.barricadeLastEndCell = null;
      this.barricadeLineValidation = null;
      this.placementGhostGraphics.clear();
      cancelled = true;
    }
    if (this.attackMoveMode) {
      this.attackMoveMode = false;
      this.placementGhostGraphics.clear();
      this.formationPreviewGraphics.clear();
      cancelled = true;
    }
    if (this.rallyPlacementMode) {
      this.rallyPlacementMode = false;
      this.rallyBuildingId = null;
      this.placementGhostGraphics.clear();
      cancelled = true;
    }
    if (this.safePointPlacementMode) {
      this.safePointPlacementMode = false;
      this.placementGhostGraphics.clear();
      cancelled = true;
    }

    // If tactical formation is active, cancel it (switch to Free Mode)
    // and detach selected units from formation constraints so they can move/attack freely
    if (this.selection.formation !== null) {
      this.selection.setFormation(null);
      this.send({ type: 'release-formation', team: this.side, unitIds: [...this.selection.selectedIds] });
      this.formationPreviewGraphics.clear();
      this.soundSystem.play('click');
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = 'Formação desativada (Modo Livre). Movimentação e ataque livres.';
      this.refreshSelection();
      return;
    }

    if (cancelled) {
      this.soundSystem.play('click');
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = 'Comando cancelado.';
      this.refreshSelection();
      return;
    }

    // If already in Free Mode and units are selected, clear selection
    if (this.selection.selectedIds.length > 0) {
      this.selection.clear();
      this.soundSystem.play('click');
      this.refreshSelection();
      return;
    }
    this.pauseGame();
  }

  private pauseClose: (() => void) | null = null;
  private speedBeforePause = 1;

  pauseGame(): void {
    if (this.pauseClose || this.simulation.result || document.querySelector('#main-menu, #race-picker')) return;
    if (this.room) return;
    const { paused, restore } = pausedSpeed(this.simulation.gameSpeed);
    this.speedBeforePause = restore;
    this.simulation.gameSpeed = paused;
    this.pauseClose = openPauseMenu({
      onResume: () => this.resumeGame(),
      onToggleSound: () => document.querySelector<HTMLButtonElement>('#btn-sound-toggle')?.click(),
      onRestart: () => window.location.reload(),
    });
    this.events.once('shutdown', () => this.pauseClose?.());
  }

  resumeGame(): void {
    if (!this.pauseClose) return;
    this.pauseClose();
    this.pauseClose = null;
    this.simulation.gameSpeed = this.speedBeforePause;
  }

  centerCameraOn(cellX: number, cellY: number): void {
    const clampedX = Math.max(0, Math.min(this.map.width - 1, cellX));
    const clampedY = Math.max(0, Math.min(this.map.height - 1, cellY));
    this.cameras.main.centerOn((clampedX + 0.5) * CELL_SIZE, (clampedY + 0.5) * CELL_SIZE);
  }

  /**
   * The HUD floats over the canvas, so the map edges would stay hidden under it.
   * Widen the camera bounds by the height the HUD covers, in world units for the current zoom.
   */
  private updateCameraBounds(): void {
    const camera = this.cameras.main;
    const game = document.querySelector('#game')?.getBoundingClientRect();
    if (!game || game.height <= 0) return;
    const topHud = document.querySelector('.top-hud')?.getBoundingClientRect();
    const bottomHud = document.querySelector('#bottom-command-hud')?.getBoundingClientRect();
    const toCanvas = this.scale.height / game.height;
    const topCovered = topHud ? Math.max(0, topHud.bottom - game.top) * toCanvas : 0;
    const bottomCovered = bottomHud ? Math.max(0, game.bottom - bottomHud.top) * toCanvas : 0;
    const key = `${camera.zoom.toFixed(3)}:${Math.round(topCovered)}:${Math.round(bottomCovered)}:${this.map.width}`;
    if (key === this.cameraBoundsKey) return;
    this.cameraBoundsKey = key;
    const worldWidth = this.map.width * CELL_SIZE;
    const worldHeight = this.map.height * CELL_SIZE;
    camera.setBounds(0, -topCovered / camera.zoom, worldWidth, worldHeight + (topCovered + bottomCovered) / camera.zoom);
  }

  private getMapCoverZoom(): number {
    const worldWidth = this.map.width * CELL_SIZE;
    const worldHeight = this.map.height * CELL_SIZE;
    const coverZoom = Math.max(this.scale.width / worldWidth, this.scale.height / worldHeight);
    return Math.max(MIN_ZOOM, coverZoom * 1.015);
  }
}
