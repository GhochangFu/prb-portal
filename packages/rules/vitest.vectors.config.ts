import { defineConfig } from 'vitest/config';

// Writes the vector files (`pnpm --filter @prb/rules vectors:write`). The normal test run does not
// include this file.
export default defineConfig({
  test: {
    include: ['test/support/write-vectors.ts'],
  },
});
