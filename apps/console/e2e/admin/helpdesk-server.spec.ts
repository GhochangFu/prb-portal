// The server routes of the helpdesk search through the console (R1-25 Task 10): the search route
// with its form token (TC-R1-25-60), no data for a request with no session (TC-R1-25-63), and the
// write methods that the console refuses (TC-R1-25-64). The tests use request contexts of the
// console origin (no browser). Each test starts with hd.reset() and ends with it too
// (helpdesk-world.ts). They also check the Next.js 16 behaviour that the routes use: the header
// entry of /helpdesk/:path* wins over the entry of each path, and a route handler with only POST
// gives 405 for GET.
import { createHmac } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  CANDIDATE_VALUES,
  M_HELPDESK,
  SEARCH_ROUTE,
  helpdeskWorld,
  type HelpdeskE2e,
} from './helpdesk-world';
import { E2E_ORIGIN, UA } from './ports';
import { STAFF_COOKIE, type MRequest, type SeedName, type World } from './world';

test.afterEach(async ({ world }) => {
  await helpdeskWorld(world).reset();
});

const NO_REDIRECT = { maxRedirects: 0 };
const SEARCH_PATH = `${M_HELPDESK}/search`;

type Playwright = Parameters<Parameters<typeof test>[2]>[0]['playwright'];

// A request context of the console origin with the session of `name` (seeded when it is not).
async function session(
  world: World,
  playwright: Playwright,
  name: SeedName,
): Promise<APIRequestContext> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  const context = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  await world.logIn({ request: context }, name);
  return context;
}

async function cookieOf(context: APIRequestContext): Promise<string> {
  const cookie = (await context.storageState()).cookies.find((item) => item.name === STAFF_COOKIE);
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.value;
}

// The form token of the search page of the session (the hidden field of the form).
async function pageToken(context: APIRequestContext): Promise<string> {
  const res = await context.get('/helpdesk', NO_REDIRECT);
  expect(res.status(), 'GET /helpdesk').toBe(200);
  const found = /name="token" value="([^"]+)"/.exec(await res.text());
  if (found?.[1] === undefined) throw new Error('no form token on the page');
  return found[1];
}

function searchOf(
  context: APIRequestContext,
  data: unknown,
  headers: Record<string, string> = {},
): Promise<APIResponse> {
  return context.post(SEARCH_ROUTE, {
    data,
    headers: { origin: E2E_ORIGIN, ...headers },
    ...NO_REDIRECT,
  });
}

// The requests of M to the helpdesk routes in the running test.
async function helpdeskCalls(world: World): Promise<MRequest[]> {
  return (await world.mRequests()).filter((line) => line.path.startsWith(M_HELPDESK));
}

function location(res: APIResponse): string {
  return new URL(res.headers().location ?? '', E2E_ORIGIN).toString().slice(E2E_ORIGIN.length);
}

function expectNoCandidateValue(text: string, label: string): void {
  for (const value of CANDIDATE_VALUES) {
    expect(text.includes(value), `${label} has ${value}`).toBe(false);
  }
}

async function seedWorld(world: World): Promise<{ hd: HelpdeskE2e; h1: string }> {
  const hd = helpdeskWorld(world);
  await hd.reset();
  const ids = await hd.hw();
  return { hd, h1: ids.H1 };
}

test('TC-R1-25-60 the search route needs the form token of the session and the Origin of the console', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const { hd } = await seedWorld(world);
  const sa1 = await session(world, playwright, 'SA1');
  const pu1 = await session(world, playwright, 'PU1');
  try {
    const token = await pageToken(sa1);
    // P15: base64url(HMAC-SHA256(key = session token, 'helpdesk-search')).
    expect(token).toBe(
      createHmac('sha256', await cookieOf(sa1))
        .update('helpdesk-search')
        .digest('base64url'),
    );
    const pu1Token = await pageToken(pu1);
    expect(pu1Token).not.toBe(token);
    const values = { kind: 'mobile', value: '9876543210' };

    // P14: the page /helpdesk has Referrer-Policy no-referrer (the later headers() entry wins);
    // another page keeps the global same-origin.
    const helpdeskPage = await sa1.get('/helpdesk', { maxRedirects: 0 });
    expect(helpdeskPage.status()).toBe(200);
    expect(helpdeskPage.headers()['referrer-policy']).toBe('no-referrer');
    const dashboardPage = await sa1.get('/dashboard', { maxRedirects: 0 });
    expect(dashboardPage.status()).toBe(200);
    expect(dashboardPage.headers()['referrer-policy']).toBe('same-origin');

    // (a) the form token of the page: 200 JSON with 1 item.
    const done = await searchOf(sa1, { token, ...values });
    expect(done.status()).toBe(200);
    const body = (await done.json()) as { kind: string; items: { registrationNo: string }[] };
    expect(body.kind).toBe('mobile');
    expect(body.items.map((item) => item.registrationNo)).toEqual(['WBPRB26R0000001']);
    // The headers of the answer: no-store, and the entry /helpdesk/:path* of next.config.ts wins
    // for Referrer-Policy; the other headers of the entry of each path stay.
    expect(done.headers()['cache-control']).toContain('no-store');
    expect(done.headers()['referrer-policy']).toBe('no-referrer');
    expect(done.headers()['x-frame-options']).toBe('DENY');
    expect(done.headers()['x-content-type-options']).toBe('nosniff');
    expect(done.headers()['set-cookie']).toBeUndefined();
    expect(await hd.searchEvents()).toHaveLength(1);
    expect(await helpdeskCalls(world)).toEqual([
      { method: 'POST', path: SEARCH_PATH, status: 200 },
    ]);

    // (b) no token, (c) the token of the page of PU1, (d) a changed token: 403 and no call.
    const changed = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    for (const [label, data] of [
      ['(b)', values],
      ['(c)', { token: pu1Token, ...values }],
      ['(d)', { token: changed, ...values }],
    ] as const) {
      const refused = await searchOf(sa1, data);
      expect(refused.status(), label).toBe(403);
      expect(await refused.json(), label).toEqual({ error: 'forbidden' });
    }
    expect(await helpdeskCalls(world)).toHaveLength(1);

    // (e) the token of (a) and another Origin: the admin group refuses it (R1-07).
    const forged = await searchOf(
      sa1,
      { token, ...values },
      { origin: 'http://evil.example.test' },
    );
    expect(forged.status()).toBe(403);
    expect(await forged.json()).toEqual({ error: 'forbidden' });
    const calls = await helpdeskCalls(world);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({ method: 'POST', path: SEARCH_PATH, status: 403 });

    // No new event for (b) to (e).
    expect(await hd.searchEvents()).toHaveLength(1);
  } finally {
    await sa1.dispose();
    await pu1.dispose();
  }
});

test('TC-R1-25-63 a request with no session gets no candidate value and reaches no helpdesk route of M', async ({
  world,
  playwright,
}) => {
  test.setTimeout(60_000);
  const { h1 } = await seedWorld(world);
  const counts = await world.auditCounts();
  const context = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    for (const path of [
      '/helpdesk',
      `/helpdesk/candidates/${h1}`,
      `/helpdesk/candidates/${h1}/files/kpsi26/photo`,
    ]) {
      const res = await context.get(path, NO_REDIRECT);
      expect(res.status(), path).toBe(303);
      expect(location(res), path).toBe(`/sign-in?returnTo=${encodeURIComponent(path)}`);
      expectNoCandidateValue(await res.text(), path);
    }
    const posted = await searchOf(context, { kind: 'mobile', value: '9876543210' });
    expect(posted.status()).toBe(401);
    const text = await posted.text();
    expect(JSON.parse(text)).toEqual({ error: 'unauthorized' });
    expect(posted.headers().location).toBeUndefined();
    expectNoCandidateValue(text, 'POST /helpdesk/search');
    expect(await helpdeskCalls(world)).toEqual([]);
    expect(await world.auditCounts()).toEqual(counts);
  } finally {
    await context.dispose();
  }
});

test('TC-R1-25-64 a write method on the helpdesk paths gives 405 and reaches no route of M', async ({
  world,
  playwright,
}) => {
  test.setTimeout(60_000);
  const { h1 } = await seedWorld(world);
  const sa1 = await session(world, playwright, 'SA1');
  try {
    const counts = await world.auditCounts();
    const mark = (await world.mRequests()).length;
    const cases: [string, string[]][] = [
      [`/helpdesk/candidates/${h1}`, ['PUT', 'PATCH', 'DELETE', 'POST']],
      [`/helpdesk/candidates/${h1}/files/kpsi26/photo`, ['PUT', 'PATCH', 'DELETE', 'POST']],
      ['/helpdesk', ['PUT', 'DELETE', 'POST']],
    ];
    for (const [path, methods] of cases) {
      for (const method of methods) {
        const res = await sa1.fetch(path, {
          method,
          headers: { origin: E2E_ORIGIN },
          data: { kind: 'mobile', value: '9876543210' },
          ...NO_REDIRECT,
        });
        const label = `${method} ${path}`;
        expect(res.status(), label).toBe(405);
        expect(res.headers().allow, label).toBe('GET, HEAD');
        expect(await res.text(), label).toBe('');
      }
    }
    // GET of the search route: Next.js gives 405 for a method that the route handler does not
    // export (the route has only POST).
    const get = await sa1.get(SEARCH_ROUTE, NO_REDIRECT);
    expect(get.status()).toBe(405);
    const getText = await get.text();
    expectNoCandidateValue(getText, 'GET /helpdesk/search');
    for (const technical of ['    at ', 'Error:', 'node_modules']) {
      expect(getText.includes(technical), technical).toBe(false);
    }
    // M gets no request for them (the GET asks only /me), and no data changes.
    const calls = (await world.mRequests()).slice(mark);
    expect(calls.filter((line) => line.path !== '/admin/v1/me')).toEqual([]);
    expect(await world.auditCounts()).toEqual(counts);
  } finally {
    await sa1.dispose();
  }
});
