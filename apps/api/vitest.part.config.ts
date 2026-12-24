import { defineConfig } from 'vitest/config';
import whole from './vitest.config.js';

// 1 part of the API suite in CI (`--shard=i/n`, R1-123). A part does not have the full coverage, so
// it checks no coverage limit and prints no coverage. The CI job `test-merge` checks the limits of
// vitest.config.ts on the merged coverage of all parts (packages/repo-tests/src/merge-parts.ts).
// Nothing else differs from vitest.config.ts.
export default defineConfig({
  ...whole,
  test: {
    ...whole.test,
    coverage: { ...whole.test?.coverage, thresholds: {}, reporter: [] },
  },
});
