import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const chromium = '/opt/pw-browsers/chromium';
/** LIVE_URL=https://… runs the same tests against the published page. */
const live = process.env.LIVE_URL;
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  use: {
    baseURL: live ?? 'http://localhost:4173/solubility-fit/',
    launchOptions: existsSync(chromium) ? { executablePath: chromium } : {},
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  webServer: live ? undefined : { command: 'node tests/e2e/server.mjs', url: 'http://localhost:4173/solubility-fit/' },
});
