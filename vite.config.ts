import { readFileSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Offline play: stamp each build's id into dist/sw.js so a new version gets a fresh cache, plus the files it precaches:
// the page and every built file except the shootout data (cached once opened).
const DATA = /\/src\/shootout\/data\//;
const precache: string[] = [];
let base = '/';
const stampServiceWorker: Plugin = {
  name: 'stamp-sw',
  apply: 'build',
  configResolved(cfg) {
    base = cfg.base.endsWith('/') ? cfg.base : `${cfg.base}/`;
  },
  generateBundle(_, bundle) {
    precache.length = 0;
    precache.push(base);
    for (const f of Object.values(bundle)) {
      if (f.type === 'chunk' && f.moduleIds.length > 0 && f.moduleIds.every((id) => DATA.test(id))) continue;
      if (/\/skater-/.test(f.fileName)) continue; // Low never needs the realistic skater; it is kept after its first use
      precache.push(`${base}${f.fileName}`);
    }
  },
  closeBundle() {
    const file = 'dist/sw.js';
    const text = readFileSync(file, 'utf8')
      .replace('__BASE__', base)
      .replace('__BUILD_ID__', Date.now().toString(36))
      .replace('__PRECACHE__', JSON.stringify(precache));
    writeFileSync(file, text);
  },
};

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  oxc: { jsx: { runtime: 'automatic' } },
  plugins: [stampServiceWorker],
  build: { chunkSizeWarningLimit: 1500 }, // three.js is most of the bundle
  test: { include: ['tests/sim/**/*.test.ts', 'tests/ui/**/*.test.ts'], environment: 'node', testTimeout: 30_000 }, // sculpting gear takes up to 9 s on GitHub's build machine
});
