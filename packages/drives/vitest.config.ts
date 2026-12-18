import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      // TC-R1-22-89: the state of the edit window.
      thresholds: { lines: 95, 'src/edit-window.ts': { lines: 95 } },
    },
  },
});
