import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { BALANCE } from '../../config/balance';
import { createPool, save, saveOptional } from '../train';
import { DEFAULT_CHAMPION_TUNING } from '../../core/ai/champion';
import { FABIO_ORIGINAL, type CompositionFloors, type FabioTuning } from '../../core/ai/FabioController';
import type { UnitKind } from '../../core/entities/EntityStore';
import { createFabioState, runFabioGeneration, type FabioConfig, type FabioState } from './evolution';
import { FABIO_GENES } from './genome';
import type { FabioJob, FabioOutcome } from './match';
import type { TelemetryRow } from './telemetry';
import { renderFabioReport } from './report';

interface SavedTraining { balanceVersion: string; genes: string[]; config: FabioConfig; state: FabioState }

const FLOOR_NAMES: Record<string, UnitKind> = {
  escudeiro: 'shieldbearer', arqueiro: 'archer', cavaleiro: 'knight', batedor: 'scout', soldado: 'soldier',
};

/** `escudeiro:3,arqueiro:4,cavaleiro:2` becomes the minimums every Fabio keeps; empty or `nao` means none. */
export function parseFloors(text: string | undefined): CompositionFloors {
  const floors: CompositionFloors = {};
  if (!text || text === 'nao') return floors;
  for (const part of text.split(',')) {
    const [name, count] = part.split(':');
    const kind = FLOOR_NAMES[name.trim().toLowerCase()];
    const n = Number(count);
    if (!kind || !Number.isInteger(n) || n < 0 || n > 12) throw new RangeError(`--piso não entendido: ${part}`);
    floors[kind] = n;
  }
  return floors;
}

/**
 * Reads where a training starts from: a `liga.json` (the current leader of the league)
 * or a `campea.json` (a champion of an earlier training).
 */
export async function readStart(path: string): Promise<{ tuning: FabioTuning; label: string }> {
  // `--inicio=embutida`: the champion built into the game, for when no earlier training is on hand.
  if (path === 'embutida') return { tuning: { ...DEFAULT_CHAMPION_TUNING }, label: 'a campeã embutida no jogo (IA06)' };
  const data = JSON.parse(await readFile(resolve(path), 'utf8')) as {
    leader?: string; profiles?: Record<string, FabioTuning>; tuning?: FabioTuning;
  };
  if (data.leader && data.profiles?.[data.leader]) return { tuning: { ...FABIO_ORIGINAL, ...data.profiles[data.leader] }, label: `líder da liga (${data.leader})` };
  if (data.tuning) return { tuning: { ...FABIO_ORIGINAL, ...data.tuning }, label: 'campeã de um treino anterior' };
  throw new Error(`Não entendi o arquivo de partida: ${path}`);
}

/**
 * `npm run train -- --fabio` (Fabio against himself) and `--ia02` (the single merged profile,
 * which starts from `--inicio=<liga.json>` and keeps telemetry and the map table).
 */
export async function runFabioCli(args: string[], workerScript: string, name = 'Fabio'): Promise<void> {
  const options = new Map(args.map((arg) => {
    const match = /^--(hours|generations|out|workers|population|seeds|promotion-seeds|benchmark-seeds|max-seconds|seed|game-copy|inicio|red-weight|pelotoes|racas|piso)=(.+)$/.exec(arg);
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    return [match[1], match[2]];
  }));
  const positive = (name: string, fallback: number) => {
    const value = Number(options.get(name) ?? fallback);
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`--${name} must be a positive number`);
    return value;
  };
  const redWeight = positive('red-weight', 0.5);
  if (redWeight >= 1) throw new RangeError('--red-weight must be below 1');
  const hours = positive('hours', 2);
  const generationLimit = positive('generations', 1_000_000);
  const workers = Math.floor(positive('workers', Math.max(1, availableParallelism() - 1)));
  const out = resolve(options.get('out') ?? 'treino-resultados/fabio');
  const gameCopy = options.get('game-copy') ?? 'public/fabio-treinado.json';
  await mkdir(out, { recursive: true });
  const statePath = join(out, 'estado.json');
  const genes = FABIO_GENES.map((gene) => gene.key as string);

  const startFile = options.get('inicio');
  const start = startFile ? await readStart(startFile) : null;
  let saved: SavedTraining;
  const existing = await readFile(statePath, 'utf8').catch(() => null);
  if (existing !== null) {
    saved = JSON.parse(existing) as SavedTraining;
    if (saved.balanceVersion !== BALANCE.version || saved.genes.join() !== genes.join()) {
      throw new Error('O treino salvo é de outra versão do jogo. Escolha outra pasta com --out ou apague estado.json.');
    }
    console.log(`Continuando da geração ${saved.state.generation} (${saved.state.totalMatches} partidas).`);
  } else {
    saved = {
      balanceVersion: BALANCE.version, genes,
      config: {
        population: Math.floor(positive('population', 20)),
        seedsPerOpponent: Math.floor(positive('seeds', 3)),
        promotionSeeds: Math.floor(positive('promotion-seeds', 30)),
        benchmarkSeeds: Math.floor(positive('benchmark-seeds', 30)),
        maxSeconds: Math.floor(positive('max-seconds', 1500)),
        redWeight,
        platoons: options.get('pelotoes') === 'sim',
        races: options.get('racas') === 'sim',
        floors: parseFloors(options.get('piso')),
      },
      state: createFabioState(Math.floor(Number(options.get('seed') ?? Date.now() % 4_294_967_296)), start?.tuning),
    };
    console.log(start ? `Novo treino da ${name}, partindo do ${start.label}.` : `Novo treino: ${name} contra ele mesmo.`);
  }

  const started = Date.now();
  const elapsed = () => (Date.now() - started) / 1000;
  let lastPrint = 0;
  const platoons = saved.config.platoons === true;
  const races = saved.config.races === true;
  const floors = saved.config.floors ?? {};
  const hasFloors = Object.values(floors).some((n) => (n ?? 0) > 0);
  const pool = createPool<FabioJob, FabioOutcome>(workerScript, workers, (done, total) => {
    if (done === total || Date.now() - lastPrint > 5000) {
      lastPrint = Date.now();
      process.stdout.write(`\r  partidas deste lote: ${done}/${total}   `);
    }
  });
  const run = platoons || hasFloors || races
    ? (jobs: FabioJob[]) => pool.run(jobs.map((job) => ({ ...job, platoons: platoons || undefined, races: races || undefined, floors: hasFloors ? floors : undefined })))
    : pool.run;
  if (hasFloors) console.log(`Piso de tropas em toda partida: ${Object.entries(floors).map(([kind, n]) => `${n} ${kind}`).join(', ')}.`);
  if (races) console.log('Raças: cada lado joga uma raça sorteada pela semente da partida.');
  if (platoons) console.log('Regras novas: pelotões (grupo de 6 para sair da base) para os Fabios.');
  console.log(`${workers} partidas em paralelo. Tempo previsto: ${hours} h. Pode fechar quando quiser: o progresso é salvo a cada geração.`);
  console.log(`Relatório: ${join(out, 'relatorio.html')}\n`);

  // One line per match (map, who played, who won), kept between sessions for later study.
  const telemetryPath = join(out, 'telemetria.jsonl');
  let pending: TelemetryRow[] = [];
  const sink = (rows: TelemetryRow[]) => { pending.push(...rows); };
  const flush = async () => {
    if (pending.length === 0) return;
    const text = pending.map((row) => JSON.stringify(row)).join('\n') + '\n';
    pending = [];
    await appendFile(telemetryPath, text).catch(() => undefined);
  };

  const persist = async (running: boolean) => {
    const { state } = saved;
    await save(statePath, JSON.stringify(saved));
    await saveOptional(join(out, 'relatorio.html'), renderFabioReport(state, elapsed(), running, name));
    // floors and platoons travel with the champion: the game plays it with the rules it was trained under.
    const champion = JSON.stringify({
      version: state.championVersion,
      generation: state.generation,
      tuning: state.champion,
      ...(hasFloors ? { floors } : {}),
      ...(platoons ? { platoons: true } : {}),
      ...(races ? { races: true } : {}),
    }, null, 2);
    await saveOptional(join(out, 'campea.json'), champion);
    if (gameCopy !== 'none') await saveOptional(resolve(gameCopy), champion);
    await saveOptional(join(out, 'historico.csv'), ['geracao;partidas;campea;nova_campea;vitorias;derrotas;empates;vitoria_convincente;antiga_vitorias;antiga_derrotas;antiga_empates',
      ...state.history.map((h) => [h.generation, h.matches, h.championVersion, h.promoted ? 'sim' : 'nao',
        h.benchmark.wins, h.benchmark.losses, h.benchmark.draws, h.benchmark.winQuality.toFixed(3), h.oldAI?.wins ?? '', h.oldAI?.losses ?? '', h.oldAI?.draws ?? ''].join(';'))].join('\n'));
  };

  try {
    await persist(true);
    // Time is checked between generations, so the last one may run a few minutes over.
    for (let count = 0; count < generationLimit && elapsed() < hours * 3600; count += 1) {
      saved.state = await runFabioGeneration(saved.state, saved.config, run, sink);
      await flush();
      await persist(true);
      const record = saved.state.history.at(-1)!;
      const { wins, losses, draws } = record.benchmark;
      console.log(`\rGeração ${record.generation}: ${saved.state.totalMatches} partidas, ${Math.round(elapsed() / 60)} min. `
        + `${record.promoted ? 'NOVA CAMPEÃ. ' : ''}Campeã v${record.championVersion} contra o original: ${wins}/${losses}/${draws}`
        + (record.oldAI ? `; contra a IA antiga: ${record.oldAI.wins}/${record.oldAI.losses}/${record.oldAI.draws}.` : '.'));
    }
    await persist(false);
    console.log('\nTreino concluído. Abra o relatorio.html para ver o resultado.');
  } finally {
    await pool.close();
  }
}
