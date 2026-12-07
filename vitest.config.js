import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.js', 'apps/api/src/**/*.test.js', 'apps/worker/src/**/*.test.js'],
    environment: 'node',
    coverage: { include: ['packages/core/src/**'] },
  },
});
