import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  build: { chunkSizeWarningLimit: 1500 }, // three.js is most of the bundle
  test: { include: ['tests/sim/**/*.test.ts', 'tests/ui/**/*.test.ts'], environment: 'node' },
});
