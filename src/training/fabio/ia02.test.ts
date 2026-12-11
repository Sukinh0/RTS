import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FABIO_ORIGINAL } from '../../core/ai/FabioController';
import { readStart } from './cli';
import { createFabioState } from './evolution';
import { encodeFabio } from './genome';

describe('IA 0.2: ponto de partida', () => {
  it('parte do líder da liga e completa os genes que faltam', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ia02-'));
    const file = join(dir, 'liga.json');
    await writeFile(file, JSON.stringify({ leader: 'economista', profiles: { economista: { workersMid: 30 }, fabio: { workersMid: 5 } } }));
    const start = await readStart(file);
    expect(start.tuning.workersMid).toBe(30);
    expect(start.tuning.towers).toBe(FABIO_ORIGINAL.towers);
    expect(start.label).toContain('economista');
  });

  it('o estado novo começa no ponto de partida escolhido', () => {
    const tuning = { ...FABIO_ORIGINAL, workersMid: 30 };
    const state = createFabioState(1, tuning);
    expect(state.champion.workersMid).toBe(30);
    expect(state.mean).toEqual(encodeFabio(tuning));
    expect(state.start?.workersMid).toBe(30);
  });

  it('aceita a campeã de um treino anterior', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ia02-'));
    const file = join(dir, 'campea.json');
    await writeFile(file, JSON.stringify({ tuning: { towers: 3 } }));
    expect((await readStart(file)).tuning.towers).toBe(3);
  });
});
