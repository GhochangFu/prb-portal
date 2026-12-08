import { defineConfig } from 'vitest/config';

// The timing run of the rule engine: the tests that measure run times (TC-R1-09-16, -17, -36,
// -64, -65). They run after the normal run, 1 file at a time, with no coverage, so that no other
// test changes the times.
export default defineConfig({
  test: {
    include: ['test/timing/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 180_000,
  },
});
