import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 'server-only' of Next.js is not a package of the repository (Next.js resolves it in the build).
  resolve: {
    alias: { 'server-only': fileURLToPath(new URL('test/server-only.ts', import.meta.url)) },
  },
  test: {
    include: ['test/**/*.test.ts'],
    // The default of 5 s is too short on a busy CI machine. The other packages use 30 s or more.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: [
        'app/**/*.{ts,tsx}',
        'components/**/*.{ts,tsx}',
        'lib/**/*.{ts,tsx}',
        // The parts of the guide script that need no browser. The other parts have no coverage number:
        // e2e/guide-tools.spec.ts and e2e/profile/drives/guide.spec.ts run them in a browser, and
        // guide-script.test.ts runs cli.ts as a command.
        'guide/{args,check,drive-file,guard,parts,texts}.ts',
        'proxy.ts',
        'instrumentation.ts',
        'next.config.ts',
      ],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
