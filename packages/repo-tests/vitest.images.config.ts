import { defineConfig } from 'vitest/config';
import { imageApps } from './src/images.js';

// The api test file runs only when the api image is under test, so that no test is skipped.
const include = ['src/images.test.ts'];
if (imageApps().includes('api')) include.push('src/images-api.test.ts');

export default defineConfig({
  test: {
    include,
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
});
