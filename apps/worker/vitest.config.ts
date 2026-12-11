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
      // not measure child processes. dev-sms-log.ts is the entry of the script dev:sms-log
      // (local development only); test/sms-log-adapter.test.ts tests its adapter.
      exclude: ['src/**/*.test.ts', 'src/main.ts', 'src/dev-sms-log.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
