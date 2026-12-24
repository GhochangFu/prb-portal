import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 'server-only' of Next.js is not a package of the repository (Next.js resolves it in the build).
  resolve: {
    alias: { 'server-only': fileURLToPath(new URL('test/server-only.ts', import.meta.url)) },
  },
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    // The default of 5 s is too short on a busy CI machine. The other packages use 30 s or more.
    testTimeout: 30_000,
    // The console tests run behind 1 trusted proxy, as the e2e stack (TRUST_PROXY_HOPS, R1-46).
    env: { TRUST_PROXY_HOPS: '1' },
    coverage: {
      provider: 'v8',
      include: ['app/**/*.ts', 'lib/**/*.ts', 'proxy.ts', 'next.config.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
