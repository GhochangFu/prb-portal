// The sign-out of the console (R1-24 Task 9): the page /sign-out with its button, the DELETE of
// R1-07 with the Origin rule, 2 sign-outs at the same time, and the notices of /sign-in.
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import { ME, SESSION, STAFF_COOKIE } from './world';

// A session key of R1-07 (the Redis client of M can add a prefix).
const SESSION_KEY = /(^|:)staff:sess:[0-9a-f]+$/;

test('TC-R1-24-28 "Sign out" ends the session and the back button shows no figure', async ({
  page,
  context,
  world,
  playwright,
}) => {
  await world.seedST();
  await world.seed('PA1');
  await signInInBrowser(page, world, 'PA1');
  await page.goto('/dashboard?drive=kpsi26');
  const token = (await context.cookies()).find((cookie) => cookie.name === STAFF_COOKIE)?.value;
  expect(token).toBeDefined();
  const deletes: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'DELETE' && new URL(req.url()).pathname === SESSION) {
      deletes.push(req.url());
    }
  });

  await page.getByRole('banner').getByRole('link', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-out$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign out');
  await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=signed-out`);
  await expect(page.getByText('You have signed out.')).toBeVisible();
  expect(deletes).toHaveLength(1);
  expect((await context.cookies()).some((cookie) => cookie.name === STAFF_COOKIE)).toBe(false);

  // Back to /sign-out: with no session the proxy sends the page to /sign-in again.
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  // The visible text only: the random names in the HTML (chunk files, nonces) can contain "165".
  expect(await page.locator('body').innerText()).not.toContain('165');

  const old = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    const me = await old.get(ME, { headers: { cookie: `${STAFF_COOKIE}=${token ?? ''}` } });
    expect(me.status()).toBe(401);
  } finally {
    await old.dispose();
  }
});

test('TC-R1-24-29 the sign-out needs the button and the console Origin', async ({
  request,
  world,
}) => {
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');

  // (a) The page only shows the button: it is not a POST form, and the session stays.
  const page = await request.get('/sign-out', { maxRedirects: 0 });
  expect(page.status()).toBe(200);
  const html = await page.text();
  expect(html).toContain('Sign out');
  // The display settings of the shell are a POST form; the main part of the page has no form.
  const main = /<main[^>]*>([\s\S]*)<\/main>/.exec(html)?.[1] ?? '';
  expect(main).toContain('>Sign out</button>');
  expect(main).not.toMatch(/<form/i);
  expect((await request.get(ME)).status()).toBe(200);

  // (b) and (c) Another site.
  const evil = await request.delete(SESSION, { headers: { origin: 'https://evil.example' } });
  expect(evil.status()).toBe(403);
  const crossSite = await request.delete(SESSION, { headers: { 'sec-fetch-site': 'cross-site' } });
  expect(crossSite.status()).toBe(403);
  expect((await request.get(ME)).status()).toBe(200);

  // (d) The console Origin.
  const own = await request.delete(SESSION, { headers: { origin: E2E_ORIGIN } });
  expect(own.status()).toBe(204);
  expect((await request.get(ME)).status()).toBe(401);
});

test('TC-R1-24-30 2 sign-outs at the same time both give 204 and end the session', async ({
  request,
  world,
  playwright,
}) => {
  // R1-07 writes the staff.logout event before it ends the session (a failed audit write keeps the
  // session). So 2 DELETE calls at the same time can each write 1 event: 1 or 2 events (lead
  // decision for R1-24; owner question Q12).
  await world.seed('PA1');
  await world.logIn({ request }, 'PA1');
  const token = (await request.storageState()).cookies.find(
    (cookie) => cookie.name === STAFF_COOKIE,
  )?.value;
  expect(token).toBeDefined();
  expect(
    (await world.redisKeys('*staff:sess:*')).filter((key) => SESSION_KEY.test(key)),
  ).toHaveLength(1);

  const second = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    const answers = await Promise.all([
      request.delete(SESSION, { headers: { origin: E2E_ORIGIN } }),
      second.delete(SESSION, {
        headers: { origin: E2E_ORIGIN, cookie: `${STAFF_COOKIE}=${token ?? ''}` },
      }),
    ]);
    expect(answers.map((res) => res.status())).toEqual([204, 204]);
  } finally {
    await second.dispose();
  }
  expect((await world.redisKeys('*staff:sess:*')).filter((key) => SESSION_KEY.test(key))).toEqual(
    [],
  );
  const events = await world.auditEvents('staff.logout');
  expect(events.length).toBeGreaterThanOrEqual(1);
  expect(events.length).toBeLessThanOrEqual(2);
});

test('TC-R1-24-25 (text) /sign-in shows the notice of an ended session', async ({ page }) => {
  await page.goto('/sign-in?returnTo=%2Fdashboard&notice=session-ended');
  await expect(page.getByText('Your session has ended. Sign in again.')).toBeVisible();
  await page.goto('/sign-in?notice=other');
  await expect(page.getByText('Your session has ended. Sign in again.')).toHaveCount(0);
});
