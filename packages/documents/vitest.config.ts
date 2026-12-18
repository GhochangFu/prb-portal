import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      // TC-R1-17-63: 80 % for the package, 95 % for the template check and the template renderer.
      // R1-76: 95 % for the legacy codes, the security strings and the Code 39 bar list.
      thresholds: {
        lines: 80,
        'src/template/{check,render}.ts': { lines: 95 },
        'src/legacy/{codes,marks,code39}.ts': { lines: 95 },
      },
    },
  },
});
