import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import type { Server } from 'node:http';
import { attachRooms } from './server/relay.mjs';
import { matchRecordingPlugin } from './src/recording/devServerPlugin';

// Set by the JOGAR_*.bat files: the player's matches are saved to disk on this computer.
const recordMatches = process.env.RTS_GRAVAR === '1';

// The two-player rooms also run beside the development and preview servers.
const rooms = {
  name: 'ermalem-salas',
  configureServer: (server: { httpServer: unknown }) => { if (server.httpServer) attachRooms(server.httpServer as Server); },
  configurePreviewServer: (server: { httpServer: unknown }) => { attachRooms(server.httpServer as Server); },
};

export default defineConfig(({ command }) => ({
  plugins: [
    rooms,
    ...(recordMatches ? [matchRecordingPlugin(process.cwd())] : []),
    // Installable and playable offline; a new build waits for the player to accept it.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      // nginx has no MIME type for .webmanifest.
      manifestFilename: 'manifest.json',
      manifest: {
        name: 'Ermalém: Terras Abandonadas',
        short_name: 'Ermalém',
        lang: 'pt-BR',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#173c43',
        theme_color: '#173c43',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,json}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  // Avoid missing-asset HTTP requests on licensed-pack-free CI and public demos.
  // Restart Vite after installing the official ZIP on a local machine.
  define: {
    // Two players only share a match when they run the same build.
    __RTS_BUILD__: JSON.stringify(String(Date.now())),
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
