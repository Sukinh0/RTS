import { mkdir, readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { BALANCE } from '../../config/balance';
import { createPool, save, saveOptional } from '../train';
import { createFabioState, runFabioGeneration, type FabioConfig, type FabioState } from './evolution';
import { FABIO_GENES } from './genome';
import type { FabioJob, FabioOutcome } from './match';
import { renderFabioReport } from './report';

interface SavedTraining { balanceVersion: string; genes: string[]; config: FabioConfig; state: FabioState }

/** `npm run train -- --fabio`: Fabio trains against himself. */
export async function runFabioCli(args: string[], workerScript: string): Promise<void> {
  const options = new Map(args.map((arg) => {
    const match = /^--(hours|generations|out|workers|population|seeds|promotion-seeds|benchmark-seeds|max-seconds|seed|game-copy)=(.+)$/.exec(arg);
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    return [match[1], match[2]];
  }));
  const positive = (name: string, fallback: number) => {
    const value = Number(options.get(name) ?? fallback);
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`--${name} must be a positive number`);
    return value;
  };
  const hours = positive('hours', 2);
  const generationLimit = positive('generations', 1_000_000);
  const workers = Math.floor(positive('workers', Math.max(1, availableParallelism() - 1)));
  const out = resolve(options.get('out') ?? 'treino-resultados/fabio');
  const gameCopy = options.get('game-copy') ?? 'public/fabio-treinado.json';
  await mkdir(out, { recursive: true });
  const statePath = join(out, 'estado.json');
  const genes = FABIO_GENES.map((gene) => gene.key as string);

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
      },
      state: createFabioState(Math.floor(Number(options.get('seed') ?? Date.now() % 4_294_967_296))),
    };
    console.log('Novo treino: o Fabio contra ele mesmo.');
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
  console.log(`Relatório: ${join(out, 'relatorio.html')}\n`);

  const persist = async (running: boolean) => {
    const { state } = saved;
    await save(statePath, JSON.stringify(saved));
    await saveOptional(join(out, 'relatorio.html'), renderFabioReport(state, elapsed(), running));
    const champion = JSON.stringify({ version: state.championVersion, generation: state.generation, tuning: state.champion }, null, 2);
    await saveOptional(join(out, 'campea.json'), champion);
    if (gameCopy !== 'none') await saveOptional(resolve(gameCopy), champion);
    await saveOptional(join(out, 'historico.csv'), ['geracao;partidas;campea;nova_campea;vitorias;derrotas;empates;vitoria_convincente',
      ...state.history.map((h) => [h.generation, h.matches, h.championVersion, h.promoted ? 'sim' : 'nao',
        h.benchmark.wins, h.benchmark.losses, h.benchmark.draws, h.benchmark.winQuality.toFixed(3)].join(';'))].join('\n'));
  };

  try {
    await persist(true);
    // Time is checked between generations, so the last one may run a few minutes over.
    for (let count = 0; count < generationLimit && elapsed() < hours * 3600; count += 1) {
      saved.state = await runFabioGeneration(saved.state, saved.config, pool.run);
      await persist(true);
      const record = saved.state.history.at(-1)!;
      const { wins, losses, draws } = record.benchmark;
      console.log(`\rGeração ${record.generation}: ${saved.state.totalMatches} partidas, ${Math.round(elapsed() / 60)} min. `
        + `${record.promoted ? 'NOVA CAMPEÃ. ' : ''}Campeã v${record.championVersion} contra o original: ${wins} vitórias, ${losses} derrotas, ${draws} empates.`);
    }
    await persist(false);
    console.log('\nTreino concluído. Abra o relatorio.html para ver o resultado.');
  } finally {
    await pool.close();
  }
}
