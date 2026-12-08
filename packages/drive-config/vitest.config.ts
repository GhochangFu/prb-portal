import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Each integration test file starts its own PostgreSQL container: the tests make roles and
    // databases with fixed names, so they cannot share the CI service (as @prb/db does).
    env: { TEST_POSTGRES_URL: '' },
    testTimeout: 60_000,
    hookTimeout: 180_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // cli.ts runs as a child process in its test; V8 coverage does not measure it.
      exclude: ['src/cli.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
