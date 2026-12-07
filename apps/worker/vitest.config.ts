import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // The entry file test runs in a second run of its own (vitest.timing.config.ts, TC-R1-01-51).
    exclude: [...configDefaults.exclude, 'test/timing/**'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts runs as a child process in its test (TC-R1-01-48); V8 coverage does
      // not measure child processes.
      exclude: ['src/**/*.test.ts', 'src/main.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
