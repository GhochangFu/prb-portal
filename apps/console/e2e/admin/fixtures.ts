// The Playwright fixtures of the admin console tests: `world` (world.ts) and `control`
// (control.ts). Each test gets the state E: the fixture `world` calls reset() before the test,
// also when the test does not use it.
import { test as base } from '@playwright/test';
import { control, type Control } from './control';
import { createWorld, openConnections, type Connections, type World } from './world';

export const test = base.extend<{ world: World; control: Control }, { connections: Connections }>({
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
  control: async ({}, use) => {
    await use(control);
  },
});

export { expect } from '@playwright/test';
