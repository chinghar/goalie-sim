import { readFileSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Offline play: stamp each build's id into dist/sw.js so a new version gets a fresh cache, plus the files it precaches:
// the page and every built file except the real-game and shootout data (cached once opened).
const DATA = /\/src\/(realgames|shootout)\/data\//;
const precache: string[] = [];
const stampServiceWorker: Plugin = {
  name: 'stamp-sw',
  apply: 'build',
  generateBundle(_, bundle) {
    precache.length = 0;
    precache.push('/');
    for (const f of Object.values(bundle)) {
      if (f.type === 'chunk' && f.moduleIds.length > 0 && f.moduleIds.every((id) => DATA.test(id))) continue;
      precache.push(`/${f.fileName}`);
    }
  },
  closeBundle() {
    const file = 'dist/sw.js';
    writeFileSync(file, readFileSync(file, 'utf8').replace('__BUILD_ID__', Date.now().toString(36)).replace('__PRECACHE__', JSON.stringify(precache)));
  },
};

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  plugins: [stampServiceWorker],
  build: { chunkSizeWarningLimit: 1500 }, // three.js is most of the bundle
  test: { include: ['tests/sim/**/*.test.ts', 'tests/ui/**/*.test.ts'], environment: 'node' },
});
