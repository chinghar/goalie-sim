import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  test: { include: ['tests/sim/**/*.test.ts'], environment: 'node' },
});
