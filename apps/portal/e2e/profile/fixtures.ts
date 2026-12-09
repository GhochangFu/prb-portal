// The Playwright fixtures of the profile tests: `world` (world.ts). Each test gets the state E:
// the fixture calls reset() before the test, also when the test does not use `world`.
import { test as base } from '@playwright/test';
import { createWorld, openConnections, type Connections, type World } from './world';

export const test = base.extend<{ world: World }, { connections: Connections }>({
  connections: [
    // Playwright reads the names of the fixtures that a fixture needs from this pattern: none.
    async ({}, use) => {
      const connections = openConnections();
      await use(connections);
      await connections.close();
    },
    { scope: 'worker' },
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
