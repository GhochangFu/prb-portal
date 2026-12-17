import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The integration tests start their own containers. They do not use the shared CI services.
    env: { TEST_POSTGRES_URL: '' },
    testTimeout: 60_000,
    hookTimeout: 180_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      // R1-68: the pure rule holdPlanOf has 95 % of its own.
      thresholds: { lines: 80, 'src/plan.ts': { lines: 95 } },
    },
  },
});
