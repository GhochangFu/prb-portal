import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// The timing run (TC-R1-01-51): the test of the built entry file, which must stop in less than
// 10 s. It runs after the normal run, 1 file at a time, with no coverage, so that no other test
// loads the runner.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/timing/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
