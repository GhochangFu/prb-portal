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
      // P19: 80 % for the package, 95 % for the files of the entry ./pure.
      thresholds: {
        lines: 80,
        'src/{check,jpeg-size,pdf,sniff}.ts': { lines: 95 },
      },
    },
  },
});
