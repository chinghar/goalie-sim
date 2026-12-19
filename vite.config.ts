import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Offline play: stamp each build's id into dist/sw.js so a new version gets a fresh cache.
const stampServiceWorker = {
  name: 'stamp-sw',
  apply: 'build' as const,
  closeBundle() {
    const file = 'dist/sw.js';
    writeFileSync(file, readFileSync(file, 'utf8').replace('__BUILD_ID__', Date.now().toString(36)));
  },
};

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  plugins: [stampServiceWorker],
  build: { chunkSizeWarningLimit: 1500 }, // three.js is most of the bundle
  test: { include: ['tests/sim/**/*.test.ts', 'tests/ui/**/*.test.ts'], environment: 'node' },
});
