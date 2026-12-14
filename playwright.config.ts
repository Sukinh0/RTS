import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://127.0.0.1:4173', headless: true, locale: 'pt-BR' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    // The specs place units by position, so they play on the fixed scenario.
    env: { VITE_MAP_LAYOUT: 'fixo' },
  },
});
