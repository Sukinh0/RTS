import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { matchRecordingPlugin } from './src/recording/devServerPlugin';

// Set by the JOGAR_*.bat files: the player's matches are saved to disk on this computer.
const recordMatches = process.env.RTS_GRAVAR === '1';

export default defineConfig(({ command }) => ({
  plugins: recordMatches ? [matchRecordingPlugin(process.cwd())] : [],
  // Avoid missing-asset HTTP requests on licensed-pack-free CI and public demos.
  // Restart Vite after installing the official ZIP on a local machine.
  define: {
    __RTS_RECORD__: JSON.stringify(recordMatches && command === 'serve'),
    __TINY_SWORDS_INSTALLED__: JSON.stringify(existsSync(resolve(
      process.cwd(), 'public/assets/tiny-swords/Units/Yellow Units/Pawn/Pawn_Idle.png',
    ))),
    __TINY_SWORDS_BUILDER_VARIANTS__: JSON.stringify(existsSync(resolve(
      process.cwd(), 'public/assets/generated/builder/Yellow Units/Pawn/Pawn_Idle.png',
    ))),
  },
  base: process.env.RTS_BASE_PATH ?? '/',
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/test/fixedLayout.ts'],
  },
}));
