// The session check of proxy.ts and the status pages of the console (R1-24 Task 7). The requests
// go to the console with no browser (the fixture `request`); no redirect is followed.
import type { APIResponse } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, T0, UA } from './ports';
import { STAFF_COOKIE } from './world';

const NO_REDIRECT = { maxRedirects: 0 };
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

// The path and the query of the Location header.
function location(res: APIResponse): string {
  return new URL(res.headers().location ?? '', E2E_ORIGIN).toString().slice(E2E_ORIGIN.length);
}

// The Set-Cookie lines of an answer.
function setCookies(res: APIResponse): string[] {
  return res
    .headersArray()
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .map((header) => header.value);
}

test('probe: a rewrite of proxy.ts keeps its status', async ({ request, world }) => {
  await world.seed('PU1');
  await world.logIn({ request }, 'PU1');
  const res = await request.get('/dashboard', NO_REDIRECT);
  expect(res.status()).toBe(403);
  expect(await res.text()).toContain('You do not have access to this page');
});

test('TC-R1-24-24 a page with no session gives 303 to /sign-in with its returnTo', async ({
  request,
  world,
}) => {
  await world.seedST();
  const before = await world.auditCounts();
  const cases: [string, string][] = [
    ['/dashboard?drive=kpsi26', '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26'],
    ['/account/password', '/sign-in?returnTo=%2Faccount%2Fpassword'],
    ['/', '/sign-in?returnTo=%2F'],
  ];
  for (const [path, target] of cases) {
    const res = await request.get(path, NO_REDIRECT);
    expect(res.status(), path).toBe(303);
    expect(location(res), path).toBe(target);
    const body = await res.text();
    expect(body, path).not.toContain('165');
    expect(body, path).not.toContain('kpsi26');
  }
  expect(await world.auditCounts()).toEqual(before);
});

test('TC-R1-24-25 a cookie of a wrong form or an ended session gives 303 and clears the cookie', async ({
  request,
  world,
}) => {
  await world.seedST();
  for (const token of ['abc', 'A'.repeat(43)]) {
    const res = await request.get('/dashboard', {
      ...NO_REDIRECT,
      headers: { cookie: `${STAFF_COOKIE}=${token}` },
    });
    expect(res.status(), token).toBe(303);
    expect(location(res), token).toBe('/sign-in?returnTo=%2Fdashboard&notice=session-ended');
    const cleared = setCookies(res).filter((line) => line.startsWith(`${STAFF_COOKIE}=`));
    expect(cleared, token).toHaveLength(1);
    expect(cleared[0], token).toMatch(/^__Host-prb_staff=; .*Max-Age=0/);
    expect(await res.text(), token).not.toContain('165');
  }
});

test('TC-R1-24-31 an admin group that fails gives 503 with the request ID and no detail', async ({
  request,
  world,
  control,
}) => {
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  await control.redisStop();
  const res = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(res.status()).toBe(503);
  const body = await res.text();
  expect(body).toContain('The console is not available now. Try again later.');
  const requestId = new RegExp(`Request ID: (${UUID})`).exec(body)?.[1];
  expect(requestId).toBeDefined();
  expect(res.headers()['x-request-id']).toBe(requestId);
  for (const detail of ['ECONNREFUSED', '127.0.0.1:3108', '3107', '   at ', 'Redis', 'redis']) {
    expect(body.includes(detail), detail).toBe(false);
  }
  expect(setCookies(res).filter((line) => line.startsWith(`${STAFF_COOKIE}=`))).toEqual([]);
  const lines = (await world.consoleLog()).filter((line) => line.includes('admin_api_unavailable'));
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
    event: 'admin_api_unavailable',
    requestId,
    path: '/admin/v1/me',
    status: 500,
  });
});

test('TC-R1-24-36 the role comes from the admin group for each request', async ({
  request,
  world,
  control,
  playwright,
}) => {
  await world.seedST();
  await control.clock(T0);
  const pa1 = await world.seed('PA1');
  await world.seed('SA1');
  await world.logIn({ request }, 'PA1');
  const before = await request.get('/', NO_REDIRECT);
  expect(before.status()).toBe(200);
  expect(await before.text()).toContain('href="/dashboard"');

  const admin = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    await world.logIn({ request: admin }, 'SA1');
    const change = await admin.put(`/admin/v1/staff/${pa1.id}/role`, {
      headers: { origin: E2E_ORIGIN },
      data: { role: 'prb_user', reason: 'R1-24 test: the role changes' },
    });
    expect(change.status()).toBe(200);
  } finally {
    await admin.dispose();
  }

  // R1-07 ends each session of the account at a role change: no figure, the sign-in page.
  const ended = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(ended.status()).toBe(303);
  expect(location(ended)).toBe(
    '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended',
  );
  expect(await ended.text()).not.toContain('165');

  // A new session (the next TOTP step) has the new role.
  await control.clock(T0 + 60_000);
  await world.logIn({ request }, 'PA1');
  const dashboard = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(dashboard.status()).toBe(403);
  const text = await dashboard.text();
  expect(text).toContain('You do not have access to this page');
  expect(text).not.toContain('165');
  const home = await request.get('/', NO_REDIRECT);
  expect(home.status()).toBe(200);
  expect(await home.text()).not.toContain('href="/dashboard"');
});
