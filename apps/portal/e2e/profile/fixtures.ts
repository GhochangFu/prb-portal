// The Playwright fixtures of the profile tests: `world` (world.ts). Each test gets the state E:
// the fixture calls reset() before the test, also when the test does not use `world`.
import { test as base } from '@playwright/test';
import { createWorld, openConnections, type Connections, type World } from './world';
import { LOCK_LIMIT_MS, lockWorld } from './world-lock';

export const test = base.extend<{ world: World }, { connections: Connections }>({
  connections: [
    // Playwright reads the names of the fixtures that a fixture needs from this pattern: none.
    // The worker holds the lock of the shared services for its whole life (world-lock.ts): the
    // projects `profile` and `account` never run tests at the same time.
    async ({}, use) => {
      const unlock = await lockWorld();
      try {
        const connections = openConnections();
        await use(connections);
        await connections.close();
      } finally {
        unlock();
      }
    },
    { scope: 'worker', timeout: LOCK_LIMIT_MS + 60_000 },
  ],
  world: [
    async ({ connections }, use) => {
      const world = createWorld(connections);
      await world.reset();
      await use(world);
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
