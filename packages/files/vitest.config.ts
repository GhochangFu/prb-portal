import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // The job functions need PostgreSQL, Redis and the store: apps/worker/test/file-print.test.ts
      // runs them (TC-R1-15-45 to -53). The thresholds of P19 are for the rest.
      exclude: ['src/jobs/print-job.ts', 'src/jobs/rows.ts', 'src/jobs/sweep-job.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 95 },
    },
  },
});
