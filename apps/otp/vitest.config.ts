import swc from 'unplugin-swc';
import { configDefaults, defineConfig } from 'vitest/config';

// SWC emits the decorator metadata that NestJS needs for dependency injection. Each test file
// starts its own Redis (and its own PostgreSQL when it needs the worker), so there is no global
// setup.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.test.ts'],
    // The timing tests run in a second run of their own (vitest.timing.config.ts).
    exclude: [...configDefaults.exclude, 'test/timing/**'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts runs as a child process in its test (TC-R1-05-73); V8 coverage does not measure
      // child processes.
      exclude: ['src/main.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
