import { tr } from '../i18n';
import { DOM_TELEMETRY } from './domTelemetry';
import { WorldAtlas, type AtlasItem } from './WorldAtlas';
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
import { forgetMatch, loadMatch, storeMatch } from './savedMatch';
import { resolvePlayerDestination, type PlayerDestination } from '../core/commands/landNear';
import { canBuildKind, pickBuilder } from '../core/commands/pickBuilder';
import { canJoinPlatoon, PLATOON } from '../core/systems/PlatoonSystem';
import type { CommandResult, GameCommand } from '../core/commands/MoveCommand';
import type { BuildingEntity, BuildingKind, GameEntity, Stance, UnitEntity, UnitKind } from '../core/entities/EntityStore';
import { allTrainableTroops, isTrainingKind, requiredBuildingFor, troopsOf, type TrainingKind } from '../core/entities/training';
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
import { difficultyFromSearch, loadDifficulty, resolveDifficulty, saveDifficulty, offersDifficulty, type Difficulty } from './difficulty';
import { openRacePicker, shouldAskRace, wantedRace } from './racePicker';
import { openTutorial, rememberSkip, shouldOfferTutorial, tutorialSkipped } from './tutorial';
import { mountCoach, type Coach } from './coach';
import { PRACTICE_ALLIES, PRACTICE_AREA, PRACTICE_FOES, PRACTICE_SIGHT } from '../map/practiceMap';
import { buildingCost, buildingSight, raceOf, RACE_CONFIG, RACE_NAMES, unitCost, unitMaxHp, uniqueUnitOf, type Race } from '../core/races/races';
import type { UpgradeKind } from '../core/races/VillageUpgradeSystem';
import { villageTexture } from './villageArt';
import { renderResult } from './resultScreen';
import { mineTexture, scaffoldTexture, WORKS_SCALE } from './worksArt';
import { stableTexture } from './stableArt';
import { lookoutTexture } from './lookoutArt';
import { drawSanctuary } from './sanctuaryArt';
import { CLICK_SLOP, pickEntity } from './pointerPicking';
import { TouchGestures, type TouchButton } from '../input/TouchGestures';
import { mountMinimapZoom } from './mobileMinimap';
import { HudAlerts } from './hudAlertsView';
import { mountTouchBar, type TouchBar } from './touchBar';
import { TOWER_GARRISON } from '../core/systems/GarrisonSystem';
import { recordMatch } from '../recording/MatchRecorder';
import { createBrowserSink, recordingId } from '../recording/browserSink';
import { assignRaces } from '../core/ai/raceTactics';
import { IA02_KEY, LEAGUE_KEY, readChampion, readIa02Champion, readFabioChampion, readLeagueOpponent, wantedProfile, TRAINED_AI_KEY, TRAINED_FABIO_KEY, wantsFabio, wantsTrainedAI, wantsTrainedFabio } from './trainedAI';
import {
  assignFormationSlots,
  getMarchDirection,
  isMilitaryKind,
  type FormationType,
  type FormationUnitInfo,
} from '../core/formations/FormationGeometry';
import { computeLineCells } from '../core/construction/LineGeometry';
import { availableUnitKey, registerRaceVariants, registerUnitVariants, variantKey, BUILDING_VISUALS, buildingKey, FX_LIMITS, FX_VISUALS, frameCount,
  preloadTinySwords, RESOURCE_VISUALS, UNIT_VISUALS, WORLD_LAYER_DEPTHS,
  WORLD_VISUAL_METRICS, ySortedWorldDepth, barricadeTextureKey, builderUnitSheetKey, type UnitVisualState,
} from './VisualRegistry';
import { applyRaceHudArt } from './hudArt';
import { hasRaceVariant } from './raceVariants';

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
  shieldbearer: 0xb69ce3, scout: 0x69d7d5, builder: 0xdd8833, knight: 0xe3a14b, lancer: 0x9fc86a,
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
  base: tr('Base', 'Base'), worker: tr('Operário', 'Worker'), builder: tr('Construtor', 'Builder'), soldier: tr('Soldado', 'Soldier'), shieldbearer: tr('Escudeiro', 'Shieldbearer'),
  scout: tr('Batedor', 'Scout'), archer: tr('Arqueiro', 'Archer'), knight: tr('Cavaleiro', 'Knight'), lancer: tr('Lanceiro', 'Lancer'), ambusher: tr('Emboscador', 'Ambusher'), hypnotist: tr('Hipnotizador', 'Hypnotist'), strategist: tr('Estrategista', 'Strategist'), house: tr('Casa', 'House'), barracks: tr('Quartel', 'Barracks'), archery: tr('Campo de Tiro', 'Archery'), stable: tr('Estábulo', 'Stable'), barricade: tr('Barricada', 'Barricade'),
  tower: tr('Torre de Vigilância', 'Watchtower'), lookout: tr('Ponto de Observação', 'Lookout Post'), village: tr('Vila', 'Village'), goldmine: tr('Mina da vila', 'Village mine'),
};
/** How each troop's training button looks; which building shows it is decided by the configuration. */
const TROOP_BUTTONS: Partial<Record<UnitKind, { glyph: string; label: () => string }>> = {
  soldier: { glyph: '⚔', label: () => tr('Soldado', 'Soldier') },
  archer: { glyph: '➶', label: () => tr('Arqueiro', 'Archer') },
  shieldbearer: { glyph: '🛡', label: () => tr('Escudeiro', 'Shieldbearer') },
  scout: { glyph: '◉', label: () => tr('Batedor', 'Scout') },
  lancer: { glyph: '↟', label: () => tr('Lanceiro', 'Lancer') },
  knight: { glyph: '♞', label: () => tr('Cavaleiro', 'Knight') },
};

const REJECTION_REASONS: Record<string, string> = {
  'platoons-off': tr('os pelotões não estão ativos', 'platoons are not active'),
  'not-platoon-unit': tr('batedor, operário e construtor não entram em pelotão', 'scouts, workers and builders do not join platoons'),
  'too-many-units': tr('um pelotão tem no máximo 12 unidades', 'a platoon holds at most 12 units'),
  'platoon-defending': tr('o pelotão está em defesa e fica perto da base (volte ao ataque para sair)', 'the platoon is defending and stays near the base (switch back to attack to leave)'),
  'unknown-platoon': tr('pelotão não encontrado', 'platoon not found'),
  'not-hypnotist': tr('só o Hipnotizador hipnotiza', 'only the Hypnotist can hypnotize'), 'target-immune': tr('Hipnotizadores e Estrategistas não podem ser hipnotizados', 'Hypnotists and Strategists cannot be hypnotized'),
  'upgrade-unavailable': tr('esta melhoria não está disponível', 'this upgrade is not available'), 'upgrade-in-progress': tr('a vila já está erguendo uma obra', 'the village is already building something'),
  'not-archer': tr('só arqueiros entram na torre', 'only archers can enter the tower'), 'tower-occupied': tr('a torre já tem um arqueiro', 'the tower already has an archer'), 'tower-empty': tr('a torre está vazia', 'the tower is empty'),
  cooldown: tr('aguarde a próxima ação', 'wait for the next action'),
  'no-path': tr('não há caminho livre', 'there is no clear path'),
  'invalid-destination': tr('destino bloqueado ou ocupado', 'destination blocked or occupied'),
  'already-there': tr('a unidade já está no destino', 'the unit is already at the destination'),
  'insufficient-coins': tr('moedas insuficientes', 'not enough coins'),
  'insufficient-wood': tr('madeira insuficiente', 'not enough wood'),
  'insufficient-stone': tr('pedra insuficiente', 'not enough stone'),
  'target-not-visible': tr('alvo fora da visão', 'target out of sight'),
  'target-not-found': tr('alvo não existe mais', 'target no longer exists'),
  'out-of-range': tr('alvo fora do alcance', 'target out of range'),
  'out-of-build-range': tr('construção fora do alcance da base e das vilas tomadas', 'construction out of range of the base and captured villages'),
  'cannot-attack': tr('esta unidade não ataca', 'this unit cannot attack'),
  'unit-cap': tr('limite de população atingido', 'population limit reached'),
  'unit-cap-reached': tr('limite global de 60 unidades atingido', 'global limit of 60 units reached'),
  'civilian-capacity-reached': tr('capacidade civil esgotada (construa Casas)', 'civilian capacity full (build Houses)'),
  'military-capacity-reached': tr('capacidade militar esgotada (construa Quartéis)', 'military capacity full (build Barracks)'),
  'missing-prerequisite-building': tr('falta um prédio necessário: veja o requisito no tooltip da construção', 'a required building is missing: see the requirement in the build tooltip'),
  'not-builder': tr('só o operário coleta, constrói todas as estruturas e repara', 'only the worker gathers, builds every structure and repairs'),
  'building-limit-reached': tr('limite de construções atingido', 'building limit reached'),
  'building-at-max-hp': tr('construção já com vida máxima', 'building already at full health'),
};
function rejection(reason: string | undefined): string {
  return reason ? `${REJECTION_REASONS[reason] ?? reason} (${reason})` : tr('motivo desconhecido', 'unknown reason');
}

function resourceCost(coins: number, wood: number, stone: number): string {
  return [coins > 0 ? `✦ ${coins}` : '', wood > 0 ? `▰ ${wood}` : '', stone > 0 ? `◆ ${stone}` : '']
    .filter(Boolean).join(' · ');
}

/** Botão de ação: imagem do pacote (com símbolo de reserva) e nome legível. */
const STANCES: ReadonlyArray<{ stance: Stance; key: 'Z' | 'X' | 'C'; name: string; description: string }> = [
  { stance: 'alert', key: 'Z', name: tr('Alerta', 'Alert'), description: tr(`Vai até o inimigo que entra na visão, persegue até ${BALANCE.stances.alertLeash} casas e volta. O escudeiro encosta no inimigo.`, `Goes after any enemy that comes into sight, chases up to ${BALANCE.stances.alertLeash} tiles and returns. The shieldbearer closes in on the enemy.`) },
  { stance: 'hold', key: 'X', name: tr('Manter', 'Hold'), description: tr('Ataca só o que está no alcance, sem sair do lugar.', 'Attacks only what is in range, without moving.') },
  { stance: 'passive', key: 'C', name: tr('Passivo', 'Passive'), description: tr('Não reage. Ordens diretas continuam valendo.', 'Does not react. Direct orders still apply.') },
];

/** The stance every unit shares, or null for a mixed selection. */
function sharedStance(units: readonly UnitEntity[]): Stance | null {
  return units.every((unit) => unit.stance === units[0]?.stance) ? units[0]?.stance ?? null : null;
}

function stanceButtons(current: Stance | null): string {
  return `<div class="stance-buttons" role="group" aria-label="${tr('Postura de combate', 'Combat stance')}">${STANCES.map(({ stance, key, name }) =>
    `<button id="btn-stance-${stance}" type="button" class="btn-stance ${current === stance ? 'active' : ''}" aria-pressed="${current === stance}"><span class="act-name">${name}</span><kbd>${key}</kbd></button>`).join('')}</div>`;
}

function actionLabel(art: string, glyph: string, name: string): string {
  return `<span class="act-art" aria-hidden="true" data-glyph="${glyph}" style="--art: var(--art-${art})"></span><span class="act-name">${name}</span>`;
}

const UPGRADE_NAMES: Record<UpgradeKind, string> = {
  tower: tr('Torre da vila', 'Village tower'), barracks: tr('Quartel da vila', 'Village barracks'), goldmine: tr('Mina da vila', 'Village mine'),
};
const UPGRADE_TEXT: Record<UpgradeKind, string> = {
  tower: tr('Dá visão e atira sozinha.', 'Gives vision and shoots on its own.'),
  barracks: tr('Colonizada: treina tropas e dá vagas. Aliada: a vila sustenta mais tropas.', 'Colonized: trains troops and adds slots. Allied: the village supports more troops.'),
  goldmine: tr(`Rende ${RACE_CONFIG.villageUpgrades.goldmine.coins} de ouro a cada ${RACE_CONFIG.villageUpgrades.goldmine.everySeconds}s.`, `Yields ${RACE_CONFIG.villageUpgrades.goldmine.coins} gold every ${RACE_CONFIG.villageUpgrades.goldmine.everySeconds}s.`),
};

const UNIQUE_UNIT_TEXT: Partial<Record<UnitKind, string>> = {
  ambusher: tr(`Parado por ${RACE_CONFIG.units.ambusher.hideSeconds}s, se esconde: só é visto a até ${RACE_CONFIG.units.ambusher.revealDistance} casas. `, `Standing still for ${RACE_CONFIG.units.ambusher.hideSeconds}s, it hides: only seen within ${RACE_CONFIG.units.ambusher.revealDistance} tiles. `)
    + tr('O primeiro golpe escondido causa dano dobrado.', 'The first strike from hiding deals double damage.'),
  hypnotist: tr(`Toma o controle de um inimigo a até ${RACE_CONFIG.units.hypnotist.range} casas, para sempre. `, `Takes control of an enemy within ${RACE_CONFIG.units.hypnotist.range} tiles, for good. `)
    + tr(`Leva ${RACE_CONFIG.units.hypnotist.channelSeconds}s e recarrega em ${RACE_CONFIG.units.hypnotist.cooldownSeconds}s.`, `Takes ${RACE_CONFIG.units.hypnotist.channelSeconds}s and recharges in ${RACE_CONFIG.units.hypnotist.cooldownSeconds}s.`),
  strategist: tr(`Suas unidades a até ${RACE_CONFIG.units.strategist.auraRadius} casas atacam `, `Your units within ${RACE_CONFIG.units.strategist.auraRadius} tiles attack `)
    + tr(`${Math.round(RACE_CONFIG.units.strategist.attackSpeedBonus * 100)}% mais rápido. Não acumula.`, `${Math.round(RACE_CONFIG.units.strategist.attackSpeedBonus * 100)}% faster. Does not stack.`),
};

function colonizeText(offer: { income: { coins: number; wood: number; stone: number } | null; everySeconds: number }): string {
  return offer.income
    ? tr(`${offer.income.coins} moedas, ${offer.income.wood} madeira e ${offer.income.stone} pedra a cada ${offer.everySeconds}s`, `${offer.income.coins} coins, ${offer.income.wood} wood and ${offer.income.stone} stone every ${offer.everySeconds}s`)
    : tr('santuário com aura de cura, sem recursos', 'sanctuary with a healing aura, no resources');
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
  // The guided practice has a small map of its own.
  if (new URLSearchParams(search).has('treino')) mapLayout.mode = 'practice';
  // ?agua=3C opens one water version for playtests; without it the seed draws one.
  mapLayout.water = new URLSearchParams(search).get('agua') ?? undefined;
  const room = wantedRoom(search);
  return resolveMatchSeed(search, room ? () => roomSeed(room) / 1_000_000 : undefined);
}

/** Minimum time between per-frame HUD refreshes (selection panel, resources, population). */
const HUD_REFRESH_INTERVAL_MS = 150;

/** In the practice, a few seconds of gathering is lesson enough: the step ticks without waiting for a delivery. */
const GATHER_LESSON_MS = 5000;

/** The address of the practice: this page with `treino` added. */
function practiceAddress(): string {
  const query = new URLSearchParams(window.location.search);
  query.set('treino', '1');
  return `${window.location.pathname}?${query}`;
}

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
  /** The level the player picked (or picked last time); an address or an automated browser may override it. */
  private pickedDifficulty: Difficulty = loadDifficulty();
  /** True when the computer plays with platoons (the hard level). */
  private readonly leagueProfile = wantedProfile(window.location.search);
  private readonly simulation = (() => {
    const simulation = new Simulation(chooseMapLayout(window.location.search));
    // The default opponent; the others are set up later.
    if (!this.roomCode && !this.trainedAI && !this.fabio && !this.trainedFabio && !this.leagueProfile
      && !new URLSearchParams(window.location.search).has('noai') && !new URLSearchParams(window.location.search).has('treino')) simulation.enableAI(this.foe);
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
  /** Runtime atlas of small primitives (life bar pixel, unit rings); null falls back to Graphics. */
  private worldAtlas: WorldAtlas | null = null;
  private readonly unitOverlays = new Map<string, { ring: Phaser.GameObjects.Image; barBack: Phaser.GameObjects.Image; barFill: Phaser.GameObjects.Image }>();
  private readonly overlaysSeen = new Set<string>();
  private worldGraphics!: Phaser.GameObjects.Graphics;
  private fogTexture!: Phaser.Textures.CanvasTexture;
  private fogPixels!: Uint32Array;
  private fogImageData!: ImageData;
  private groundGraphics!: Phaser.GameObjects.Graphics;
  private contour: ContourLayer | null = null;
  private placementGhostGraphics!: Phaser.GameObjects.Graphics;
  private formationPreviewGraphics!: Phaser.GameObjects.Graphics;
  private placementMode: { kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower' | 'lookout'; width: number; height: number; auto?: boolean } | null = null;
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
  /** The guided practice match, when the player took the tutorial. */
  private readonly practice = new URLSearchParams(window.location.search).has('treino');
  private coach: Coach | null = null;
  private coachFoesSpawned = false;
  private coachNextAt = 0;
  private enemyFound = false;
  private woodLearned = false;
  private goldLearned = false;
  private woodSince: number | null = null;
  private goldSince: number | null = null;
  private firstStepsNextAt = 0;
  private everSelectedWorker = false;
  private readonly effectPool: Phaser.GameObjects.Image[] = [];
  private readonly projectilePool: Phaser.GameObjects.Image[] = [];
  private lastAmbientSecond = 0;
  private readonly soundSystem = new SoundSystem();
  private hudAlerts: HudAlerts | null = null;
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
  /** True when this device kept a match of this room. */
  private savedRoom = false;
  private nextHudRefreshAt = 0;
  private fogMaskRevision = -1;
  private fogMaskRevealAll = false;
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
      ? tr(`Adversário: IA campeã do treino (versão ${champion.version}, geração ${champion.generation})`, `Opponent: training champion AI (version ${champion.version}, generation ${champion.generation})`)
      : tr('Campeã não encontrada: rode o treino primeiro. Jogando contra a IA padrão.', 'Champion not found: run the training first. Playing against the default AI.'));
  }

  private enableFabio(): void {
    this.simulation.enableFabio(this.foe);
    this.showOpponentBadge(tr('Adversário: "Fabio" (joga como você descreveu)', 'Opponent: "Fabio" (plays the way you described)'));
  }

  /** `?ia=fabio-treinado`: the champion of the Fabio-against-Fabio training. */
  private enableTrainedFabio(): void {
    const champion = readFabioChampion(this.cache.text.get(TRAINED_FABIO_KEY));
    this.simulation.enableFabio(this.foe, { tuning: champion?.tuning });
    this.showOpponentBadge(champion
      ? tr(`Adversário: "Fabio" treinado (versão ${champion.version}, geração ${champion.generation})`, `Opponent: trained "Fabio" (version ${champion.version}, generation ${champion.generation})`)
      : tr('Fabio treinado não encontrado: rode o TREINAR_FABIO primeiro. Jogando contra o original.', 'Trained Fabio not found: run TREINAR_FABIO first. Playing against the original.'));
  }

  /** The level this match starts with; null keeps the usual AI (a room, `?noai`, another `?ia=`, automated browsers). */
  private startingDifficulty(): Difficulty | null {
    // The guided practice has nobody attacking: it keeps its own opponent.
    if (this.practice) return null;
    return resolveDifficulty(window.location.search, navigator.webdriver, Boolean(this.roomCode), this.pickedDifficulty);
  }

  /**
   * Sets up the computer for the chosen level, before the first tick. Easy keeps the usual AI;
   * normal is the Fabio of his own habits; hard is the IA 0.2 champion with platoons and troop floors.
   */
  private applyDifficulty(level: Difficulty | null): void {
    if (level === null || level === 'easy') return;
    // Normal and relentless opponents play a race too, drawn from the match's seed.
    const foeRace = assignRaces(this.simulation.seed)[this.foe];
    this.simulation.setRace(this.foe, foeRace);
    registerRaceVariants(this, foeRace);
    if (level === 'normal') {
      this.simulation.enableFabio(this.foe);
      this.showOpponentBadge(tr(`Adversário: Normal ("Fabio", ${RACE_NAMES[foeRace]})`, `Opponent: Normal ("Fabio", ${RACE_NAMES[foeRace]})`));
      return;
    }
    const champion = readIa02Champion(this.cache.text.get(IA02_KEY));
    const controller = this.simulation.enableFabio(this.foe, { tuning: champion.tuning, platoons: champion.platoons, floors: champion.floors });
    controller.fortification.enabled = true;
    this.showOpponentBadge(champion.fromFile
      ? tr(`Adversário: Implacável (IA 0.2, versão ${champion.version}, geração ${champion.generation}, ${RACE_NAMES[foeRace]})`, `Opponent: Relentless (IA 0.2, version ${champion.version}, generation ${champion.generation}, ${RACE_NAMES[foeRace]})`)
      : tr(`Adversário: Implacável (campeã embutida, ${RACE_NAMES[foeRace]})`, `Opponent: Relentless (built-in champion, ${RACE_NAMES[foeRace]})`));
  }

  /** `?ia=lider` or a profile name: an opponent from the profile league. */
  private enableLeagueOpponent(wanted: string): void {
    const { profile, tuning, generation } = readLeagueOpponent(wanted, this.cache.text.get(LEAGUE_KEY));
    this.simulation.enableFabio(this.foe, { tuning });
    const who = wanted === 'lider' ? tr(`líder da liga, ${profile.name}`, `league leader, ${profile.name}`) : `perfil ${profile.name}`;
    this.showOpponentBadge(generation === null
      ? tr(`Adversário: ${who} (ponto de partida, sem treino)`, `Opponent: ${who} (starting point, untrained)`)
      : tr(`Adversário: ${who} (liga, geração ${generation})`, `Opponent: ${who} (league, generation ${generation})`));
  }

  /** Saves this match to disk when the game was opened by one of the JOGAR_*.bat files. */
  private startRecording(): void {
    const badge = document.createElement('div');
    badge.id = 'recording-badge';
    badge.style.cssText = 'position:fixed;left:50%;top:92px;transform:translateX(-50%);z-index:50;pointer-events:none;'
      + 'padding:2px 8px;border-radius:4px;background:#000b;color:#fff;font:11px sans-serif';
    badge.textContent = tr('● Gravação ligada', '● Recording on');
    document.body.append(badge);
    this.events.once('shutdown', () => badge.remove());
    const startedAt = new Date();
    const write = createBrowserSink(recordingId(startedAt), (ok) => {
      badge.textContent = ok ? tr('● Gravando partida', '● Recording match') : tr('⚠ A gravação não está sendo salva', '⚠ The recording is not being saved');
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
      this.applyDifficulty(this.startingDifficulty());
      this.simulation.setRace(this.side, race);
      registerRaceVariants(this, race);
      applyRaceHudArt(document.documentElement, this.side, race);
      // The game hides still units in forests; training and headless matches keep the old rules.
      this.simulation.forestCover.enabled = true;
      this.simulation.platoons.enabled = true;
      // In a room both players command platoons; the computer does not.
      // The hard computer opponent plays with platoons too.
      this.simulation.platoons.teams = new Set(['blue', 'red']);
      this.visualFog.setSightRule((building, radius) => buildingSight(raceOf(this.simulation.races, building.team), radius));
      this.simulation.gameSpeed = 1;
      if (this.practice) this.startPractice();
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
    // A match taken up again already has its races.
    if (this.room && this.savedRoom) return;
    const choice = !this.room && !this.practice && offersDifficulty(window.location.search, navigator.webdriver, false) && !difficultyFromSearch(window.location.search)
      ? { value: this.pickedDifficulty, onChange: (level: Difficulty) => { this.pickedDifficulty = level; saveDifficulty(level); } }
      : undefined;
    const askRace = () => { close = openRacePicker(pick, showMenu, choice); };
    // Only a game against the computer passes through here: a room goes straight to the race choice.
    const afterPlay = () => {
      if (shouldOfferTutorial(window.location.search, navigator.webdriver, tutorialSkipped())) {
        // The practice has a map of its own, so it is a fresh page with `?treino`.
        close = openTutorial((practice) => { if (practice) window.location.assign(practiceAddress()); else askRace(); }, showMenu);
      }
      else askRace();
    };
    const showMenu = () => {
      close = openMainMenu(afterPlay);
    };
    // Whoever opened a room has already chosen to play.
    if (this.room) askRace();
    else if (this.practice) close = openRacePicker(pick, () => window.location.assign(window.location.pathname));
    else showMenu();
    this.events.once('shutdown', () => close());
  }

  /** Turns the match into the guided practice: nobody attacks, there is money to spend, the balloons guide. */
  private startPractice(): void {
    this.simulation.addResources(this.side, 400, 400, 200);
    // Nobody waits through training; the barracks and the gathering are the lesson.
    this.simulation.production.instantProduction = true;
    document.body.classList.add('practice-match');
    // On a map this small the bases would see each other: the enemy has to be found by exploring.
    const near = (_owner: unknown, radius: number) => Math.min(radius, PRACTICE_SIGHT);
    this.simulation.fog.setSightRule(near);
    this.visualFog.setSightRule(near);
    this.visualFog.forget();
    this.simulation.fog.forget();
    this.simulation.fog.update();
    this.firstSteps?.remove();
    this.firstSteps = null;
    for (const [x, y] of PRACTICE_FOES) this.simulation.instantSpawn(this.foe, 'soldier', x, y);
    this.coach = mountCoach(document.body, (finished) => {
      if (finished) rememberSkip();
      window.location.assign(window.location.pathname);
    });
    this.coachNextAt = 0;
  }

  /** Feeds the practice balloons; at the explore step it brings in two reinforcements. */
  private refreshCoach(): void {
    if (!this.coach || this.time.now < this.coachNextAt) return;
    this.coachNextAt = this.time.now + 300;
    const own = this.simulation.stats.snapshot()[this.side];
    if (this.selection.selectedEntities.some((entity) => entity.team === this.side && entity.category === 'unit' && entity.kind === 'worker')) {
      this.everSelectedWorker = true;
    }
    const enemyBase = this.simulation.entities.get(`${this.foe}-base`);
    if (enemyBase && this.simulation.fog.isEntityVisible(this.side, enemyBase)) this.enemyFound = true;
    const tasks = this.simulation.entities.all()
      .filter((entity) => entity.team === this.side && entity.category === 'unit' && entity.kind === 'worker')
      .map((entity) => this.simulation.economy.taskFor(entity.id));
    const now = this.time.now;
    if (tasks.some((task) => task?.kind === 'gather' && task.resourceKind === 'wood')) this.woodSince ??= now; else this.woodSince = null;
    if (tasks.some((task) => task?.kind === 'mine')) this.goldSince ??= now; else this.goldSince = null;
    // Once learned, a step stays learned even if the worker is later sent elsewhere.
    if (own.woodCollected > 0 || (this.woodSince !== null && now - this.woodSince >= GATHER_LESSON_MS)) this.woodLearned = true;
    if (own.coinsCollected > 0 || (this.goldSince !== null && now - this.goldSince >= GATHER_LESSON_MS)) this.goldLearned = true;
    const barracks = this.simulation.entities.all().filter((entity) => entity.team === this.side && entity.category === 'building' && entity.kind === 'barracks');
    const step = this.coach.update({
      selectedWorker: this.everSelectedWorker,
      woodCollected: this.woodLearned ? 1 : 0,
      coinsCollected: this.goldLearned ? 1 : 0,
      barracksPlaced: barracks.length > 0,
      barracksReady: barracks.some((entity) => entity.category === 'building' && !entity.underConstruction),
      troopsProduced: own.troopsProduced,
      enemyFound: this.enemyFound,
      enemyBaseDown: this.simulation.result?.winner === this.side,
    });
    if (step === 'explore' && !this.coachFoesSpawned) {
      this.coachFoesSpawned = true;
      // Reinforcements to go exploring with; the enemy has been waiting beside his base all along.
      for (const [x, y] of PRACTICE_ALLIES) this.simulation.instantSpawn(this.side, 'soldier', x, y);
    }
  }

  /** Joins the room: from here on the match only advances together with the other player's. */
  private openRoom(code: string): void {
    const map = `${__RTS_BUILD__}:${this.simulation.seed}:${mapLayout.mode}:${mapLayout.water ?? ''}`;
    const kept = loadMatch();
    // A match of another version of the game could not be played again the same way.
    const saved = kept && kept.code === code && kept.side === this.side && kept.map === map ? kept : undefined;
    this.savedRoom = Boolean(saved);
    const room = new Room(this.simulation, {
      saved,
      channel: serverChannel(document.baseURI, code, this.side),
      delay: ONLINE_DELAY_TICKS,
      side: this.side,
      map,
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
      invite.textContent = tr(`Copiar convite da sala ${code}`, `Copy invite for room ${code}`);
      invite.style.cssText = 'margin-top:4px;padding:4px 10px;pointer-events:auto;cursor:pointer';
      invite.addEventListener('click', () => {
        const copied = navigator.clipboard?.writeText(link) ?? Promise.reject(new Error('no clipboard'));
        // Without permission to copy, the address is shown to be copied by hand.
        void copied.then(() => { invite!.textContent = tr('Convite copiado!', 'Invite copied!'); }, () => window.prompt(tr('Envie este endereço:', 'Send this address:'), link));
      });
      badge.append(invite);
      badge.style.zIndex = '130';
    }
    const claim = document.createElement('button');
    claim.type = 'button';
    claim.id = 'btn-room-claim';
    claim.textContent = tr('Encerrar e ficar com a vitória', 'End and claim the victory');
    claim.hidden = true;
    claim.style.cssText = 'margin-top:4px;padding:4px 10px;pointer-events:auto;cursor:pointer';
    claim.addEventListener('click', () => room.claim(performance.now()));
    badge.append(claim);
    document.body.append(badge);
    // Giving up takes a second click, so that a stray one does not end the match.
    const surrender = document.createElement('button');
    surrender.type = 'button';
    surrender.id = 'btn-surrender';
    surrender.textContent = tr('Desistir', 'Surrender');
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
    const keep = () => {
      const snapshot = room.snapshot();
      if (snapshot) storeMatch({ ...snapshot, code, side: this.side, map, savedAt: Date.now() });
      else if (this.simulation.result) forgetMatch(code);
    };
    // A phone may close the game without warning: keep it often, and again on the way out.
    const keeping = window.setInterval(keep, 3000);
    const onVisibility = () => {
      keep();
      room.report(document.hidden ? 'tela em segundo plano' : 'tela de volta');
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', keep);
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
      window.clearInterval(keeping);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', keep);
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
    if (feedback && !first.accepted) feedback.textContent = tr(`Ordem recusada: ${rejection(first.reason)}.`, `Order refused: ${rejection(first.reason)}.`);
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
    if (this.startingDifficulty() === 'hard' || (offersDifficulty(window.location.search, navigator.webdriver, Boolean(this.roomCode)))) {
      this.load.text(IA02_KEY, `${import.meta.env.BASE_URL}${IA02_KEY}.json`);
    }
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
    this.cameras.main.setBackgroundColor('#47aaa7');
    registerBarricadeTextures(this);
    registerUnitVariants(this);
    const area = this.playArea();
    this.cameras.main.setBounds(area.x, area.y, area.width, area.height);
    // The practice island fits on one screen: the whole lesson is in view.
    this.cameras.main.setZoom(this.practice ? this.getMapCoverZoom() : Math.max(START_ZOOM, this.getMapCoverZoom()));
    const [baseX, baseY] = this.map.definition.teamStarts[this.side].base;
    if (this.practice) this.cameras.main.centerOn((PRACTICE_AREA.x0 + PRACTICE_AREA.x1 + 1) / 2 * CELL_SIZE, (PRACTICE_AREA.y0 + PRACTICE_AREA.y1 + 1) / 2 * CELL_SIZE + (this.hudCover().bottom - this.hudCover().top) / 2 / this.cameras.main.zoom);
    else this.cameras.main.centerOn((baseX + 6) * CELL_SIZE, (baseY + 2) * CELL_SIZE);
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
    this.buildWorldAtlas();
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
    this.hudAlerts = new HudAlerts({
      simulation: this.simulation, side: this.side, signal: this.domListeners.signal,
      focus: (cellX, cellY) => this.centerCameraOn(cellX, cellY),
      select: (ids) => { this.selection.selectIds(ids); this.refreshSelection(); },
      alarm: (kind) => this.soundSystem.play(kind === 'units' ? 'enemySpotted' : 'baseUnderAttack'),
    });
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
      this.coach?.remove();
      this.coach = null;
    });

    const soundBtn = document.querySelector<HTMLButtonElement>('#btn-sound-toggle');
    const updateSoundBtn = () => {
      if (!soundBtn) return;
      const on = this.soundSystem.isEnabled();
      soundBtn.textContent = on ? '🔊' : '🔇';
      soundBtn.setAttribute('aria-label', on ? tr('Desativar áudio', 'Mute audio') : tr('Ativar áudio', 'Unmute audio'));
      soundBtn.dataset.tooltipDescription = on ? tr('Os sons estão ativos. Clique para silenciar.', 'Sounds are on. Click to mute.') : tr('O áudio está silenciado. Clique para ativar os sons.', 'Audio is muted. Click to turn sounds on.');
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
      if (DOM_TELEMETRY) document.querySelector('#game')?.setAttribute('data-pointer-world', `${pointerWorld.x.toFixed(2)},${pointerWorld.y.toFixed(2)}`);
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
                ? tr(`Linha de ${count} barricada(s) válida. Custo: ${woodCost} madeira, ${stoneCost} pedra.`, `Line of ${count} barricade(s) valid. Cost: ${woodCost} wood, ${stoneCost} stone.`)
                : tr(`Linha de ${count} barricada(s) inválida: ${rejection(this.barricadeLineValidation?.reason)} (Custo: ${woodCost}m, ${stoneCost}p).`, `Line of ${count} barricade(s) invalid: ${rejection(this.barricadeLineValidation?.reason)} (Cost: ${woodCost}w, ${stoneCost}s).`);
            } else {
              fb.textContent = tr(`Construir Barricada (${woodCost}m, ${stoneCost}p). Clique e arraste para traçar linha.`, `Build Barricade (${woodCost}w, ${stoneCost}s). Click and drag to draw a line.`);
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
          if (fb && fb.textContent !== tr('Posição além do alcance da Base e das vilas tomadas.', 'Position beyond the reach of the Base and captured villages.')) {
            fb.textContent = tr('Posição além do alcance da Base e das vilas tomadas.', 'Position beyond the reach of the Base and captured villages.');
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
              ? tr(`Safe point definido em (${landing.destination.join(', ')}) para ${accepted} unidade(s).`, `Safe point set at (${landing.destination.join(', ')}) for ${accepted} unit(s).`)
              : tr('Safe point indisponível para essa posição.', 'Safe point unavailable for that position.');
          }
        } else if (pointer.button === 2 && feedback) {
          feedback.textContent = tr('Definição de safe point cancelada.', 'Safe point setting cancelled.');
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
            const bLabel = b && b.category === 'building' ? LABELS[b.kind] : tr('Construção', 'Building');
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
                ? tr(`Ponto de reunião da ${bLabel} definido para (${destination.join(', ')}).`, `Rally point for ${bLabel} set to (${destination.join(', ')}).`)
                : tr(`Ponto de reunião indisponível: ${rejection(res.reason)}.`, `Rally point unavailable: ${rejection(res.reason)}.`);
            }
          }
        } else if (pointer.button === 2) {
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = tr('Definição de ponto de reunião cancelada.', 'Rally point setting cancelled.');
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
              ? tr(`Selecione uma unidade ${this.sideWord} para Attack Move.`, `Select a ${this.sideWord} unit for Attack Move.`)
              : accepted > 0
                ? tr(`${accepted} ordem(ns) de Attack Move enviada(s) para (${destination.join(', ')}).`, `${accepted} Attack Move order(s) sent to (${destination.join(', ')}).`)
                : tr(`Attack Move indisponível: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`, `Attack Move unavailable: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`);
          }
        } else if (pointer.button === 2) {
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = tr('Modo Attack Move cancelado.', 'Attack Move mode cancelled.');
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
                        ? tr('Construção de Barricada iniciada.', 'Barricade construction started.')
                        : tr(`Construção de ${this.barricadeLineCells.length} barricadas iniciada!`, `Construction of ${this.barricadeLineCells.length} barricades started!`))
                    : tr(`Construção indisponível: ${rejection(result.reason)}.`, `Construction unavailable: ${rejection(result.reason)}.`);
                }
              } else {
                const feedback = document.querySelector('#command-feedback');
                if (feedback) {
                  feedback.textContent = tr(`Linha de barricadas inválida: ${rejection(this.barricadeLineValidation?.reason)}. Ordem cancelada.`, `Invalid barricade line: ${rejection(this.barricadeLineValidation?.reason)}. Order cancelled.`);
                }
              }
            }
          } else if (pointer.button === 2) {
            const feedback = document.querySelector('#command-feedback');
            if (feedback) feedback.textContent = tr('Modo de construção de barricada cancelado.', 'Barricade building mode cancelled.');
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
              ? tr(`Construção de ${LABELS[this.placementMode.kind]} iniciada em (${gx}, ${gy}).`, `Construction of ${LABELS[this.placementMode.kind]} started at (${gx}, ${gy}).`)
              : tr(`Construção indisponível: ${rejection(result.reason)}.`, `Construction unavailable: ${rejection(result.reason)}.`);
          }
        } else if (pointer.button === 2) {
          const feedback = document.querySelector('#command-feedback');
          if (feedback) feedback.textContent = tr('Modo de construção cancelado.', 'Building mode cancelled.');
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
            ? tr(`Selecione uma unidade ${this.sideWord} para atacar.`, `Select a ${this.sideWord} unit to attack.`)
            : accepted > 0 ? tr(`${accepted} ordem(ns) de ataque contra ${LABELS[clickedEntity.kind]} enviada(s).`, `${accepted} attack order(s) sent against ${LABELS[clickedEntity.kind]}.`)
              : tr(`Ataque indisponível: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`, `Attack unavailable: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`);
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
            ? tr('Arqueiro indo para a torre.', 'Archer heading to the tower.') : tr(`Não foi possível guarnecer a torre: ${rejection(result.reason)}.`, `Could not garrison the tower: ${rejection(result.reason)}.`);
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
              ? tr(`Obra retomada: ${LABELS[clickedEntity.kind]}.`, `Construction resumed: ${LABELS[clickedEntity.kind]}.`)
              : result.reason === 'under-construction' ? tr('Outra unidade já está nesta obra.', 'Another unit is already on this construction.')
                : tr(`Não foi possível retomar a obra: ${rejection(result.reason)}.`, `Could not resume construction: ${rejection(result.reason)}.`);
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
              ? tr(`${acceptedCount > 1 ? `${acceptedCount} construtores iniciando reparo` : tr('Reparo', 'Repair')} de ${LABELS[clickedEntity.kind]} iniciado.`, `${acceptedCount > 1 ? `${acceptedCount} builders starting repair` : 'Repair'} of ${LABELS[clickedEntity.kind]} started.`)
              : tr(`Reparo indisponível: ${lastFailure.accepted ? '' : rejection(lastFailure.reason)}.`, `Repair unavailable: ${lastFailure.accepted ? '' : rejection(lastFailure.reason)}.`);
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
              ? tr(`Ponto de reunião da ${LABELS[selectedBuilding.kind]} definido para (${landing.destination.join(', ')}).`, `Rally point for ${LABELS[selectedBuilding.kind]} set to (${landing.destination.join(', ')}).`)
              : tr(`Ponto de reunião indisponível: ${rejection(res.reason)}.`, `Rally point unavailable: ${rejection(res.reason)}.`);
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
        const workLabel = workType === 'mine' ? tr('mina', 'mining') : workType === 'gather' ? (terrain === 'stone' ? tr('coleta de pedra', 'stone gathering') : tr('coleta', 'gathering')) : tr('movimento', 'move');
        if (feedback) feedback.textContent = results.length === 0
          ? tr(`Selecione uma unidade ${this.sideWord} para mover.`, `Select a ${this.sideWord} unit to move.`)
          : accepted > 0 ? tr(`${accepted} ordem(ns) de ${workLabel} recebida(s) para (${target.join(', ')}).`, `${accepted} ${workLabel} order(s) received for (${target.join(', ')}).`)
            : tr(`Ordem indisponível: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`, `Order unavailable: ${results[0].result.accepted ? '' : rejection(results[0].result.reason)}.`);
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
      if (this.handleAlertKey(event)) return;
      if (key >= '1' && key <= '9') {
        const digit = parseInt(key, 10);
        if (event.ctrlKey) {
          const recorded = this.selection.recordControlGroup(digit);
          const feedback = document.querySelector('#command-feedback');
          if (feedback) {
            feedback.textContent = recorded
              ? tr(`Grupo de controle ${digit} gravado (${this.selection.getControlGroup(digit).length} tropas).`, `Control group ${digit} saved (${this.selection.getControlGroup(digit).length} troops).`)
              : tr(`Grupo de controle ${digit} limpo.`, `Control group ${digit} cleared.`);
          }
          if (recorded) this.soundSystem.play('click');
        } else {
          const selected = this.selection.selectControlGroup(digit, event.shiftKey);
          if (selected) {
            this.soundSystem.play('click');
            const feedback = document.querySelector('#command-feedback');
            if (feedback) {
              feedback.textContent = tr(`Grupo ${digit} selecionado (${this.selection.selectedIds.length} tropas).`, `Group ${digit} selected (${this.selection.selectedIds.length} troops).`);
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
      setMsg(tr('Ambiente de Testes / Sandbox carregado! Recursos extras liberados.', 'Test Environment / Sandbox loaded! Extra resources unlocked.'));
    }

    // 1. Recursos
    document.querySelector('#sb-add-res')?.addEventListener('click', () => {
      this.simulation.addResources(this.side, 5000, 5000, 5000);
      this.refreshTeamStatus();
      setMsg(tr('Sandbox: +5.000 moedas, madeira e pedra adicionados!', 'Sandbox: +5,000 coins, wood and stone added!'));
    }, { signal: this.domListeners.signal });

    document.querySelector('#sb-inf-res')?.addEventListener('click', () => {
      this.simulation.teams[this.side].coins = 99999;
      this.simulation.teams[this.side].wood = 99999;
      this.simulation.teams[this.side].stone = 99999;
      this.refreshTeamStatus();
      setMsg(tr('Sandbox: Recursos definidos para 99.999!', 'Sandbox: resources set to 99,999!'));
    }, { signal: this.domListeners.signal });

    // 2. Produção e Obra Instantânea
    const fastProd = document.querySelector<HTMLInputElement>('#sb-fast-prod');
    fastProd?.addEventListener('change', () => {
      this.simulation.production.instantProduction = !!fastProd.checked;
      setMsg(tr(`Sandbox: Treino instantâneo ${fastProd.checked ? 'ATIVADO' : 'desativado'}.`, `Sandbox: instant training ${fastProd.checked ? 'ON' : 'off'}.`));
    }, { signal: this.domListeners.signal });

    const fastBuild = document.querySelector<HTMLInputElement>('#sb-fast-build');
    fastBuild?.addEventListener('change', () => {
      this.simulation.construction.instantBuild = !!fastBuild.checked;
      setMsg(tr(`Sandbox: Obra instantânea ${fastBuild.checked ? 'ATIVADA' : 'desativada'}.`, `Sandbox: instant building ${fastBuild.checked ? 'ON' : 'off'}.`));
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
        setMsg(tr(`Sandbox: Velocidade ajustada para ${speed}x.`, `Sandbox: speed set to ${speed}x.`));
      }, { signal: this.domListeners.signal });
    }

    // 4. Spawns Instantâneos (Azul)
    const unitSpawns: Array<{ id: string; kind: import('../core/entities/EntityStore').UnitKind }> = [
      { id: '#sb-spawn-soldier', kind: 'soldier' },
      { id: '#sb-spawn-archer', kind: 'archer' },
      { id: '#sb-spawn-shield', kind: 'shieldbearer' },
      { id: '#sb-spawn-scout', kind: 'scout' },
      { id: '#sb-spawn-knight', kind: 'knight' },
      { id: '#sb-spawn-lancer', kind: 'lancer' },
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
          setMsg(tr(`Sandbox: ${LABELS[kind]} ${this.sideWord} gerado em (${u.x}, ${u.y})!`, `Sandbox: ${this.sideWord} ${LABELS[kind]} spawned at (${u.x}, ${u.y})!`));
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
      setMsg(tr(`Sandbox: Esquadrão de 5 soldados ${SIDE_NAMES[this.side].many} gerado na base!`, `Sandbox: squad of 5 ${SIDE_NAMES[this.side].many} soldiers spawned at the base!`));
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
      setMsg(tr('Sandbox: Exército misto de 10 tropas (2 escudeiros, 4 soldados, 2 arqueiros, 2 batedores) gerado!', 'Sandbox: mixed army of 10 troops (2 shieldbearers, 4 soldiers, 2 archers, 2 scouts) spawned!'));
    }, { signal: this.domListeners.signal });

    // 5. Inimigos & IA
    document.querySelector('#sb-spawn-enemy-squad')?.addEventListener('click', () => {
      for (let i = 0; i < 3; i++) {
        const u = this.simulation.instantSpawn(this.foe, 'soldier', 90, 98 + i);
        if (u) this.displayPositions.set(u.id, { x: u.x, y: u.y });
      }
      this.drawEntities();
      setMsg(tr(`Sandbox: 3 soldados inimigos ${SIDE_NAMES[this.foe].many} gerados no centro do mapa!`, `Sandbox: 3 enemy ${SIDE_NAMES[this.foe].many} soldiers spawned at the center of the map!`));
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
      setMsg(tr(`Sandbox: Visão de mapa inteiro ${revealCheck.checked ? 'ATIVADA' : 'desativada'}.`, `Sandbox: full map vision ${revealCheck.checked ? 'ON' : 'off'}.`));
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
      if (fb) fb.textContent = tr(`Postura ${STANCES.find((item) => item.stance === stance)?.name}: ${accepted} unidade(s).`, `Stance ${STANCES.find((item) => item.stance === stance)?.name}: ${accepted} unit(s).`);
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
      if (feedback) feedback.textContent = tr('Sem terra por perto: ordem não aceita.', 'No land nearby: order not accepted.');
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
        ? tr('Clique no mapa para definir o safe point da seleção. Botão direito cancela.', 'Click the map to set the safe point for the selection. Right-click cancels.')
        : tr('Definição de safe point cancelada.', 'Safe point setting cancelled.');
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
        ? tr(`${moved} unidade(s) recuando para o safe point.`, `${moved} unit(s) retreating to the safe point.`)
        : withoutPoint > 0 ? tr('Defina um safe point antes de recuar.', 'Set a safe point before retreating.') : tr('Nada a recuar: já estão no safe point.', 'Nothing to retreat: already at the safe point.');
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
        ? tr('Modo Attack Move ativado: clique com botão esquerdo no mapa para definir o destino. Botão direito cancela.', 'Attack Move mode on: left-click the map to set the destination. Right-click cancels.')
        : tr('Modo Attack Move cancelado.', 'Attack Move mode cancelled.');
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
      if (fb) fb.textContent = tr('Definição de ponto de reunião cancelada.', 'Rally point setting cancelled.');
    } else {
      this.rallyPlacementMode = true;
      this.rallyBuildingId = buildingId;
      this.attackMoveMode = false;
      this.placementMode = null;
      const building = this.simulation.entities.get(buildingId);
      const bLabel = building && building.category === 'building' ? LABELS[building.kind] : tr('Construção', 'Building');
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = tr(`Clique no mapa para definir o Ponto de Reunião da ${bLabel}. Botão direito cancela.`, `Click the map to set the Rally Point for ${bLabel}. Right-click cancels.`);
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
      if (fb) fb.textContent = tr('Vila conquistada! Escolha: Aliar (tropas) ou Colonizar (recursos). A escolha é definitiva.', 'Village captured! Choose: Ally (troops) or Colonize (resources). The choice is final.');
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
    // The practice ends with its own balloon, not the result screen.
    if (this.simulation.result && !this.resultShown && !this.practice) this.showResult();
    // While a reloaded match is played again, its old choices are not asked anew.
    if (this.room?.status(performance.now()) !== 'resuming') this.promptVillageChoice();
    const movementEvents = this.simulation.movement.drainEvents();
    const movementFailures = this.simulation.movement.drainFailures().filter((event) => this.simulation.entities.get(event.unitId)?.team === this.side);
    if (movementFailures.length > 0) {
      const feedback = document.querySelector('#command-feedback');
      const failure = movementFailures[0];
      const failed = this.simulation.entities.get(failure.unitId);
      const name = failed ? LABELS[failed.kind] : tr('unidade', 'unit');
      if (feedback) feedback.textContent = tr(`Marcha interrompida: ${name} · ${rejection(failure.reason)}.`, `March interrupted: ${name} · ${rejection(failure.reason)}.`);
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
      this.hudAlerts?.onHit(event);
      const target = this.simulation.entities.get(event.targetId);
      const attackerX = (event.attackerX + 0.5) * CELL_SIZE;
      const attackerY = (event.attackerY + 0.5) * CELL_SIZE;
      const targetX = (event.targetX + 0.5) * CELL_SIZE;
      const targetY = (event.targetY + 0.5) * CELL_SIZE;
      // A fight is heard only where it can be seen: a sound from the fog would tell where the other player is.
      const heard = this.isWorldPointVisible(this.asTeam(event.attackerTeam), attackerX, attackerY)
        || this.isWorldPointVisible(this.asTeam(event.targetTeam), targetX, targetY);
      if (event.targetId === `${this.side}-base`) {
        this.soundSystem.play('baseUnderAttack'); // the player's own base: always known
      } else if (!heard) {
        // silence
      } else if (target?.category === 'building') {
        this.soundSystem.play('buildingAttack');
      } else if (event.attackerKind === 'archer') {
        this.soundSystem.play('rangedAttack');
      } else {
        this.soundSystem.play('meleeAttack');
      }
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
        const last = this.displayPositions.get(unitId);
        this.displayPositions.delete(unitId);
        // Only a death in sight is heard.
        if (last && this.visualFog.isLive(Math.round(last.x), Math.round(last.y))) this.soundSystem.play('unitDeath');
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
      this.hudAlerts?.refresh();
    }
    this.refreshFirstSteps();
    this.refreshCoach();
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
      if (DOM_TELEMETRY) root?.setAttribute('data-ticks', String(this.simulation.clock.ticks));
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
            aiDebugEl.textContent = `${SIDE_NAMES[this.foe].ai}: ${dbg.decision} (P:${dbg.priority}) · ${dbg.goal} · ${tr('Desejado', 'Wanted')}: C:${dbg.desiredResources.coins} M:${dbg.desiredResources.wood} P:${dbg.desiredResources.stone} · ${tr('Ação', 'Action')}: ${dbg.chosenAction}`;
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
      if (DOM_TELEMETRY) {
        root?.setAttribute('data-zoom', curZoom);
        root?.setAttribute('data-camera-x', curCamX);
        root?.setAttribute('data-camera-y', curCamY);
      }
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
    if (title) title.textContent = victory ? tr('Vitória!', 'Victory!') : tr('Derrota', 'Defeat');
    if (summary) {
      summary.textContent = result.reason === 'surrender' ? (victory ? tr('O adversário desistiu.', 'Your opponent surrendered.') : tr('Você desistiu.', 'You surrendered.'))
        : result.reason === 'abandon' ? tr('O adversário abandonou a partida.', 'Your opponent left the match.')
          : victory ? tr('Você destruiu a base inimiga.', 'You destroyed the enemy base.') : tr('Sua base foi destruída.', 'Your base was destroyed.');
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
        [tr('Tropas produzidas', 'Troops produced'), result.stats.blue.troopsProduced, result.stats.red.troopsProduced],
        [tr('Tropas abatidas', 'Troops killed'), result.stats.blue.troopsKilled, result.stats.red.troopsKilled],
        [tr('Operários produzidos', 'Workers produced'), result.stats.blue.workersProduced, result.stats.red.workersProduced],
        [tr('Operários abatidos', 'Workers killed'), result.stats.blue.workersKilled, result.stats.red.workersKilled],
        [tr('Ouro coletado', 'Gold collected'), Math.floor(result.stats.blue.coinsCollected), Math.floor(result.stats.red.coinsCollected)],
        [tr('Ouro gasto', 'Gold spent'), Math.floor(result.stats.blue.coinsSpent), Math.floor(result.stats.red.coinsSpent)],
        [tr('Madeira coletada', 'Wood collected'), Math.floor(result.stats.blue.woodCollected), Math.floor(result.stats.red.woodCollected)],
        [tr('Madeira gasta', 'Wood spent'), Math.floor(result.stats.blue.woodSpent), Math.floor(result.stats.red.woodSpent)],
        [tr('Pedra coletada', 'Stone collected'), Math.floor(result.stats.blue.stoneCollected), Math.floor(result.stats.red.stoneCollected)],
        [tr('Pedra gasta', 'Stone spent'), Math.floor(result.stats.blue.stoneSpent), Math.floor(result.stats.red.stoneSpent)],
        [tr('Unidades restantes', 'Units left'), result.blueUnits, result.redUnits],
        [tr('Ouro restante', 'Gold left'), Math.floor(result.blueCoins), Math.floor(result.redCoins)],
        [tr('Madeira restante', 'Wood left'), Math.floor(result.blueWood), Math.floor(result.redWood)],
        [tr('Pedra restante', 'Stone left'), Math.floor(result.blueStone), Math.floor(result.redStone)],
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
    const renderer = this.game.renderer;
    const supported = !(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)
      || renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE) >= Math.max(width, height);
    // The texture must exist before the tiles are drawn into it; the tile sprite then
    // stays hidden so the 2400×2400 ground is not painted twice every frame.
    if (supported) this.terrainTexture = this.add.renderTexture(0, 0, width, height).setOrigin(0);
    if (this.textures.exists('tiny-terrain')) {
      this.terrainTiles = this.add.tileSprite(0, 0, width, height, 'tiny-terrain', 'grass').setOrigin(0);
      this.terrainTiles.setTileScale(CELL_SIZE / 64);
      if (this.terrainTexture) {
        this.terrainTexture.draw(this.terrainTiles);
        this.terrainTiles.setVisible(false);
      }
    }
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
    if (unit.kind === 'ambusher') return unit.hidden ? tr(' · Escondido', ' · Hidden') : tr(' · À vista', ' · In plain sight');
    if (unit.kind !== 'hypnotist') return '';
    const tick = this.simulation.clock.ticks;
    if (this.simulation.abilities.channelOf(unit.id, tick)) return tr(' · Hipnotizando', ' · Hypnotizing');
    if (this.simulation.abilities.pursuitOf(unit.id)) return tr(' · Indo até o alvo', ' · Moving to the target');
    const recharge = this.simulation.abilities.rechargeSeconds(unit.id, tick);
    return recharge > 0 ? tr(` · Recarregando (${Math.ceil(recharge)}s)`, ` · Recharging (${Math.ceil(recharge)}s)`)
      : tr(' · Hipnose pronta: clique num inimigo com o botão direito', ' · Hypnosis ready: right-click an enemy');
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
      return tr(`Ordem de hipnose enviada contra ${LABELS[target.kind]}.`, `Hypnosis order sent against ${LABELS[target.kind]}.`);
    }
    let failure: string | null = null;
    for (const hypnotist of hypnotists) {
      const result = this.send({ type: 'hypnotize', team: this.side, unitId: hypnotist.id, targetId: target.id });
      if (result.accepted) {
        this.soundSystem.play('order');
        return this.simulation.abilities.pursuitOf(hypnotist.id)
          ? tr(`Hipnotizador a caminho de ${LABELS[target.kind]}: a hipnose começa a ${RACE_CONFIG.units.hypnotist.range} casas.`, `Hypnotist on the way to ${LABELS[target.kind]}: hypnosis starts at ${RACE_CONFIG.units.hypnotist.range} tiles.`)
          : tr(`Hipnotizando ${LABELS[target.kind]}: mantenha o alvo a até ${RACE_CONFIG.units.hypnotist.range} casas.`, `Hypnotizing ${LABELS[target.kind]}: keep the target within ${RACE_CONFIG.units.hypnotist.range} tiles.`);
      }
      failure ??= tr(`Hipnose indisponível: ${rejection(result.reason)}.`, `Hypnosis unavailable: ${rejection(result.reason)}.`);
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
    return `${this.simulation.upgrades.availableKinds(villageId).join('+') || 'done'}:${job ? (job.delivering ? 'delivery' : 'work') : 'idle'}`;
  }

  /** Where the troops an allied village makes gather after they appear. */
  /** Who raises a building: the selected builder, or, for an order from the village centre, the closest free one. */
  private builderForPlacement(kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower' | 'lookout', at: readonly [number, number]): UnitEntity | null {
    if (this.placementMode?.auto) return pickBuilder(this.simulation, this.side, kind, at);
    return this.selection.selectedEntities.find(
      (e): e is UnitEntity => e.category === 'unit' && e.team === this.side && canBuildKind(e, kind),
    ) ?? null;
  }

  /** Tells the player, on screen, that the order needs a builder they do not have. */
  private warnNoBuilder(kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower' | 'lookout'): void {
    const text = tr(`Você precisa de um operário livre para erguer: ${LABELS[kind]}.`, `You need a free worker to build: ${LABELS[kind]}.`);
    const feedback = document.querySelector('#command-feedback');
    if (feedback) feedback.textContent = text;
    this.showNotice(text);
  }

  /** Tells the player, on screen, that the platoon lock turned an order back. */
  private noticeIfPlatoonBlocked(results: ReadonlyArray<{ unitId: string; result: CommandResult }>): void {
    if (results.some((item) => !item.result.accepted && item.result.reason === 'platoon-defending')) {
      this.showNotice(tr(`Pelotão em defesa: fica a até ${PLATOON.defenseRadius} casas da base. Volte ao ataque para sair.`, `Platoon on defense: stays within ${PLATOON.defenseRadius} tiles of the base. Switch back to attack to leave.`));
      return;
    }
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
  private emergencyKey(): string {
    const { available, free } = this.simulation.production.emergencyWorker(this.side);
    return available ? (free ? ':rescue-free' : ':rescue') : '';
  }

  /** Anti-softlock: with no civilian and no house left, the Base itself trains a worker. */
  private addEmergencyWorkerControl(actionBar: Element, selected: ReadonlyArray<UnitEntity | BuildingEntity>): void {
    const base = selected.find((e): e is BuildingEntity => e.category === 'building' && e.kind === 'base' && e.team === this.side);
    const emergency = this.simulation.production.emergencyWorker(this.side);
    if (!base || !emergency.available) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'btn-produce-worker';
    button.innerHTML = actionLabel('blue-worker', '⛏', tr('Operário de emergência', 'Emergency worker'));
    button.dataset.tooltipTitle = tr('Operário de emergência', 'Emergency worker');
    button.dataset.tooltipDescription = emergency.free
      ? tr('Sem operários nem casa e sem ouro para um: a Base forma um de graça, uma única vez, em o dobro do tempo.', 'No workers, no house and no gold for one: the Base trains one for free, once, in twice the time.')
      : tr('Sem operários nem casa: a Base treina um operário pelo preço normal.', 'No workers and no house: the Base trains a worker at the normal price.');
    button.addEventListener('click', () => {
      const res = this.send({ type: 'produce', team: this.side, buildingId: base.id, unitKind: 'worker' });
      if (res.accepted) this.soundSystem.play('order');
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = res.accepted ? tr('Operário de emergência na fila da Base.', 'Emergency worker queued at the Base.') : tr(`Produção indisponível: ${rejection(res.reason)}.`, `Production unavailable: ${rejection(res.reason)}.`);
      this.refreshSelection();
      this.refreshTeamStatus();
    }, { signal: this.domListeners.signal });
    actionBar.append(button);
  }

  private addCentralBuildControls(actionBar: Element): void {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="action-bar-header">${tr('Construir · o operário livre mais próximo vai', 'Build · the nearest free worker goes')}</div>
      <button id="btn-central-house" type="button">${actionLabel('blue-house', '⌂', tr('Casa', 'House'))}</button>
      <button id="btn-central-barracks" type="button">${actionLabel('blue-barracks', '⚔', tr('Quartel', 'Barracks'))}</button>
      <button id="btn-central-archery" type="button">${actionLabel('blue-archery', '➶', tr('Campo de Tiro', 'Archery'))}</button>
      <button id="btn-central-stable" type="button">${actionLabel('blue-stable', '♞', tr('Estábulo', 'Stable'))}</button>
      <button id="btn-central-barricade" type="button">${actionLabel('blue-barricade', '▰', tr('Barricada', 'Barricade'))}</button>
      <button id="btn-central-tower" type="button">${actionLabel('blue-tower', '♜', tr('Torre', 'Tower'))}</button>
      <button id="btn-central-lookout" type="button">${actionLabel('blue-lookout', '◎', tr('Observação', 'Lookout'))}</button>
    `;
    actionBar.append(...Array.from(wrapper.children));
    const bind = (id: string, kind: 'house' | 'barracks' | 'archery' | 'stable' | 'barricade' | 'tower' | 'lookout', size: number, label: string) => {
      document.querySelector(id)?.addEventListener('click', () => {
        this.soundSystem.play('click');
        this.placementMode = { kind, width: size, height: size, auto: true };
        const fb = document.querySelector('#command-feedback');
        if (fb) fb.textContent = tr(`Clique no mapa para posicionar ${label} (${size}×${size}). Botão direito cancela.`, `Click the map to place ${label} (${size}×${size}). Right-click cancels.`);
      }, { signal: this.domListeners.signal });
    };
    bind('#btn-central-house', 'house', 2, tr('a Casa', 'a House'));
    bind('#btn-central-barracks', 'barracks', 3, tr('o Quartel', 'the Barracks'));
    bind('#btn-central-archery', 'archery', 3, tr('o Campo de Tiro', 'the Archery'));
    bind('#btn-central-stable', 'stable', 3, tr('o Estábulo', 'the Stable'));
    bind('#btn-central-barricade', 'barricade', 1, tr('a Barricada', 'a Barricade'));
    bind('#btn-central-tower', 'tower', 2, tr('a Torre de Vigilância', 'a Watchtower'));
    bind('#btn-central-lookout', 'lookout', 1, tr('o Ponto de Observação', 'the Lookout Post'));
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
    const glyph: Partial<Record<UnitKind, string>> = { soldier: '⚔', archer: '➶', shieldbearer: '⛨', lancer: '↟', knight: '♞' };
    const members = platoon
      ? platoon.memberIds.flatMap((id) => {
          const unit = this.simulation.entities.get(id);
          return unit && unit.category === 'unit' ? [unit] : [];
        })
      : [];
    const header = platoon
      ? tr(`Pelotão ${platoon.id}${platoon.mode === 'defense' ? ' · defesa' : ''} · ${platoon.memberIds.length}/${PLATOON.max}`, `Platoon ${platoon.id}${platoon.mode === 'defense' ? ' · defense' : ''} · ${platoon.memberIds.length}/${PLATOON.max}`)
      : tr('Pelotão', 'Platoon');
    const complete = platoon && this.simulation.platoons.isComplete(platoon)
      ? ` <span class="platoon-bonus">${tr('Pelotão completo · Marcha coesa', 'Full platoon · Cohesive march')}</span>` : '';
    const icons = members.map((m) => {
      const name = `${m.id === platoon?.commanderId ? tr('Comandante: ', 'Commander: ') : ''}${LABELS[m.kind]}`;
      return `<button type="button" class="platoon-member${m.id === platoon?.commanderId ? ' commander' : ''}" data-unit="${m.id}" title="${tr('Selecionar só este', 'Select only this one')} (${name})" aria-label="${name}"><span class="act-art" aria-hidden="true" data-glyph="${glyph[m.kind] ?? '●'}" style="--art: var(--art-blue-${m.kind})"></span></button>`;
    }).join('');
    const eligible = units.filter((u) => canJoinPlatoon(u.kind));
    const single = units.length === 1 && eligible.length === 1 ? units[0] : null;
    const commanderButton = single && platoons.platoonOf(single.id)?.commanderId !== single.id
      ? tr('<button id="btn-set-commander" type="button" title="Abre um pelotão novo: as próximas unidades vão para ele">★ Comandante</button>', '<button id="btn-set-commander" type="button" title="Opens a new platoon: the next units go to it">★ Commander</button>') : '';
    const receiveButton = single && platoons.platoonOf(single.id)?.commanderId === single.id
      ? tr('<button id="btn-set-commander" type="button" title="As próximas unidades entram no pelotão dele">★ Receber novos</button>', '<button id="btn-set-commander" type="button" title="The next units join this commander\'s platoon">★ Get recruits</button>') : '';
    const formButton = eligible.length >= 2 && eligible.length === units.length
      ? tr('<button id="btn-form-platoon" type="button" title="Junta as unidades selecionadas num pelotão novo (até 12)">+ Formar pelotão</button>', '<button id="btn-form-platoon" type="button" title="Groups the selected units into a new platoon (up to 12)">+ Form platoon</button>') : '';
    const retreatButton = platoon
      ? tr('<button id="btn-platoon-retreat" type="button" title="Todos voltam para a base; lá o pelotão volta a receber unidades novas">↩ Recuar</button>', '<button id="btn-platoon-retreat" type="button" title="Everyone returns to the base; there the platoon can take new units again">↩ Retreat</button>') : '';
    const modeButton = platoon
      ? (platoon.mode === 'defense'
        ? tr('<button id="btn-platoon-mode" type="button" title="Volta a poder sair da base">⚔ Atacar</button>', '<button id="btn-platoon-mode" type="button" title="Can leave the base again">⚔ Attack</button>')
        : tr(`<button id="btn-platoon-mode" type="button" title="Fica na área da base (até ${PLATOON.defenseRadius} casas), reage ao que entrar e não persegue para fora">⛨ Defender</button>`, `<button id="btn-platoon-mode" type="button" title="Stays in the base area (up to ${PLATOON.defenseRadius} tiles), reacts to intruders and does not chase outside">⛨ Defend</button>`))
      : '';
    if (!platoon && !commanderButton && !formButton) return '';
    const actions = `${retreatButton}${modeButton}${commanderButton}${receiveButton}${formButton}`;
    return `<section class="ab-group ab-platoon"><div class="action-bar-header">${header}${complete}</div>${icons ? `<div class="platoon-members">${icons}</div>` : ''}<div class="platoon-actions">${actions}</div></section>`;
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
      feedback(res.accepted ? tr('Comandante definido: as próximas unidades entram no pelotão dele.', 'Commander set: the next units join this platoon.') : tr(`Não foi possível: ${rejection(res.reason)}.`, `Not possible: ${rejection(res.reason)}.`));
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-platoon-retreat')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const platoon = this.selectedPlatoon(units);
      if (!platoon) return;
      const res = this.send({ type: 'retreat-platoon', team: this.side, platoonId: platoon.id });
      if (res.accepted) this.soundSystem.play('order');
      feedback(res.accepted ? tr(`Pelotão ${platoon.id} recua para a base e volta a receber unidades novas.`, `Platoon ${platoon.id} retreats to the base and takes new units again.`) : tr(`Não foi possível recuar: ${rejection(res.reason)}.`, `Could not retreat: ${rejection(res.reason)}.`));
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-platoon-mode')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const platoon = this.selectedPlatoon(units);
      if (!platoon) return;
      const mode = platoon.mode === 'defense' ? 'attack' : 'defense';
      const res = this.send({ type: 'set-platoon-mode', team: this.side, platoonId: platoon.id, mode });
      feedback(res.accepted
        ? (mode === 'defense' ? tr(`Pelotão ${platoon.id} em defesa: fica a até ${PLATOON.defenseRadius} casas da base.`, `Platoon ${platoon.id} on defense: stays within ${PLATOON.defenseRadius} tiles of the base.`) : tr(`Pelotão ${platoon.id} volta ao ataque.`, `Platoon ${platoon.id} is back on attack.`))
        : tr(`Não foi possível: ${rejection(res.reason)}.`, `Not possible: ${rejection(res.reason)}.`));
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
    document.querySelector('#btn-form-platoon')?.addEventListener('click', () => {
      this.soundSystem.play('click');
      const res = this.send({ type: 'form-platoon', team: this.side, unitIds: units.map((u) => u.id) });
      if (res.accepted) this.selection.selectIds(units.map((u) => u.id));
      feedback(res.accepted ? tr('Pelotão formado. Clique num membro para selecioná-lo inteiro.', 'Platoon formed. Click a member to select all of it.') : tr(`Não foi possível formar o pelotão: ${rejection(res.reason)}.`, `Could not form the platoon: ${rejection(res.reason)}.`));
      this.refreshSelection();
    }, { signal: this.domListeners.signal });
  }

  private addVillageRallyControls(actionBar: Element, village: BuildingEntity): void {
    const active = this.rallyPlacementMode && this.rallyBuildingId === village.id;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <button id="btn-set-rally" type="button" aria-label="${tr('Definir ponto de reunião', 'Set rally point')}" class="btn-set-rally ${active ? 'active' : ''}">${actionLabel('rally', '⚑', tr('Reunião', 'Rally'))}</button>
      ${village.rallyPoint ? `<button id="btn-clear-rally" type="button" aria-label="${tr('Remover ponto de reunião', 'Remove rally point')}" class="btn-clear-rally">${actionLabel('clear', '×', tr('Remover', 'Remove'))}</button>` : ''}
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
      if (fb) fb.textContent = res.accepted ? tr('Ponto de reunião removido: as tropas voltam a reunir na frente da base.', 'Rally point removed: troops gather in front of the base again.') : tr('Erro ao remover ponto de reunião.', 'Could not remove the rally point.');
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
    if (job) note.textContent = job.delivering ? tr(`Ouro a caminho: ${UPGRADE_NAMES[job.kind]}`, `Gold on the way: ${UPGRADE_NAMES[job.kind]}`) : tr(`Erguendo: ${UPGRADE_NAMES[job.kind]}`, `Building: ${UPGRADE_NAMES[job.kind]}`);
    else if (!kind) note.textContent = tr('Vila totalmente melhorada', 'Village fully upgraded');
    if (job || !kind) {
      actionBar.append(note);
      return;
    }
    // One button per work the village still lacks; the default order only decides which comes first.
    for (const choice of this.simulation.upgrades.availableKinds(villageId)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = choice === kind ? 'btn-village-upgrade' : `btn-village-upgrade-${choice}`;
      button.dataset.upgradeKind = choice;
      button.innerHTML = actionLabel(`blue-${choice === 'goldmine' ? 'house' : choice}`, '⚒', UPGRADE_NAMES[choice]);
      button.dataset.tooltipTitle = UPGRADE_NAMES[choice];
      button.dataset.tooltipDescription = tr(`${UPGRADE_TEXT[choice]} Custa ${RACE_CONFIG.villageUpgrades.cost} de ouro; `, `${UPGRADE_TEXT[choice]} Costs ${RACE_CONFIG.villageUpgrades.cost} gold; `)
        + tr(`a obra começa ${RACE_CONFIG.villageUpgrades.deliverySeconds}s depois do pagamento.`, `work starts ${RACE_CONFIG.villageUpgrades.deliverySeconds}s after payment.`);
      button.append(costBadges(RACE_CONFIG.villageUpgrades.cost, 0, 0));
      button.addEventListener('click', () => {
        const result = this.send({ type: 'village-upgrade', team: this.side, villageId, upgradeKind: choice });
        if (result.accepted) this.soundSystem.play('order');
        const feedback = document.querySelector('#command-feedback');
        if (feedback) feedback.textContent = result.accepted
          ? tr(`Ouro enviado: ${UPGRADE_NAMES[choice]}.`, `Gold sent: ${UPGRADE_NAMES[choice]}.`) : tr(`Melhoria indisponível: ${rejection(result.reason)}.`, `Upgrade unavailable: ${rejection(result.reason)}.`);
        this.refreshSelection();
        this.refreshTeamStatus();
      }, { signal: this.domListeners.signal });
      actionBar.append(button);
    }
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
    this.overlaysSeen.clear();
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
    // Buildings seen before but now out of sight are drawn from their last-seen memory.
    const ghostBuildings = this.visualFog.ghostBuildings();
    const ghostIds = new Set(ghostBuildings.map((ghost) => ghost.id));
    for (const entity of [...visibleEntities, ...ghostBuildings]) {
      const position = entity.category === 'unit' ? this.displayPositions.get(entity.id) ?? entity : entity;
      if (!this.intersectsViewport(position.x, position.y, entity.category === 'building' ? entity.width : 1, entity.category === 'building' ? entity.height : 1)) continue;
      const color = entity.team === 'blue' ? 0x9bdbff : 0xffada9;
      if (entity.category === 'unit') {
        const position = this.displayPositions.get(entity.id) ?? entity;
        const sprite = this.updateUnitSprite(entity, position.x, position.y);
        if (sprite) {
          this.visibleSpriteIds.add(entity.id);
          const ringX = (position.x + 0.5) * CELL_SIZE;
          const ringY = (position.y + 0.96) * CELL_SIZE;
          if (!this.showUnitRing(entity, ringX, ringY)) {
            graphics.lineStyle(1, entity.team === this.side ? 0x3a9f67 : 0xa84b4c, 0.9);
            graphics.strokeEllipse(ringX, ringY, UNIT_VISUALS[entity.kind].visibleWidth + 2, WORLD_VISUAL_METRICS.unitSelectionEllipseHeight);
          }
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
        if (!this.showUnitBar(entity, barX, barY, barW, hpPct)) {
          graphics.fillStyle(0x160f12, 0.9).fillRect(barX, barY, barW, WORLD_VISUAL_METRICS.unitHpBarHeight);
          graphics.fillStyle(entity.team === this.side ? 0x55ff55 : 0xff5555, 0.95)
            .fillRect(barX, barY, Math.max(1, barW * hpPct), WORLD_VISUAL_METRICS.unitHpBarHeight);
        }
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
          if (!ghostIds.has(entity.id) && this.simulation.construction.isBeingRepaired(entity.id)) {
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
    if (DOM_TELEMETRY) {
      const root = document.querySelector('#game');
      root?.setAttribute('data-taunted-ids', tauntedIds.join(','));
      const visibleEnemies = this.visualFog.visibleEntities().filter((entity) => entity.team === this.foe);
      root?.setAttribute('data-visible-enemy-ids', visibleEnemies.map((entity) => entity.id).join(','));
      root?.setAttribute('data-visible-enemy-positions', visibleEnemies.filter((entity) => entity.category === 'unit').map((entity) => {
        const position = this.displayPositions.get(entity.id) ?? entity;
        return `${entity.id}:${position.x.toFixed(2)},${position.y.toFixed(2)}`;
      }).join(';'));
    }
    this.tidyVillageBuilders();
    this.releaseUnusedOverlays();
    for (const [id, sprite] of this.entitySprites) {
      if (!this.simulation.entities.get(id) && !ghostIds.has(id)) {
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

  /** Draws the small shared primitives once into one texture so rings and life bars batch with the sprites. */
  private buildWorldAtlas(): void {
    const renderer = this.game.renderer;
    const max = renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer
      ? renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE) as number : 2048;
    const items: AtlasItem[] = [{
      name: 'pixel-white', width: 4, height: 4,
      draw: (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 4, 4); },
    }];
    for (const kind of Object.keys(UNIT_VISUALS) as UnitKind[]) {
      const width = Math.ceil(UNIT_VISUALS[kind].visibleWidth + 2) + 2;
      const height = Math.ceil(WORLD_VISUAL_METRICS.unitSelectionEllipseHeight) + 2;
      for (const [owner, color] of [['own', '#3a9f67'], ['foe', '#a84b4c']] as const) {
        items.push({
          name: `ring-${owner}-${kind}`, width, height,
          draw: (ctx) => {
            ctx.strokeStyle = color;
            ctx.globalAlpha = 0.9;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.ellipse(width / 2, height / 2, (UNIT_VISUALS[kind].visibleWidth + 2) / 2, WORLD_VISUAL_METRICS.unitSelectionEllipseHeight / 2, 0, 0, Math.PI * 2);
            ctx.stroke();
          },
        });
      }
    }
    this.worldAtlas = WorldAtlas.build(this, 'world-atlas', items, max);
  }

  private overlayFor(id: string): { ring: Phaser.GameObjects.Image; barBack: Phaser.GameObjects.Image; barFill: Phaser.GameObjects.Image } {
    let overlay = this.unitOverlays.get(id);
    if (!overlay) {
      const make = () => this.add.image(0, 0, 'world-atlas', 'pixel-white').setOrigin(0, 0)
        .setDepth(WORLD_LAYER_DEPTHS.entityOverlays).setVisible(false);
      overlay = { ring: make().setOrigin(0.5, 0.5), barBack: make().setTint(0x160f12).setAlpha(0.9), barFill: make().setAlpha(0.95) };
      this.unitOverlays.set(id, overlay);
    }
    return overlay;
  }

  /** Returns false when the atlas is unavailable so the caller draws the vector fallback. */
  private showUnitRing(entity: UnitEntity, x: number, y: number): boolean {
    const frame = `ring-${entity.team === this.side ? 'own' : 'foe'}-${entity.kind}`;
    if (!this.worldAtlas?.has(frame)) return false;
    this.overlaysSeen.add(entity.id);
    this.overlayFor(entity.id).ring.setFrame(frame).setPosition(x, y).setVisible(true);
    return true;
  }

  private showUnitBar(entity: UnitEntity, x: number, y: number, width: number, pct: number): boolean {
    if (!this.worldAtlas?.has('pixel-white')) return false;
    this.overlaysSeen.add(entity.id);
    const overlay = this.overlayFor(entity.id);
    const height = WORLD_VISUAL_METRICS.unitHpBarHeight;
    overlay.barBack.setPosition(x, y).setDisplaySize(width, height).setVisible(true);
    overlay.barFill.setTint(entity.team === this.side ? 0x55ff55 : 0xff5555)
      .setPosition(x, y).setDisplaySize(Math.max(1, width * pct), height).setVisible(true);
    return true;
  }

  /** Hides overlays of units not drawn in this pass and frees those of units that are gone. */
  private releaseUnusedOverlays(): void {
    for (const [id, overlay] of this.unitOverlays) {
      if (!this.simulation.entities.get(id)) {
        overlay.ring.destroy(); overlay.barBack.destroy(); overlay.barFill.destroy();
        this.unitOverlays.delete(id);
      } else if (!this.overlaysSeen.has(id) && (overlay.barBack.visible || overlay.ring.visible)) {
        overlay.ring.setVisible(false); overlay.barBack.setVisible(false); overlay.barFill.setVisible(false);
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
      else {
        const work = this.simulation.construction.taskFor(unit.id);
        if (work?.phase === 'building' || work?.phase === 'repairing') state = 'build';
      }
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
    // A worker swaps to the builder's hat sheet only while it raises or repairs (unless its race paints its own worker).
    const unitRace = raceOf(this.simulation.races, unit.team);
    const wearsBuilderHat = !hasRaceVariant(unitRace, unit.kind)
      && (unit.kind === 'builder' || (unit.kind === 'worker' && state === 'build'));
    const builderKey = wearsBuilderHat ? builderUnitSheetKey(unit.team, state) : null;
    const hatOn = !!builderKey && this.textures.exists(builderKey);
    const key = hatOn
      ? builderKey : availableUnitKey(this, unit.team, unit.kind, state, unitRace);
    if (!key) return null;
    const visual = UNIT_VISUALS[unit.kind];
    let sprite = this.entitySprites.get(unit.id);
    if (!sprite) {
      sprite = this.add.image(0, 0, key).setOrigin(0.5, visual.originY);
      this.entitySprites.set(unit.id, sprite);
    } else if (sprite.texture.key !== key) sprite.setTexture(key);
    // An attack always begins at frame zero, rather than at an arbitrary global-clock frame.
    // This makes attack cues consistent while damage timing stays wholly in the simulation.
    const frames = frameCount(hatOn ? 'builder' : unit.kind, state);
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
      : building.kind === 'stable' && building.team !== 'neutral' ? stableTexture(this, building.team)
      : building.kind === 'lookout' && building.team !== 'neutral' ? lookoutTexture(this, building.team)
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
      const fromVisible = this.visualFog.isLive(Math.floor(fx.fromX / CELL_SIZE), Math.floor(fx.fromY / CELL_SIZE));
      const toVisible = this.visualFog.isLive(Math.floor(fx.toX / CELL_SIZE), Math.floor(fx.toY / CELL_SIZE));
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
        if (!this.visualFog.isLive(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE))) {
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
    if (team === this.foe && !this.visualFog.isLive(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE))) return;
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
    return team === this.side || this.visualFog.isLive(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE));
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
    // Three looks: unknown is dense fog, explored a light veil, visible clear. The mask only changes
    // when some cell changes state, the memory is wiped or full-map vision toggles; other updates skip the GPU upload.
    if (this.fogMaskRevision !== this.visualFog.stateRevision || this.fogMaskRevealAll !== this.visualFog.revealAll) {
      this.fogMaskRevision = this.visualFog.stateRevision;
      this.fogMaskRevealAll = this.visualFog.revealAll;
      const pixels = this.fogPixels;
      // Desaturada e translúcida: a névoa cobre o terreno sem virar um bloco preto.
      const FOG_PIXEL = ((Math.round(0.74 * 255) << 24) | (0x5c << 16) | (0x50 << 8) | 0x24) >>> 0;
      // Explored: a softer, darker-cool veil over terrain already seen but out of current sight.
      const EXPLORED_PIXEL = ((Math.round(0.32 * 255) << 24) | (0x3a << 16) | (0x34 << 8) | 0x2a) >>> 0;
      let ptr = 0;
      for (let y = 0; y < this.map.height; y += 1) {
        for (let x = 0; x < this.map.width; x += 1, ptr += 1) {
          const state = this.visualFog.rawState(x, y);
          pixels[ptr] = state === 0 ? FOG_PIXEL : state === 1 ? EXPLORED_PIXEL : 0;
        }
      }
      this.fogTexture.getContext().putImageData(this.fogImageData, 0, 0);
      this.fogTexture.refresh();
    }
    const { visible: visibleCount, explored: exploredCount } = this.visualFog.countStates();
    if (visibleCount !== this.lastVisibleCount || exploredCount !== this.lastExploredCount) {
      this.lastVisibleCount = visibleCount;
      this.lastExploredCount = exploredCount;
      const root = document.querySelector('#game');
      root?.setAttribute('data-visible-cells', String(visibleCount));
      root?.setAttribute('data-explored-cells', String(exploredCount));
      const fogStatus = document.querySelector('#fog-status');
      if (fogStatus) fogStatus.textContent = tr(`Visíveis: ${visibleCount} · exploradas: ${exploredCount}`, `Visible: ${visibleCount} · explored: ${exploredCount}`);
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
      count.textContent = selected.length === 0 ? tr('Nenhuma seleção', 'Nothing selected')
        : selected.length === 1 ? LABELS[first.kind]
          : grouped.size === 1 ? groupSummary : tr(`${selected.length} unidades`, `${selected.length} units`);
      count.removeAttribute('data-tooltip-title');
      count.removeAttribute('data-tooltip-description');
      if (selected.length === 1) {
        count.dataset.tooltipTitle = LABELS[first.kind];
        count.dataset.tooltipDescription = first.category === 'unit'
          ? (() => {
            const stats = BALANCE.units[first.kind];
            return tr(`Vida ${Math.round(first.hp)}/${first.maxHp}; dano ${stats.damage}; alcance ${stats.range}; movimento ${stats.movement} casas/s; visão ${stats.vision}.`, `HP ${Math.round(first.hp)}/${first.maxHp}; damage ${stats.damage}; range ${stats.range}; speed ${stats.movement} tiles/s; vision ${stats.vision}.`);
          })()
          : (() => {
            const stats = BALANCE.buildings[first.kind];
            const rally = first.rallyPoint ? tr(` Ponto de reunião: ${first.rallyPoint[0]}, ${first.rallyPoint[1]}.`, ` Rally point: ${first.rallyPoint[0]}, ${first.rallyPoint[1]}.`) : '';
            const queue = this.simulation.production.queueFor(first.id);
            const queueStatus = queue.length > 0 ? tr(` Fila: ${queue.map((item) => LABELS[item.unitKind]).join(', ')}.`, ` Queue: ${queue.map((item) => LABELS[item.unitKind]).join(', ')}.`) : '';
            const vision = first.kind === 'tower' ? tr(`${BALANCE.buildings.tower.vision} casas e detecção de batedores`, `${BALANCE.buildings.tower.vision} tiles and scout detection`) : tr(`${stats.vision} casas`, `${stats.vision} tiles`);
            return tr(`Vida ${Math.round(first.hp)}/${first.maxHp}; visão ${vision}.${rally}${queueStatus}`, `HP ${Math.round(first.hp)}/${first.maxHp}; vision ${vision}.${rally}${queueStatus}`);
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
          const state = this.simulation.garrisons.isHeadingTo(first.id) ? tr('Indo para a torre', 'Heading to the tower')
            : this.simulation.tauntHolding(first) ? tr('Provocado pelo escudeiro', 'Taunted by the shieldbearer')
            : reaction ? (reaction.targetId ? tr('Em combate', 'In combat') : tr('Voltando à posição', 'Returning to position'))
            : engagement || target ? tr('Em combate', 'In combat')
            : buildTask ? tr('Construindo', 'Building')
              : task ? task.kind === 'mine' ? tr('Minerando ouro', 'Mining gold') : tr(`Coletando ${task.resourceKind === 'stone' ? 'pedra' : 'madeira'}`, `Gathering ${task.resourceKind === 'stone' ? 'stone' : 'wood'}`)
                : first.moveTarget ? tr('Movendo', 'Moving') : tr('Parado', 'Idle');
          const stance = first.team === this.side ? ` · ${STANCES.find((item) => item.stance === first.stance)?.name}` : '';
          details.textContent = `${health} · ${state}${stance}${this.abilityStatus(first)}`;
        } else {
          const build = first.underConstruction
            ? tr(` · ${Math.round(first.buildProgressTicks / Math.max(1, first.buildTotalTicks) * 100)}% concluída`, ` · ${Math.round(first.buildProgressTicks / Math.max(1, first.buildTotalTicks) * 100)}% complete`)
            : '';
          const garrison = first.kind !== 'tower' || first.underConstruction || first.team !== this.side ? ''
            : first.garrison
              ? tr(` · Arqueiro na torre (alcance ${TOWER_GARRISON.range}, dano ${TOWER_GARRISON.damage})`, ` · Archer in tower (range ${TOWER_GARRISON.range}, damage ${TOWER_GARRISON.damage})`)
              : tr(' · Sem arqueiro: selecione um e clique na torre com o botão direito', ' · No archer: select one and right-click the tower');
          details.textContent = `${health}${build}${garrison}`;
        }
      } else details.textContent = tr('Selecione uma unidade ou estrutura para ver seus detalhes.', 'Select a unit or structure to see its details.');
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
          const names: Record<FormationType, string> = { line: tr('Linha', 'Line'), wedge: tr('Cunha', 'Wedge'), block: tr('Bloco', 'Block'), 'double-rank': tr('Duas fileiras', 'Two ranks') };
          add(tr('Formação', 'Formation'), names[formation]);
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
          : `${building.kind}:${building.id}:${building.underConstruction ? 'building' : 'ready'}:${rallyKey}:${rallyModeKey}${garrisonKey}${building.kind === 'base' ? this.emergencyKey() : ''}`;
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
          ? tr('Selecione uma unidade ou estrutura para ver os comandos disponíveis.', 'Select a unit or structure to see the available commands.')
          : tr('Esta seleção não possui comandos disponíveis.', 'This selection has no available commands.');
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
              <button id="btn-attack-move" type="button" class="btn-attack-move ${this.attackMoveMode ? 'active' : ''}">${actionLabel('sword', '⚔', tr('Atacar e mover', 'Attack move'))}</button>
              ${stanceButtons(sharedStance(ownUnits))}
            </div></section>
            <section class="ab-group ab-safe"><div class="action-bar-header">Safe point</div><div class="ab-row">
              <button id="btn-set-safe-point" type="button" aria-label="${tr('Definir safe point', 'Set safe point')}" class="btn-set-rally ${this.safePointPlacementMode ? 'active' : ''}">${actionLabel('rally', '⚑', tr('Definir', 'Set'))}</button>
              <button id="btn-retreat-safe-point" type="button" aria-label="${tr('Recuar para o safe point', 'Retreat to the safe point')}">${actionLabel('rally', '↩', tr('Recuar', 'Retreat'))}</button>
            </div></section>
            <p class="action-hint-line">${tr('Para construir, clique na base.', 'To build, click the base.')}</p>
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
              <button id="btn-attack-move" type="button" class="btn-attack-move ${this.attackMoveMode ? 'active' : ''}">${actionLabel('sword', '⚔', tr('Atacar e mover', 'Attack move'))}</button>
              ${stanceButtons(sharedStance(ownUnits))}
            </div></section>
            ${this.platoonPanelHtml(ownUnits)}
            ${militaryCount >= 2 ? `
              <section class="ab-group ab-formation"><div class="action-bar-header">${tr('Formação', 'Formation')}</div>
              <div class="formation-buttons">
                <button id="btn-formation-none" type="button" class="btn-formation btn-formation-none ${currentFmt === null ? 'active' : ''}"><span class="fmt-art fmt-none" aria-hidden="true"></span><span class="act-name">${tr('Livre', 'Free')}</span></button>
                <button id="btn-formation-line" type="button" class="btn-formation ${currentFmt === 'line' ? 'active' : ''}"><span class="fmt-art fmt-line" aria-hidden="true"></span><span class="act-name">${tr('Linha', 'Line')}</span></button>
                <button id="btn-formation-wedge" type="button" class="btn-formation ${currentFmt === 'wedge' ? 'active' : ''}"><span class="fmt-art fmt-wedge" aria-hidden="true"></span><span class="act-name">${tr('Cunha', 'Wedge')}</span></button>
                <button id="btn-formation-block" type="button" class="btn-formation ${currentFmt === 'block' ? 'active' : ''}"><span class="fmt-art fmt-block" aria-hidden="true"></span><span class="act-name">${tr('Bloco', 'Block')}</span></button>
                <button id="btn-formation-double-rank" type="button" class="btn-formation ${currentFmt === 'double-rank' ? 'active' : ''}"><span class="fmt-art fmt-double-rank" aria-hidden="true"></span><span class="act-name">${tr('2 fileiras', '2 ranks')}</span></button>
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
              if (fb) fb.textContent = tr('Modo Livre selecionado (sem formação). Movimentação e ataque livres.', 'Free Mode selected (no formation). Free movement and attack.');
              this.refreshSelection();
            }, { signal: this.domListeners.signal });
            const bindFormation = (id: string, fmt: FormationType, label: string) => {
              document.querySelector(id)?.addEventListener('click', () => {
                this.soundSystem.play('click');
                this.selection.setFormation(fmt);
                const fb = document.querySelector('#command-feedback');
                if (fb) fb.textContent = tr(`Formação ${label} selecionada. Clique com o botão direito para movimentar.`, `${label} formation selected. Right-click to move.`);
                this.refreshSelection();
              }, { signal: this.domListeners.signal });
            };
            bindFormation('#btn-formation-line', 'line', tr('Linha', 'Line'));
            bindFormation('#btn-formation-wedge', 'wedge', tr('Cunha', 'Wedge'));
            bindFormation('#btn-formation-block', 'block', tr('Bloco', 'Block'));
            bindFormation('#btn-formation-double-rank', 'double-rank', tr('Duas Fileiras', 'Two Ranks'));
          }
        } else if (targetMode.startsWith('base:')) {
          actionBar.removeAttribute('hidden');
          actionBar.innerHTML = '';
          this.addEmergencyWorkerControl(actionBar, selected);
          this.addCentralBuildControls(actionBar);
        } else if (targetMode.startsWith('house:')) {
          const house = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.kind === 'house' && e.team === this.side) ?? selected[0]) as BuildingEntity;
          actionBar.removeAttribute('hidden');
          if (house.underConstruction) {
            actionBar.setAttribute('hidden', '');
            actionBar.innerHTML = '';
          } else {
            actionBar.innerHTML = `
              <div class="action-bar-header">${tr('Treinar', 'Train')}</div>
              <button id="btn-produce-worker" type="button">${actionLabel('blue-worker', '⛏', tr('Operário', 'Worker'))}</button>
              <div class="secondary-actions">
                <button id="btn-set-rally" type="button" aria-label="${tr('Definir ponto de reunião', 'Set rally point')}" class="btn-set-rally ${this.rallyPlacementMode && this.rallyBuildingId === house.id ? 'active' : ''}">${actionLabel('rally', '⚑', tr('Reunião', 'Rally'))}</button>
                ${house.rallyPoint ? `<button id="btn-clear-rally" type="button" aria-label="${tr('Remover ponto de reunião', 'Remove rally point')}" class="btn-clear-rally">${actionLabel('clear', '×', tr('Remover', 'Remove'))}</button>` : ''}
              </div>
              <div id="queue-info-label" class="queue-info"></div>
            `;
            document.querySelector('#btn-produce-worker')?.addEventListener('click', () => {
              const res = this.send({ type: 'produce', team: this.side, buildingId: house.id, unitKind: 'worker' });
              if (res.accepted) this.soundSystem.play('order');
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? tr('Operário adicionado à fila de produção.', 'Worker added to the production queue.') : tr(`Produção indisponível: ${rejection(res.reason)}.`, `Production unavailable: ${rejection(res.reason)}.`);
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
              if (fb) fb.textContent = res.accepted ? tr('Ponto de reunião removido.', 'Rally point removed.') : tr('Erro ao remover ponto de reunião.', 'Could not remove the rally point.');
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
            // What a building trains comes from balance.v1.json; a village's barracks trains every troop.
            const unique = uniqueUnitOf(this.simulation.races[this.side]);
            const troops = (barracks.outpost !== undefined ? allTrainableTroops(unique) : troopsOf(barracks.kind as TrainingKind, unique))
              .filter((kind) => kind !== unique);
            const makesUnique = !!unique && (barracks.outpost !== undefined || troopsOf(barracks.kind as TrainingKind, unique).includes(unique));
            const troopButtons = troops.map((kind) => {
              const look = TROOP_BUTTONS[kind];
              return look ? `<button id="btn-produce-${kind}" type="button">${actionLabel(`blue-${kind}`, look.glyph, look.label())}</button>` : '';
            }).join('');
            actionBar.innerHTML = `
              <div class="action-bar-header">${tr('Treinar', 'Train')}</div>
              ${troopButtons}
              ${makesUnique ? this.uniqueUnitButton() : ''}
              <div class="secondary-actions">
                <button id="btn-set-rally" type="button" aria-label="${tr('Definir ponto de reunião', 'Set rally point')}" class="btn-set-rally ${this.rallyPlacementMode && this.rallyBuildingId === barracks.id ? 'active' : ''}">${actionLabel('rally', '⚑', tr('Reunião', 'Rally'))}</button>
                ${barracks.rallyPoint ? tr(`<button id="btn-clear-rally" type="button" aria-label="${tr('Remover ponto de reunião', 'Remove rally point')}" class="btn-clear-rally">${actionLabel('clear', '×', tr('Remover', 'Remove'))}</button>`, 'Remove') : ''}
              </div>
              <div id="queue-info-label" class="queue-info"></div>
            `;
            const bindProduce = (id: string, kind: UnitKind) => {
              document.querySelector(id)?.addEventListener('click', () => {
                const res = this.send({ type: 'produce', team: this.side, buildingId: barracks.id, unitKind: kind });
                if (res.accepted) this.soundSystem.play('order');
                const fb = document.querySelector('#command-feedback');
                if (fb) fb.textContent = res.accepted ? tr(`${LABELS[kind]} adicionado à fila de produção.`, `${LABELS[kind]} added to the production queue.`) : tr(`Produção indisponível: ${rejection(res.reason)}.`, `Production unavailable: ${rejection(res.reason)}.`);
                this.refreshSelection();
                this.refreshTeamStatus();
              }, { signal: this.domListeners.signal });
            };
            for (const kind of troops) bindProduce(`#btn-produce-${kind}`, kind);
            if (unique && makesUnique) bindProduce('#btn-produce-unique', unique);
            document.querySelector('#btn-set-rally')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              this.toggleRallyPlacementMode(barracks.id);
            }, { signal: this.domListeners.signal });
            document.querySelector('#btn-clear-rally')?.addEventListener('click', () => {
              this.soundSystem.play('click');
              const res = this.send({ type: 'set-rally-point', team: this.side, buildingId: barracks.id, point: null });
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? tr('Ponto de reunião removido.', 'Rally point removed.') : tr('Erro ao remover ponto de reunião.', 'Could not remove the rally point.');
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
              <div class="action-bar-header">${tr(`Escolha definitiva: aliar (${offer.levy.count} tropas repostas) ou colonizar (${colonizeText(offer)})`, `Final choice: ally (${offer.levy.count} replenished troops) or colonize (${colonizeText(offer)})`)}</div>
              <button id="btn-village-ally" type="button" title="${tr('Aliar: tropas da vila se juntam ao seu exército', 'Ally: village troops join your army')}">${actionLabel('blue-soldier', '⚔', tr('Aliar', 'Ally'))}</button>
              <button id="btn-village-colonize" type="button" title="${tr('Colonizar: a vila rende recursos', 'Colonize: the village yields resources')}">${actionLabel('blue-house', '⛏', tr('Colonizar', 'Colonize'))}</button>
            `;
            const bindChoice = (id: string, choice: 'ally' | 'colonize') => {
              document.querySelector(id)?.addEventListener('click', () => {
                const res = this.send({ type: 'village-choice', team: this.side, villageId: village.id, choice });
                if (res.accepted) this.soundSystem.play('order');
                const fb = document.querySelector('#command-feedback');
                if (fb) fb.textContent = res.accepted
                  ? (choice === 'ally' ? tr('Vila aliada: as tropas dela se juntam ao seu exército.', 'Village allied: its troops join your army.')
                    : offer.income ? tr('Vila colonizada: ela passa a render recursos.', 'Village colonized: it now yields resources.') : tr('Santuário aberto: a aura cura suas tropas.', 'Sanctuary opened: the aura heals your troops.'))
                  : tr('Não foi possível escolher agora.', 'Cannot choose right now.');
                this.refreshSelection();
              }, { signal: this.domListeners.signal });
            };
            bindChoice('#btn-village-ally', 'ally');
            bindChoice('#btn-village-colonize', 'colonize');
          } else {
            const text = state?.choice === 'ally' ? tr(`Vila aliada: ${state.levy.size}/${offer.levy.count} tropas`, `Allied village: ${state.levy.size}/${offer.levy.count} troops`)
              : state?.choice === 'colonize' ? tr(`Vila colonizada: ${colonizeText(offer)}`, `Colonized village: ${colonizeText(offer)}`) : tr('Vila', 'Village');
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
              <div class="action-bar-header">${tr('Guarnição', 'Garrison')}</div>
              <button id="btn-ungarrison" type="button">${actionLabel('blue-archer', '➶', tr('Retirar arqueiro', 'Remove archer'))}</button>
            `;
            document.querySelector('#btn-ungarrison')?.addEventListener('click', () => {
              const res = this.send({ type: 'ungarrison', team: this.side, buildingId: tower.id });
              if (res.accepted) this.soundSystem.play('order');
              const fb = document.querySelector('#command-feedback');
              if (fb) fb.textContent = res.accepted ? tr('Arqueiro saiu da torre.', 'The archer left the tower.') : tr(`Não foi possível retirar: ${rejection(res.reason)}.`, `Could not remove: ${rejection(res.reason)}.`);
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
            ? tr('Selecione uma unidade ou estrutura para ver os comandos disponíveis.', 'Select a unit or structure to see the available commands.')
            : first?.category === 'building' && first.underConstruction
              ? tr('Os comandos ficam disponíveis quando a construção terminar.', 'Commands become available when construction finishes.')
              : tr('Esta seleção não possui comandos disponíveis.', 'This selection has no available commands.');
        }
      }

      if (targetMode.includes(':building:')) {
        const building = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.team === this.side) ?? selected[0]) as BuildingEntity;
        if (building) {
          const rem = Math.ceil((building.buildTotalTicks - building.buildProgressTicks) / TICKS_PER_SECOND);
          const label = document.querySelector('#build-progress-label');
          if (label) label.textContent = tr(`${LABELS[building.kind]} em construção... (${rem}s restantes)`, `${LABELS[building.kind]} under construction... (${rem}s left)`);
        }
      } else if (targetMode.includes(':ready:') && !targetMode.startsWith('base:')) {
        const building = (selected.find((e): e is BuildingEntity => e.category === 'building' && e.team === this.side) ?? selected[0]) as BuildingEntity;
        if (building) {
          const queue = this.simulation.production.queueFor(building.id);
          const queueStr = queue.length > 0
            ? tr(`Fila: ${queue.map((item, i) => `${LABELS[item.unitKind]} (${i === 0 ? Math.ceil((item.totalTicks - item.progressTicks) / TICKS_PER_SECOND) + 's' : 'na fila'})`).join(', ')}`, `Queue: ${queue.map((item, i) => `${LABELS[item.unitKind]} (${i === 0 ? Math.ceil((item.totalTicks - item.progressTicks) / TICKS_PER_SECOND) + 's' : tr('na fila', 'queued')})`).join(', ')}`)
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
        view0.bars.push({ icon: 'hammer', glyph: '⚒', label: tr(`Obra ${Math.round(ratio * 100)}%`, `Work ${Math.round(ratio * 100)}%`), ratio });
      } else if (first.team === this.side) {
        const queue = this.simulation.production.queueFor(first.id);
        if (queue.length > 0) {
          const current = queue[0];
          view0.bars.push({
            icon: `blue-${current.unitKind}`, glyph: LABELS[current.unitKind].charAt(0),
            label: tr(`Treinando ${LABELS[current.unitKind]}`, `Training ${LABELS[current.unitKind]}`), ratio: ratioOf(current.progressTicks, current.totalTicks),
          });
          view0.pieces = queue.slice(1, 6).map((item) => ({ icon: `blue-${item.unitKind}`, label: LABELS[item.unitKind] }));
          if (view0.pieces.length > 0) view0.piecesLabel = tr('Na fila', 'Queued');
        }
        if (first.kind === 'tower') {
          view0.chips.push(first.garrison
            ? { icon: 'sword', glyph: '⚔', label: tr('Arqueiro na torre', 'Archer in tower'), tone: 'good' }
            : { icon: null, glyph: '!', label: tr('Sem arqueiro', 'No archer'), tone: 'warn' });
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
    const entityRace = first.category === 'unit' ? raceOf(this.simulation.races, first.team) : null;
    const artTag = `${entityRace ?? 'base'}-${first.team}-${first.kind}`;
    if (portrait.dataset.art !== artTag) {
      portrait.dataset.art = artTag;
      portrait.dataset.glyph = LABELS[first.kind].charAt(0);
      portrait.dataset.team = first.team;
      const artVar = entityRace && hasRaceVariant(entityRace, first.kind)
        ? `var(--art-${entityRace}-${first.team}-${first.kind}, var(--art-${first.team}-${first.kind}))`
        : `var(--art-${first.team}-${first.kind})`;
      portrait.style.setProperty('--art', artVar);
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

  /** `.` next idle worker, `,` idle barracks, Space last attack. Returns true when the key was ours. */
  private handleAlertKey(event: KeyboardEvent): boolean {
    const wanted = event.key === '.' ? 'worker' : event.key === ',' ? 'barracks' : event.key === ' ' ? 'alert' : null;
    if (!wanted || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return false;
    if (isPauseOpen() || document.querySelector<HTMLDialogElement>('#help-dialog')?.open || !this.hudAlerts) return false;
    event.preventDefault();
    if (wanted === 'alert') (document.activeElement as HTMLElement | null)?.blur?.();
    const feedback = document.querySelector('#command-feedback');
    const done = wanted === 'worker' ? this.hudAlerts.jumpToIdleWorker()
      : wanted === 'barracks' ? this.hudAlerts.jumpToIdleBarracks() : this.hudAlerts.jumpToAlert();
    if (done) this.soundSystem.play('click');
    else if (feedback) {
      feedback.textContent = wanted === 'worker' ? tr('Nenhum trabalhador ocioso.', 'No idle workers.')
        : wanted === 'barracks' ? tr('Nenhum quartel parado.', 'No idle barracks.')
          : tr('Nenhum ataque recente.', 'No recent attacks.');
    }
    return true;
  }

  private refreshSelection(): void {
    this.drawSelectionVisuals();
    this.refreshSelectionDOM();
  }

  private decorateActionBar(actionBar: Element): void {
    const unitDetails: Record<string, { kind: UnitKind; description: string }> = {
      'btn-produce-worker': { kind: 'worker', description: tr(`Coleta madeira e pedra, minera ouro (${BALANCE.economy.mine.coinsPerCycle} moedas a cada ${BALANCE.economy.mine.cycleSeconds}s), constrói todas as estruturas (casas, quartéis, barricadas, torres) e repara.`, `Gathers wood and stone, mines gold (${BALANCE.economy.mine.coinsPerCycle} coins every ${BALANCE.economy.mine.cycleSeconds}s), builds every structure (houses, barracks, barricades, towers) and repairs.`) },
      'btn-produce-soldier': { kind: 'soldier', description: tr('Infantaria de combate corpo a corpo.', 'Melee infantry.') },
      'btn-produce-archer': { kind: 'archer', description: tr('Ataca à distância com alcance superior.', 'Attacks from a distance with superior range.') },
      'btn-produce-shieldbearer': { kind: 'shieldbearer', description: tr(`Unidade resistente e sem ataque: inimigos a até ${BALANCE.units.shieldbearer.tauntRadius} casas são obrigados a mirar nele; reflete ${BALANCE.units.shieldbearer.reflectionPercent}% do dano de atacantes adjacentes.`, `A tough unit with no attack: enemies within ${BALANCE.units.shieldbearer.tauntRadius} tiles are forced to target it; reflects ${BALANCE.units.shieldbearer.reflectionPercent}% of damage from adjacent attackers.`) },
      'btn-produce-lancer': { kind: 'lancer', description: tr(`Lança de alcance ${BALANCE.units.lancer.range}: dano ${BALANCE.units.lancer.cavalryMultiplier}x contra cavaleiros. Fraco contra arqueiros.`, `Spear with range ${BALANCE.units.lancer.range}: ${BALANCE.units.lancer.cavalryMultiplier}x damage against knights. Weak against archers.`) },
      'btn-produce-knight': { kind: 'knight', description: tr(`Cavalaria veloz (movimento ${BALANCE.units.knight.movement}), forte contra arqueiros. Perde para o escudeiro, que devolve ${BALANCE.units.shieldbearer.reflectionPercent}% do dano a quem bate de perto.`, `Fast cavalry (speed ${BALANCE.units.knight.movement}), strong against archers. Loses to the shieldbearer, which returns ${BALANCE.units.shieldbearer.reflectionPercent}% of the damage to melee attackers.`) },
      'btn-produce-scout': { kind: 'scout', description: tr(`Unidade rápida com visão ${BALANCE.units.scout.vision}; detecta batedores furtivos a ${BALANCE.units.scout.stealthDetectionDistance} casas.`, `Fast unit with vision ${BALANCE.units.scout.vision}; detects stealthy scouts within ${BALANCE.units.scout.stealthDetectionDistance} tiles.`) },
    };
    const buildingDetails: Record<string, { kind: keyof typeof BALANCE.buildings; description: string }> = {
      'btn-central-house': { kind: 'house', description: tr(`Treina operários; adiciona ${BALANCE.buildings.house.civilianCapacity} vagas civis.`, `Trains workers; adds ${BALANCE.buildings.house.civilianCapacity} civilian slots.`) },
      'btn-central-barracks': { kind: 'barracks', description: tr(`Treina tropas; adiciona ${BALANCE.buildings.barracks.militaryCapacity} vagas militares.`, `Trains troops; adds ${BALANCE.buildings.barracks.militaryCapacity} military slots.`) },
      'btn-central-archery': { kind: 'archery', description: tr(`Treina arqueiros; adiciona ${BALANCE.buildings.archery.militaryCapacity} vagas militares.`, `Trains archers; adds ${BALANCE.buildings.archery.militaryCapacity} military slots.`) },
      'btn-central-stable': { kind: 'stable', description: tr(`Treina cavaleiros e batedores; adiciona ${BALANCE.buildings.stable.militaryCapacity} vagas militares.`, `Trains knights and scouts; adds ${BALANCE.buildings.stable.militaryCapacity} military slots.`) },
      'btn-central-barricade': { kind: 'barricade', description: tr('Defesa fixa que bloqueia passagem.', 'Fixed defense that blocks passage.') },
      'btn-central-lookout': { kind: 'lookout', description: tr(`Só dá visão (${BALANCE.buildings.lookout.vision} casas); não ataca. Frágil: proteja-o. Máx. ${BALANCE.buildings.lookout.maxPerTeam}.`, `Vision only (${BALANCE.buildings.lookout.vision} tiles); does not attack. Fragile: protect it. Max ${BALANCE.buildings.lookout.maxPerTeam}.`) },
      'btn-central-tower': { kind: 'tower', description: tr(`Revela ${BALANCE.buildings.tower.vision} casas de visão e detecta batedores; não ataca.`, `Reveals ${BALANCE.buildings.tower.vision} tiles of vision and detects scouts; does not attack.`) },
      'btn-build-house': { kind: 'house', description: tr(`Treina operários; adiciona ${BALANCE.buildings.house.civilianCapacity} vagas civis.`, `Trains workers; adds ${BALANCE.buildings.house.civilianCapacity} civilian slots.`) },
      'btn-build-barracks': { kind: 'barracks', description: tr(`Treina tropas; adiciona ${BALANCE.buildings.barracks.militaryCapacity} vagas militares.`, `Trains troops; adds ${BALANCE.buildings.barracks.militaryCapacity} military slots.`) },
      'btn-build-barricade': { kind: 'barricade', description: tr('Defesa fixa que bloqueia passagem.', 'Fixed defense that blocks passage.') },
      'btn-build-tower': { kind: 'tower', description: tr(`Revela ${BALANCE.buildings.tower.vision} casas de visão e detecta batedores; não ataca.`, `Reveals ${BALANCE.buildings.tower.vision} tiles of vision and detects scouts; does not attack.`) },
    };
    const unique = uniqueUnitOf(this.simulation.races[this.side]);
    if (unique) unitDetails['btn-produce-unique'] = { kind: unique, description: UNIQUE_UNIT_TEXT[unique] ?? '' };
    for (const [id, item] of Object.entries(unitDetails)) {
      const button = actionBar.querySelector<HTMLButtonElement>(`#${id}`);
      if (!button) continue;
      const race = this.simulation.races[this.side];
      const stats = { ...BALANCE.units[item.kind], ...unitCost(race, item.kind), hp: unitMaxHp(race, item.kind) };
      button.dataset.tooltipTitle = LABELS[item.kind];
      button.dataset.tooltipDescription = tr(`${item.description} Vida ${stats.hp}; dano ${stats.damage}; alcance ${stats.range}; movimento ${stats.movement} casas/s; visão ${stats.vision}. Custa ${stats.coins} ouro; treino ${stats.productionSeconds}s.`, `${item.description} HP ${stats.hp}; damage ${stats.damage}; range ${stats.range}; speed ${stats.movement} tiles/s; vision ${stats.vision}. Costs ${stats.coins} gold; trains in ${stats.productionSeconds}s.`);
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
      const needs = requiredBuildingFor(item.kind);
      const requirement = needs ? tr(` Requer: ${LABELS[needs]} pronto.`, ` Requires: a finished ${LABELS[needs]}.`) : '';
      button.dataset.tooltipDescription = tr(`${item.description}${requirement} Custa ${resourceCost(stats.coins, stats.wood, stats.stone)}; construção ${stats.buildSeconds}s.`, `${item.description}${requirement} Costs ${resourceCost(stats.coins, stats.wood, stats.stone)}; builds in ${stats.buildSeconds}s.`);
      button.append(costBadges(stats.coins, stats.wood, stats.stone));
    }
    const tips: Record<string, [string, string]> = {
      'btn-attack-move': [tr('Avançar e atacar', 'Advance and attack'), tr('Move até o destino e engaja inimigos encontrados pelo caminho.', 'Moves to the destination and engages enemies found along the way.')],
      'btn-formation-none': [tr('Modo livre', 'Free mode'), tr('Remove a formação e deixa cada unidade mover e atacar livremente.', 'Removes the formation and lets each unit move and attack freely.')],
      'btn-formation-line': [tr('Linha', 'Line'), tr('Organiza as unidades em uma linha ao receber uma ordem de movimento.', 'Arranges units in a line when they receive a move order.')],
      'btn-formation-wedge': [tr('Cunha', 'Wedge'), tr('Organiza as unidades em formação de cunha.', 'Arranges units in a wedge formation.')],
      'btn-formation-block': [tr('Bloco', 'Block'), tr('Organiza as unidades em formação compacta.', 'Arranges units in a compact formation.')],
      'btn-formation-double-rank': [tr('Duas fileiras', 'Two ranks'), tr('Organiza as unidades em duas fileiras.', 'Arranges units in two ranks.')],
      'btn-set-rally': [tr('Ponto de reunião', 'Rally point'), tr('Escolha uma célula no mapa para enviar as unidades recém-produzidas.', 'Pick a tile on the map to send newly produced units to.')],
      'btn-clear-rally': [tr('Remover ponto', 'Remove point'), tr('Remove o ponto de reunião desta estrutura.', 'Removes the rally point from this structure.')],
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
      ? `${entity.hp}/${entity.maxHp} ${tr('vida', 'HP')} · ${entity.damage ? tr(`${entity.damage} dano · alcance ${entity.range}`, `${entity.damage} damage · range ${entity.range}`) : tr('sem ataque', 'no attack')} · ${tr('movimento', 'speed')} ${entity.movement} ${tr('casas/s · visão', 'tiles/s · vision')} ${entity.vision}${entity.kind === 'worker' ? tr(' · coleta, minera, constrói e repara', ' · gathers, mines, builds and repairs') : entity.kind === 'builder' ? tr(' · constrói estruturas defensivas', ' · builds defensive structures') : ''}`
      : `${Math.round(entity.hp)}/${entity.maxHp} ${tr('vida', 'HP')}${entity.underConstruction ? tr(' · em construção', ' · under construction') : entity.kind === 'tower' ? tr(` · visão ampla · detecta batedores${entity.outpost ? ' · atira sozinha' : ''}`, ` · wide vision · detects scouts${entity.outpost ? tr(' · atira sozinha', ' · shoots on its own') : ''}`) : ''}`;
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
      ['#gold-value', tr('Ouro', 'Gold'), Math.floor(team.coins).toLocaleString('pt-BR')],
      ['#wood-value', tr('Madeira', 'Wood'), Math.floor(team.wood).toLocaleString('pt-BR')],
      ['#stone-value', tr('Pedra', 'Stone'), Math.floor(team.stone).toLocaleString('pt-BR')],
      ['#population-value', tr('População', 'Population'), tr(`${cap.totalUnits} de ${cap.maxTotalUnits}`, `${cap.totalUnits} of ${cap.maxTotalUnits}`)],
    ] as const) {
      document.querySelector(selector)?.parentElement?.setAttribute('aria-label', `${label}: ${value}`);
    }
    document.querySelector<HTMLElement>('.population-pill')?.setAttribute('data-tooltip-description',
      tr(`População: ${cap.totalUnits}/${cap.maxTotalUnits}. Civil: ${cap.civilianUnits}/${cap.civilianCapacity}. Militar: ${cap.militaryUnits}/${cap.militaryCapacity}. Casas ampliam vagas civis; quartéis ampliam vagas militares.`, `Population: ${cap.totalUnits}/${cap.maxTotalUnits}. Civilian: ${cap.civilianUnits}/${cap.civilianCapacity}. Military: ${cap.militaryUnits}/${cap.militaryCapacity}. Houses add civilian slots; barracks add military slots.`));
    setValue('#team-status', tr(`${SIDE_NAMES[this.side].title} · ${Math.floor(team.coins)} moedas · ${Math.floor(team.wood)} madeira · ${Math.floor(team.stone)} pedra · ${units}/${BALANCE.map.unitCapPerTeam} unidades`, `${SIDE_NAMES[this.side].title} · ${Math.floor(team.coins)} coins · ${Math.floor(team.wood)} wood · ${Math.floor(team.stone)} stone · ${units}/${BALANCE.map.unitCapPerTeam} units`));
    const capStatus = document.querySelector('#capacity-status');
    if (capStatus) {
      const fullCapacity = tr(`Civil: ${cap.civilianUnits}/${cap.civilianCapacity} · Militar: ${cap.militaryUnits}/${cap.militaryCapacity} · Total: ${cap.totalUnits}/${cap.maxTotalUnits}`, `Civilian: ${cap.civilianUnits}/${cap.civilianCapacity} · Military: ${cap.militaryUnits}/${cap.militaryCapacity} · Total: ${cap.totalUnits}/${cap.maxTotalUnits}`);
      capStatus.textContent = tr(`Civil ${cap.civilianUnits}/${cap.civilianCapacity} · Mil ${cap.militaryUnits}/${cap.militaryCapacity}`, `Civ ${cap.civilianUnits}/${cap.civilianCapacity} · Mil ${cap.militaryUnits}/${cap.militaryCapacity}`);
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
    if (panel) panel.textContent = `${tr('Célula', 'Tile')} ${x}, ${y} · ${cell.terrain} · fog ${fogState} · ${cell.blocked || occupant ? tr('ocupada/bloqueada', 'occupied/blocked') : tr('livre', 'free')}${occupant ? ` · ${occupant.id}` : ''}`;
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
    const downIds = () => new Set(this.input.manager.pointers.filter((p) => p.wasTouch && p.isDown).map((p) => p.id));
    // Phaser resets a cancelled touch without telling us, so the gesture tracker is checked against it every frame.
    this.events.on(Phaser.Scenes.Events.UPDATE, () => touch.sync(downIds()));
    const { signal } = this.domListeners;
    const forget = () => {
      touch.reset();
      for (const p of this.input.manager.pointers) if (p.wasTouch && p.isDown) { p.isDown = false; p.primaryDown = false; p.buttons = 0; p.active = false; }
    };
    // And when the last finger leaves, whatever was left over is cleared once Phaser has handled the lift.
    let touchEpoch = 0;
    window.addEventListener('touchstart', () => { touchEpoch += 1; }, { capture: true, passive: true, signal });
    const settled = (event: TouchEvent) => {
      if (event.touches.length !== 0) return;
      const epoch = touchEpoch;
      // A new touch in the meantime is a live gesture, not a leftover.
      window.setTimeout(() => { if (epoch === touchEpoch && touch.fingerCount > 0) forget(); }, 600);
    };
    window.addEventListener('touchend', settled, { passive: true, signal });
    window.addEventListener('touchcancel', settled, { passive: true, signal });
    window.addEventListener('blur', forget, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) forget(); }, { signal });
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
    const phone = window.matchMedia('(pointer: coarse) and (max-height: 520px)').matches;
    const disposeMinimapZoom = minimapSection ? mountMinimapZoom(minimapSection, { phone }) : null;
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
  private touchTap(x: number, y: number): { button: 0 | 2; x: number; y: number } | null {
    const mine = this.mineNearFinger(x, y);
    if (!mine) {
      const button = this.touchTapButton(x, y);
      // The thumbs that hold the phone rest on its edges; a touch there never sends the troops off.
      if (button === 2 && this.onScreenEdge(x, y)) return null;
      return { button, x, y };
    }
    this.touchBar?.endAdd();
    return { button: 2, ...mine };
  }

  private onScreenEdge(x: number, y: number): boolean {
    const margin = 18 * (this.scale.width / Math.max(1, window.innerWidth));
    return x < margin || y < margin || x > this.scale.width - margin || y > this.scale.height - margin;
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
      if (fb) fb.textContent = tr('Formação desativada (Modo Livre). Movimentação e ataque livres.', 'Formation off (Free Mode). Free movement and attack.');
      this.refreshSelection();
      return;
    }

    if (cancelled) {
      this.soundSystem.play('click');
      const fb = document.querySelector('#command-feedback');
      if (fb) fb.textContent = tr('Comando cancelado.', 'Command cancelled.');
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
    // Sideways: the notch (safe area) and floating pieces, so the edge cells can be brought into view.
    const insets = this.safeAreaInsets();
    let leftCovered = insets.left;
    let rightCovered = insets.right;
    const minimap = document.querySelector<HTMLElement>('#minimap-section');
    if (minimap && getComputedStyle(minimap).position === 'fixed') {
      const box = minimap.getBoundingClientRect();
      if (box.width > 0 && box.right < game.left + game.width / 2) leftCovered = Math.max(leftCovered, box.right - game.left);
    }
    const bar = document.querySelector<HTMLElement>('#touch-bar')?.getBoundingClientRect();
    if (bar && bar.width > 0) rightCovered = Math.max(rightCovered, game.right - bar.left);
    leftCovered = Math.max(0, leftCovered) * toCanvas;
    rightCovered = Math.max(0, rightCovered) * toCanvas;
    const key = `${camera.zoom.toFixed(3)}:${Math.round(topCovered)}:${Math.round(bottomCovered)}:${Math.round(leftCovered)}:${Math.round(rightCovered)}:${this.map.width}`;
    if (key === this.cameraBoundsKey) return;
    this.cameraBoundsKey = key;
    const area = this.playArea();
    const zoom = camera.zoom;
    camera.setBounds(
      area.x - leftCovered / zoom,
      area.y - topCovered / zoom,
      area.width + (leftCovered + rightCovered) / zoom,
      area.height + (topCovered + bottomCovered) / zoom,
    );
  }

  private safeAreaProbe: HTMLElement | null = null;

  /** The notch and rounded corners, in CSS pixels. */
  private safeAreaInsets(): { left: number; right: number } {
    if (!this.safeAreaProbe) {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;'
        + 'padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);';
      document.body.append(probe);
      this.safeAreaProbe = probe;
      this.events.once('shutdown', () => { probe.remove(); this.safeAreaProbe = null; });
    }
    const style = getComputedStyle(this.safeAreaProbe);
    return { left: parseFloat(style.paddingLeft) || 0, right: parseFloat(style.paddingRight) || 0 };
  }

  private playArea(): { x: number; y: number; width: number; height: number } {
    if (!this.practice) return { x: 0, y: 0, width: this.map.width * CELL_SIZE, height: this.map.height * CELL_SIZE };
    // Padded, so the island can sit in the middle of a screen wider than itself.
    const { x0, y0, x1, y1 } = PRACTICE_AREA;
    const pad = 14;
    return { x: (x0 - pad) * CELL_SIZE, y: (y0 - pad) * CELL_SIZE, width: (x1 - x0 + 1 + 2 * pad) * CELL_SIZE, height: (y1 - y0 + 1 + 2 * pad) * CELL_SIZE };
  }

  /** How much of the canvas the top and bottom HUD cover, in canvas pixels. */
  private hudCover(): { top: number; bottom: number } {
    const game = document.querySelector('#game')?.getBoundingClientRect();
    if (!game || game.height <= 0) return { top: 0, bottom: 0 };
    const top = document.querySelector('.top-hud')?.getBoundingClientRect();
    const bottom = document.querySelector('#bottom-command-hud')?.getBoundingClientRect();
    const toCanvas = this.scale.height / game.height;
    return {
      top: top ? Math.max(0, top.bottom - game.top) * toCanvas : 0,
      bottom: bottom ? Math.max(0, game.bottom - bottom.top) * toCanvas : 0,
    };
  }

  private getMapCoverZoom(): number {
    const { width: worldWidth, height: worldHeight } = this.playArea();
    // The practice island shows whole, a little smaller than the screen if need be; the real map fills it.
    const coverZoom = this.practice
      ? Math.min(this.scale.width / ((PRACTICE_AREA.x1 - PRACTICE_AREA.x0 + 3) * CELL_SIZE), (this.scale.height - this.hudCover().top - this.hudCover().bottom) * 0.97 / ((PRACTICE_AREA.y1 - PRACTICE_AREA.y0 + 3) * CELL_SIZE))
      : Math.max(this.scale.width / worldWidth, this.scale.height / worldHeight);
    return Math.max(MIN_ZOOM, coverZoom * 1.015);
  }
}
