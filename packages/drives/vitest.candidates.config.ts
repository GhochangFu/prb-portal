import { defineConfig } from 'vitest/config';

// Writes the candidate files of the acceptance drives (`pnpm --filter @prb/drives
// candidates:write`). The normal test run does not include this file.
export default defineConfig({
  test: {
    include: ['test/acceptance/write-candidates.ts'],
  },
});
