import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// The timing run of the API (item plan R1-05 P12): the tests that measure answer times. They run
// after the normal run, 1 file at a time, with no coverage, so that no other test changes the times.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/timing/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 120_000,
  },
});
