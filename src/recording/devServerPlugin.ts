import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { RECORDING_ENDPOINT } from './browserSink';

const MAX_BODY_BYTES = 2 * 1024 * 1024;

/** The player's `treino` folder when it sits beside the project; otherwise the ignored local one. */
export function recordingDirectory(projectDir: string): string {
  const training = resolve(projectDir, '..', 'treino');
  return join(existsSync(training) ? training : resolve(projectDir, 'treino-resultados'), 'gravacoes');
}

export function appendRecording(directory: string, body: string): boolean {
  let data: { id?: unknown; linhas?: unknown };
  try {
    data = JSON.parse(body) as typeof data;
  } catch {
    return false;
  }
  const { id, linhas } = data ?? {};
  // The id becomes a file name, so nothing but the expected shape is accepted.
  if (typeof id !== 'string' || !/^\d{8}-\d{6}-[a-z0-9]{4}$/.test(id)) return false;
  if (!Array.isArray(linhas) || !linhas.every((line) => typeof line === 'string' && !line.includes('\n'))) return false;
  mkdirSync(directory, { recursive: true });
  appendFileSync(join(directory, `partida-${id}.jsonl`), linhas.map((line) => `${line as string}\n`).join(''));
  return true;
}

/** Local dev server only: writes the match recordings to disk. Nothing leaves the computer. */
export function matchRecordingPlugin(projectDir: string): Plugin {
  const directory = recordingDirectory(projectDir);
  return {
    name: 'rts-match-recording',
    apply: 'serve',
    configureServer(server) {
      server.config.logger.info(`Gravando suas partidas em: ${directory}`);
      server.middlewares.use(RECORDING_ENDPOINT, (request, response) => {
        // Requiring JSON keeps other web pages from posting here without a CORS preflight.
        if (request.method !== 'POST' || !request.headers['content-type']?.startsWith('application/json')) {
          response.statusCode = 405;
          response.end();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        request.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_BODY_BYTES) chunks.push(chunk);
        });
        request.on('end', () => {
          let saved = false;
          try {
            saved = size <= MAX_BODY_BYTES && appendRecording(directory, Buffer.concat(chunks).toString('utf8'));
          } catch (error) {
            server.config.logger.error(`Falha ao gravar a partida: ${String(error)}`);
          }
          response.statusCode = saved ? 204 : 400;
          response.end();
        });
      });
    },
  };
}
