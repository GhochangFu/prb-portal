import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// The timing run of the API (R1-42 CI repair): the test of main.js measures the time until the
// process stops. It runs after the normal run, 1 file at a time, with no coverage, so that no other
// test changes the time.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/timing/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 180_000,
  },
});
