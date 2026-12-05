import { defineConfig } from 'vitest/config';

// TC-R1-01-38 needs Docker Compose and free ports 5432, 6379, 9000, 8025 and 3000.
export default defineConfig({
  test: {
    include: ['src/dev-stack.test.ts'],
    testTimeout: 300_000,
    hookTimeout: 600_000,
  },
});
