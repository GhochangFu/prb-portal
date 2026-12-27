// The end of a session on the dashboard, the automatic refresh that does not keep a session alive,
// and the client address of the audit events (R1-24 Task 10). The requests go to the console with
// no browser (the fixture `request`) unless a test names a browser; no redirect is followed.
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { TEXT } from '../../lib/messages';
import { expect, test } from './fixtures';
import { API_PORT, E2E_ORIGIN, NEXT_PORT, T0, UA } from './ports';
import { ME, STAFF_COOKIE } from './world';

const NO_REDIRECT = { maxRedirects: 0 };
const STATISTICS = '/admin/v1/dashboard/drives/kpsi26/statistics';
const SECOND = 1_000;

// The path and the query of the Location header.
function location(res: APIResponse): string {
  return new URL(res.headers().location ?? '', E2E_ORIGIN).toString().slice(E2E_ORIGIN.length);
}

function setCookies(res: APIResponse): string[] {
  return res
    .headersArray()
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .map((header) => header.value);
}

async function staffToken(request: APIRequestContext): Promise<string> {
  const cookie = (await request.storageState()).cookies.find((item) => item.name === STAFF_COOKIE);
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.value;
}

test('TC-R1-24-26 an idle or an old session goes back to the sign-in page', async ({
  request,
  world,
  control,
}) => {
  await world.seedST();
  await control.clock(T0);
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');

  // (a) 1 s before the idle end: the figures.
  await control.clock(T0 + 899 * SECOND);
  const open = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(open.status()).toBe(200);
  expect(await open.text()).toContain('165');

  // (b) 901 s after the last request: the session has ended.
  await control.clock(T0 + (899 + 901) * SECOND);
  const ended = await request.get('/dashboard?drive=wbpc26', NO_REDIRECT);
  expect(ended.status()).toBe(303);
  expect(location(ended)).toBe(
    '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dwbpc26&notice=session-ended',
  );
  const cleared = setCookies(ended).filter((line) => line.startsWith(`${STAFF_COOKIE}=`));
  expect(cleared).toHaveLength(1);
  expect(cleared[0]).toMatch(/^__Host-prb_staff=; .*Max-Age=0/);
  expect(await ended.text()).not.toContain('1234567');

  // (c) A request each 600 s keeps the session up to the absolute end at T1+28800. A new
  // sign-in at T1 (1 h after T0: a new TOTP step; R1-07 refuses a code that was used).
  const T1 = T0 + 3_600 * SECOND;
  await control.clock(T1);
  await world.logIn({ request }, 'PA1');
  const times = [];
  for (let s = 600; s <= 28_200; s += 600) times.push(s);
  times.push(28_799);
  for (const s of times) {
    await control.clock(T1 + s * SECOND);
    const res = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
    expect(res.status(), `T1+${String(s)}`).toBe(200);
    await res.dispose();
  }
  await control.clock(T1 + 28_800 * SECOND);
  const old = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(old.status()).toBe(303);
  expect(location(old)).toBe(
    '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended',
  );
});

test('TC-R1-24-27 a disabled account goes back to the sign-in page at "Refresh"', async ({
  page,
  world,
  playwright,
}) => {
  await world.seedST();
  const pa1 = await world.seed('PA1');
  await world.seed('SA1');
  await world.logIn(page, 'PA1');
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/dashboard?drive=kpsi26');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await expect(refresh).toBeVisible();

  const admin = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    await world.logIn({ request: admin }, 'SA1');
    const disable = await admin.post(`/admin/v1/staff/${pa1.id}/disable`, {
      headers: { origin: E2E_ORIGIN },
      data: { reason: 'R1-24 test: the account is disabled' },
    });
    expect(disable.status()).toBe(200);
  } finally {
    await admin.dispose();
  }

  await refresh.click();
  await page.waitForURL(
    (url) =>
      url.pathname === '/sign-in' &&
      url.search === '?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended',
  );
  await expect(page.locator('main')).toContainText(TEXT.sessionEnded);
  await expect(page.locator('body')).not.toContainText('165');
  expect(errors).toEqual([]);
});

// R1-133: at the end of the session, 2 parts of the page get 401 at the same time. The warning goes
// to /sign-in/ended, and that answer clears the cookie. The automatic refresh then opened the page
// again with no cookie, and the sign-in page had no notice. This test makes that order each time.
test('TC-R1-133-01 the automatic refresh shows the ended notice also when the cookie is already cleared', async ({
  page,
  world,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await world.logIn(page, 'PA1');
  // The clock of the page stands still from the load: only runFor moves it.
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + SECOND);
  await page.goto('/dashboard?drive=kpsi26');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();

  await page.context().clearCookies({ name: STAFF_COOKIE });
  const answer = page.waitForResponse((res) => new URL(res.url()).pathname === STATISTICS);
  await page.clock.runFor(60 * SECOND);
  const refreshed = await answer;
  expect(refreshed.status()).toBe(401);
  expect(refreshed.request().headers()['x-prb-background']).toBe('1');

  await page.waitForURL((url) => url.pathname === '/sign-in');
  const shown = new URL(page.url());
  expect(shown.pathname + shown.search).toBe(
    '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended',
  );
  await expect(page.locator('main')).toContainText(TEXT.sessionEnded);
});

test('TC-R1-24-65 the automatic refresh does not keep a session alive', async ({
  request,
  world,
  control,
}) => {
  await world.seedST();
  await control.clock(T0);
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  const background = { headers: { 'x-prb-background': '1' } };
  for (let s = 60; s <= 840; s += 60) {
    await control.clock(T0 + s * SECOND);
    const res = await request.get(STATISTICS, background);
    expect(res.status(), `T0+${String(s)}`).toBe(200);
  }
  await control.clock(T0 + 899 * SECOND);
  expect((await request.get(STATISTICS, background)).status()).toBe(200);
  await control.clock(T0 + 901 * SECOND);
  const ended = await request.get('/dashboard', NO_REDIRECT);
  expect(ended.status()).toBe(303);
  expect(location(ended)).toBe('/sign-in?returnTo=%2Fdashboard&notice=session-ended');

  // A second run at T1 (a new TOTP step): a refresh with the button (no header) moves the idle
  // end.
  const T1 = T0 + 3_600 * SECOND;
  await control.clock(T1);
  await world.logIn({ request }, 'PA1');
  await control.clock(T1 + 600 * SECOND);
  expect((await request.get(STATISTICS)).status()).toBe(200);
  await control.clock(T1 + 1_499 * SECOND);
  const kept = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  expect(kept.status()).toBe(200);
  expect(await kept.text()).toContain('165');
});

test('TC-R1-24-70 the audit events have the client address of the trusted hop and the device', async ({
  request,
  world,
  control,
  playwright,
}) => {
  await world.seedST();
  // Each sign-in in its own TOTP step (R1-07 refuses a code that was used).
  let step = 0;
  await control.clock(T0);
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  const cookie = `${STAFF_COOKIE}=${await staffToken(request)}`;
  const direct = (forwardedFor: string): Promise<Response> =>
    fetch(`http://127.0.0.1:${String(NEXT_PORT)}/dashboard?drive=kpsi26`, {
      headers: { cookie, 'user-agent': UA, 'x-forwarded-for': forwardedFor },
      redirect: 'manual',
    });

  for (const forwardedFor of ['203.0.113.7', '198.51.100.9, 203.0.113.7']) {
    const before = {
      list: (await world.auditEvents('dashboard.drive_list_read')).length,
      stats: (await world.auditEvents('dashboard.statistics_read')).length,
    };
    const res = await direct(forwardedFor);
    expect(res.status, forwardedFor).toBe(200);
    expect(await res.text(), forwardedFor).toContain('165');
    const list = await world.auditEvents('dashboard.drive_list_read');
    const stats = await world.auditEvents('dashboard.statistics_read');
    expect(list.length, forwardedFor).toBe(before.list + 1);
    expect(stats.length, forwardedFor).toBe(before.stats + 1);
    for (const event of [list.at(-1), stats.at(-1)]) {
      expect(event, forwardedFor).toMatchObject({ ip: '203.0.113.7', device: UA });
    }

    // A sign-in directly on M with the same header.
    const onM = await playwright.request.newContext({
      baseURL: `http://127.0.0.1:${String(API_PORT)}`,
      userAgent: UA,
      extraHTTPHeaders: { 'x-forwarded-for': forwardedFor },
    });
    try {
      step += 1;
      await control.clock(T0 + step * 30 * SECOND);
      await world.logIn({ request: onM }, 'PA1');
    } finally {
      await onM.dispose();
    }
    const login = (await world.auditEvents('staff.login')).at(-1);
    expect(login, forwardedFor).toMatchObject({ ip: '203.0.113.7', device: UA });
  }

  // (c) A last entry that is not an IP address.
  const bad = await direct("1.2.3.4'; drop table audit_event--");
  expect(bad.status).toBe(400);
  await bad.body?.cancel();
  const table = await world.central((client) =>
    client.query<{ name: string | null }>("select to_regclass('public.audit_event')::text as name"),
  );
  expect(table.rows[0]?.name).toBe('audit_event');
  expect(JSON.stringify(await world.mLog())).not.toContain('syntax error');
});

test('TC-R1-24-25 (page) a session that ends after the check of the proxy clears the cookie', async ({
  request,
  world,
  control,
}) => {
  await world.seedST();
  await control.clock(T0);
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  const me = await request.get(ME);
  expect(me.status()).toBe(200);
  // The session ends (901 s idle); the check of the proxy (GET /admin/v1/me) still gets the staff
  // member, so the page calls the admin group and gets 401.
  await control.clock(T0 + 901 * SECOND);
  await control.fault({ method: 'GET', path: ME, status: 200, body: await me.text() });

  let res = await request.get('/dashboard?drive=kpsi26', NO_REDIRECT);
  const cookies: string[] = [];
  for (let hop = 0; hop < 3 && res.status() >= 300 && res.status() < 400; hop += 1) {
    cookies.push(...setCookies(res));
    const next = location(res);
    if (next.startsWith('/sign-in?')) break;
    res = await request.get(next, NO_REDIRECT);
  }
  expect(location(res)).toBe(
    '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended',
  );
  const cleared = cookies.filter((line) => line.startsWith(`${STAFF_COOKIE}=`));
  expect(cleared).toHaveLength(1);
  expect(cleared[0]).toMatch(/^__Host-prb_staff=; .*Max-Age=0/);
  const jar = (await request.storageState()).cookies;
  expect(jar.find((item) => item.name === STAFF_COOKIE)).toBeUndefined();
});
