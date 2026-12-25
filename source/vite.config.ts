import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "connect-src 'self'", "worker-src 'self'",
  "img-src 'self' data: blob: https://gradient-scout.goatcounter.com/count", "base-uri 'none'", "form-action 'none'",
].join('; ');

/** The policy goes into the built page only: the dev server needs inline styles and a socket. */
const csp: Plugin = {
  name: 'csp', apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
};

export default defineConfig({
  // Vitest runs the numerics only; Playwright owns tests/e2e.
  test: { include: ['tests/unit/**/*.test.ts'] },
  base: './',
  plugins: [csp],
  define: { __APP_VERSION__: JSON.stringify(version) },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
});
