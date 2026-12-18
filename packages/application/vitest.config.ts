import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      // TC-R1-16-64: the application number has 95 % of its own.
      // TC-R1-22-89: the edit plan and the fee of an edit.
      thresholds: {
        lines: 95,
        'src/number.ts': { lines: 95 },
        'src/edit.ts': { lines: 95 },
        'src/payment.ts': { lines: 95 },
      },
    },
  },
});
