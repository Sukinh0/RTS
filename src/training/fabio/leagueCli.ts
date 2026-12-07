import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { BALANCE } from '../../config/balance';
import { createPool, save, saveOptional } from '../train';
import type { FabioTuning } from '../../core/ai/FabioController';
import { encodeFabio, FABIO_GENES } from './genome';
import { createLeagueState, runLeagueGeneration, type LeagueConfig, type LeagueState, type TelemetryRow } from './league';
import { renderLeagueReport } from './leagueReport';
import type { FabioJob, FabioOutcome } from './match';
import { PROFILES, profileById } from './profiles';

interface SavedLeague { balanceVersion: string; genes: string[]; config: LeagueConfig; state: LeagueState }

/** `npm run train -- --liga`: four profiles fight for the crown. */
export async function runLeagueCli(args: string[], workerScript: string): Promise<void> {
  const options = new Map(args.map((arg) => {
    const match = /^--(hours|generations|out|workers|population|seeds|title-seeds|benchmark-seeds|attempts|red-weight|max-seconds|seed|game-copy|objetivo)=(.+)$/.exec(arg);
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    return [match[1], match[2]];
  }));
  const positive = (name: string, fallback: number) => {
    const value = Number(options.get(name) ?? fallback);
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`--${name} must be a positive number`);
    return value;
  };
  const redWeight = (previous?: number) => {
    const value = positive('red-weight', previous ?? 0.6);
    if (value >= 1) throw new RangeError('--red-weight must be below 1');
    return value;
  };
  const blend = () => {
    const value = Number(options.get('objetivo') ?? 0.5);
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('--objetivo must be between 0 and 1');
    return value;
  };
  const hours = positive('hours', 2);
  const generationLimit = positive('generations', 1_000_000);
  const workers = Math.floor(positive('workers', Math.max(1, availableParallelism() - 1)));
  const out = resolve(options.get('out') ?? 'treino-resultados/liga');
  const gameCopy = options.get('game-copy') ?? 'public/liga.json';
  await mkdir(out, { recursive: true });
  const statePath = join(out, 'estado.json');
  const genes = FABIO_GENES.map((gene) => gene.key as string);

  let saved: SavedLeague;
  const existing = await readFile(statePath, 'utf8').catch(() => null);
  if (existing !== null) {
    saved = JSON.parse(existing) as SavedLeague;
    // Genes added at the end of the list join a saved league at their profile's starting values.
    if (saved.genes.length < genes.length && saved.genes.join() === genes.slice(0, saved.genes.length).join()) {
      for (const profile of PROFILES) {
        const contender = saved.state.contenders[profile.id];
        const missing = genes.slice(saved.genes.length) as Array<keyof FabioTuning>;
        for (const key of missing) contender.tuning[key] = profile.start[key];
        contender.mean = encodeFabio(contender.tuning);
        contender.spread = [...contender.spread, ...missing.map(() => 0.2)];
      }
      saved.genes = genes;
      console.log('Genes novos acrescentados à liga salva.');
    }
    if (saved.balanceVersion !== BALANCE.version || saved.genes.join() !== genes.join()) {
      throw new Error('A liga salva é de outra versão do jogo. Escolha outra pasta com --out ou apague estado.json.');
    }
    console.log(`Continuando da geração ${saved.state.generation} (${saved.state.totalMatches} partidas).`);
    // The weight may change between sessions; everything learned is kept.
    saved.config.redWeight = redWeight(saved.config.redWeight);
    if (options.has('objetivo')) saved.config.objectiveBlend = blend(); else saved.config.objectiveBlend ??= 0.5;
  } else {
    saved = {
      balanceVersion: BALANCE.version, genes,
      config: {
        population: Math.floor(positive('population', 16)),
        seedsPerOpponent: Math.floor(positive('seeds', 3)),
        titleSeeds: Math.floor(positive('title-seeds', 30)),
        benchmarkSeeds: Math.floor(positive('benchmark-seeds', 20)),
        attempts: Math.floor(positive('attempts', 5)),
        redWeight: redWeight(),
        objectiveBlend: blend(),
        maxSeconds: Math.floor(positive('max-seconds', 1500)),
      },
      state: createLeagueState(Math.floor(Number(options.get('seed') ?? Date.now() % 4_294_967_296))),
    };
    console.log('Nova liga: Fabio começa como líder.');
  }

  const started = Date.now();
  const elapsed = () => (Date.now() - started) / 1000;
  let lastPrint = 0;
  const pool = createPool<FabioJob, FabioOutcome>(workerScript, workers, (done, total) => {
    if (done === total || Date.now() - lastPrint > 5000) {
      lastPrint = Date.now();
      process.stdout.write(`\r  partidas deste lote: ${done}/${total}   `);
    }
  });
  console.log(`${workers} partidas em paralelo. Tempo previsto: ${hours} h. Pode fechar quando quiser: o progresso é salvo a cada geração.`);
  console.log(`Peso do objetivo de cada perfil no placar de treino: ${Math.round((saved.config.objectiveBlend ?? 0.5) * 100)}% (0 = só o placar do Fabio).`);
  console.log(`Peso das partidas no lado vermelho: ${Math.round(saved.config.redWeight * 100)}%.`);
  console.log(`Relatório: ${join(out, 'relatorio.html')}\n`);

  const nameOf = (id: string) => profileById(id)!.name;
  const persist = async (running: boolean) => {
    const { state } = saved;
    await save(statePath, JSON.stringify(saved));
    await saveOptional(join(out, 'relatorio.html'), renderLeagueReport(state, elapsed(), running, saved.config.redWeight));
    // The game reads every profile from here, plus who holds the crown.
    const game = JSON.stringify({
      generation: state.generation, leader: state.leader,
      profiles: Object.fromEntries(Object.entries(state.contenders).map(([id, c]) => [id, c.tuning])),
    }, null, 2);
    await saveOptional(join(out, 'liga.json'), game);
    if (gameCopy !== 'none') await saveOptional(resolve(gameCopy), game);
    await saveOptional(join(out, 'historico.csv'), ['geracao;partidas;lider;desafiante;tentativa;resultado;vitorias;derrotas;empates',
      ...state.history.map((h) => [h.generation, h.matches, h.leader, h.challenger, h.attempt, h.outcome,
        h.duel.wins, h.duel.losses, h.duel.draws].join(';'))].join('\n'));
  };

  // One line per match: the map, the profiles, who won. Kept between sessions for later study.
  const telemetryPath = join(out, 'telemetria.jsonl');
  let pending: TelemetryRow[] = [];
  const sink = (rows: TelemetryRow[]) => { pending.push(...rows); };
  const flush = async () => {
    if (!pending.length) return;
    const text = pending.map((row) => JSON.stringify(row)).join('\n') + '\n';
    pending = [];
    await appendFile(telemetryPath, text).catch(() => undefined);
  };
  saved.state.hall ??= [];
  saved.state.mapStats ??= {};

  try {
    await persist(true);
    // Time is checked between generations, so the last one may run a few minutes over.
    for (let count = 0; count < generationLimit && elapsed() < hours * 3600; count += 1) {
      saved.state = await runLeagueGeneration(saved.state, saved.config, pool.run, sink);
      await flush();
      await persist(true);
      const record = saved.state.history.at(-1)!;
      const { wins, losses, draws } = record.duel;
      console.log(`\rGeração ${record.generation} (${Math.round(elapsed() / 60)} min): ${nameOf(record.challenger)} x líder ${nameOf(record.leader)}: `
        + `${wins} vitórias, ${losses} derrotas, ${draws} empates. ${record.outcome === 'nova lideranca' ? 'NOVA LIDERANÇA!' : record.outcome === 'lider venceu' ? 'Líder venceu; vem o próximo.' : 'Segue tentando.'}`);
    }
    await persist(false);
    console.log(`\nTreino concluído. Líder: ${nameOf(saved.state.leader)}. Abra o relatorio.html.`);
  } finally {
    await pool.close();
  }
}
