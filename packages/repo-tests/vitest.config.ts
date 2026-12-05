import { defineConfig } from 'vitest/config';

// Checks of the repository files (ESLint rules, CI workflow, dev stack, .env.example).
// The image and dev stack tests need Docker and run with their own configs.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['src/images.test.ts', 'src/dev-stack.test.ts'],
    testTimeout: 30_000,
  },
});
