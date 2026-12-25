import { defineConfig } from 'vitest/config';

// Checks of the repository files (ESLint rules, CI workflow, dev stack, .env.example).
// The image and dev stack tests need Docker and run with their own configs.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: [
      'src/images.test.ts',
      'src/images-api.test.ts',
      'src/images-client-files.test.ts',
      'src/images-otp.test.ts',
      'src/dev-stack.test.ts',
    ],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // images.ts serves only the image tests, which run with vitest.images.config.ts.
      exclude: ['src/**/*.test.ts', 'src/lint-fixture.ts', 'src/images.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
