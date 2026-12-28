// The rewrites of proxy.ts (the 403 page and the 404 page) stay inside the server (R1-138). Next.js
// compares the origin of the target with the origin of its own --hostname. When the 2 are not equal,
// it sends the rewrite to itself in a new HTTP request, which can break off (ECONNRESET, then 500).
// The header x-middleware-rewrite shows which way it takes: a path, or a URL with an origin.
import { expect, test } from './fixtures';

const NO_REDIRECT = { maxRedirects: 0 };

test('TC-R1-138-01 the 403 page and the 404 page come from the server with no second request', async ({
  request,
  world,
}) => {
  await world.seed('PU1');
  await world.logIn({ request }, 'PU1');

  const denied = await request.get('/audit-log', NO_REDIRECT);
  expect(denied.status()).toBe(403);
  expect(await denied.text()).toContain('You do not have access to this page');
  expect(denied.headers()['x-middleware-rewrite']).toBe('/view/no-access');

  const noPage = await request.get('/view/no-access', NO_REDIRECT);
  expect(noPage.status()).toBe(404);
  expect(noPage.headers()['x-middleware-rewrite']).toBe('/view');
});
