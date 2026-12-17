// Access, the session end and the network boundary of the duplicate pages in the browser (R1-26
// Task 14): a staff member without the permission gets no menu link and the 403 page, a pair that
// does not exist gives the 404 page, an ended session goes to the sign-in page (also with the back
// button), and the browser sends each request to the console origin only. Each test starts with
// dup.reset() and ends with it too (duplicate-world.ts).
import type { Browser, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { expectNoAxeViolations } from '../helpers';
import { DUPLICATES, R1, duplicateWorld } from './duplicate-world';
import { field, openPair, pairLink, pairUrl } from './duplicate-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { navLinks, signInInBrowser } from './pages';
import { SESSION, type SeedName, type World } from './world';

test.afterEach(async ({ world, playwright }) => {
  await duplicateWorld(world, playwright).reset();
});

const NO_ACCESS = 'You do not have access to this page';
const ENDED_TEXT = 'Your session has ended. Sign in again.';

async function signIn(page: Page, world: World, name: SeedName): Promise<void> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  await signInInBrowser(page, world, name);
}

// A page in a new browser context of the console origin.
async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  return context.newPage();
}

test('TC-R1-26-69 a staff member without the permission has no menu link and gets 403', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  await world.seed('PU1');
  await world.seed('PU7');
  await dup.revokeDuplicateCheck('PU7');

  for (const name of ['PU1', 'PU7'] as const) {
    const page = await newPage(browser);
    try {
      await signIn(page, world, name);
      await expect(navLinks(page).filter({ hasText: 'Duplicate check' })).toHaveCount(0);
      for (const path of ['/duplicates', `/duplicates/${q.Q1}`]) {
        const res = await page.goto(path);
        expect(res?.status(), `${name} ${path}`).toBe(403);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
        const text = await page.getByRole('main').innerText();
        for (const account of a) {
          expect(text.includes(account.name), `${name} ${path}`).toBe(false);
          expect(text.includes(account.registrationNo), `${name} ${path}`).toBe(false);
        }
        expect(text.includes('pairs match'), `${name} ${path}`).toBe(false);
        expect(text.includes('pair matches'), `${name} ${path}`).toBe(false);
      }
      await test.step(`axe on the 403 page of ${name}`, () => expectNoAxeViolations(page));
    } finally {
      await page.context().close();
    }
  }
});

test('TC-R1-26-70 a pair that does not exist gives the not-found page', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  await signIn(page, world, 'PU4');

  for (const id of [randomUUID(), 'abc']) {
    const mark = (await world.mRequests()).length;
    const res = await page.goto(`/duplicates/${id}`);
    expect(res?.status(), id).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Duplicate pair not found');
    await expect(page).toHaveTitle('Duplicate pair not found – WBPRB Admin Console');
    expect(await page.content()).not.toContain('duplicate_not_found');
    if (id === 'abc') {
      const calls = (await world.mRequests())
        .slice(mark)
        .filter((line) => line.path.startsWith(`${DUPLICATES}/`));
      expect(calls).toEqual([]);
    }
  }
});

test('TC-R1-26-71 an ended session goes to the sign-in, and the back button shows no pair', async ({
  browser,
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  const [a1, a2] = [a[0], a[1]];
  if (a1 === undefined || a2 === undefined) throw new Error('no accounts');

  // (a) SA1 disables PU4 while the list is open.
  await signIn(page, world, 'PU4');
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/duplicates?drive=kpsi26');
  const link = pairLink(page, a1.registrationNo, a2.registrationNo);
  await expect(link).toBeVisible();
  const admin = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    await world.seed('SA1');
    await world.logIn({ request: admin }, 'SA1');
    const disable = await admin.post(`/admin/v1/staff/${world.seeded('PU4').id}/disable`, {
      headers: { origin: E2E_ORIGIN },
      data: { reason: 'R1-26 test: the account is disabled' },
    });
    expect(disable.status()).toBe(200);
  } finally {
    await admin.dispose();
  }
  // A click before the hydration does nothing: click again until the page changes.
  await expect(async () => {
    if (new URL(page.url()).pathname === '/duplicates') await link.click();
    await expect(page).toHaveURL(/\/sign-in\?/, { timeout: 1000 });
  }).toPass();
  const target = new URL(page.url());
  expect(target.pathname).toBe('/sign-in');
  expect(target.searchParams.get('returnTo')).toBe(`/duplicates/${q.Q1}`);
  await expect(page.getByRole('main')).toContainText(ENDED_TEXT);
  const text = await page.locator('body').innerText();
  for (const account of a) expect(text.includes(account.name), account.name).toBe(false);
  expect(errors).toEqual([]);

  // (b) A new run: "Sign out" on the pair page, then the back button.
  const other = await newPage(browser);
  try {
    // PU4 is disabled: the test uses PU7 (the same grant duplicate.check with no drive).
    await signIn(other, world, 'PU7');
    await other.goto(`/duplicates/${q.Q1}`);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText('Duplicate pair');
    expect((await other.goto(`/duplicates/${q.Q1}`))?.headers()['cache-control']).toContain(
      'no-store',
    );
    const signOut = other.getByRole('banner').getByRole('link', { name: 'Sign out' });
    await expect(async () => {
      if (new URL(other.url()).pathname !== '/sign-out') await signOut.click();
      await expect(other).toHaveURL(/\/sign-out$/, { timeout: 1000 });
    }).toPass();
    await other.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
    await expect(other).toHaveURL(/\/sign-in\?notice=signed-out$/);
    const names = a.map((account) => account.name);
    for (let back = 0; back < 2; back += 1) {
      await other.goBack();
      await expect(other).toHaveURL(/\/sign-in\?returnTo=/);
      await expect(other.getByRole('heading', { level: 1 })).toHaveText('Sign in');
      const shown = await other.locator('body').innerText();
      for (const name of names) expect(shown.includes(name), name).toBe(false);
    }
  } finally {
    await other.context().close();
  }
});

test('TC-R1-26-72 the browser sends each request of the duplicate pages to the console origin', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  const [a1, a2] = [a[0], a[1]];
  if (a1 === undefined || a2 === undefined) throw new Error('no accounts');
  await signIn(page, world, 'PU4');
  // R1-25: the first page of PU4 is the helpdesk search (its grant helpdesk.search in wbpc26).
  await expect(page).toHaveURL(/\/helpdesk$/);
  await page.goto('/duplicates');

  // The record starts after the sign-in (planner decision D21).
  const urls: string[] = [];
  const bodies: Promise<string>[] = [];
  page.on('request', (request) => urls.push(request.url()));
  page.on('response', (response) => {
    const type = response.headers()['content-type'] ?? '';
    if (type.startsWith('text/html') || type.startsWith('text/x-component')) {
      bodies.push(response.text().catch(() => ''));
    }
  });

  // TC-R1-26-56 and TC-R1-26-57.
  await page.reload();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    '6 pairs match these filters.',
  );
  await field(page, 'Drive').selectOption('kpsi26');
  await field(page, 'Age of the pair').selectOption({ label: 'Older than 7 days' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/age=7/);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    '3 pairs match these filters.',
  );
  // The confirm of Q1 (TC-R1-26-61).
  await openPair(page, pairLink(page, a1.registrationNo, a2.registrationNo), q.Q1);
  await field(page, 'Reason for the confirm').fill(R1);
  await page.getByRole('button', { name: 'Confirm: same person' }).click();
  // The filters of the queue stay in the query (TC-R1-26-83).
  await expect(page).toHaveURL(
    pairUrl(q.Q1, 'confirmed', { status: 'open', drive: 'kpsi26', age: '7' }),
  );
  await expect(page.getByRole('main').getByRole('status')).toHaveText('The 2 accounts are linked.');
  expect((await dup.entryRow(q.Q1))?.status).toBe('duplicate');

  expect(urls.length).toBeGreaterThan(0);
  for (const url of urls) {
    expect(url.startsWith(`${E2E_ORIGIN}/`), url).toBe(true);
    // R1-52: the session warning of each session page reads the end of the session (GET
    // /admin/v1/session, no data of a pair). No other request goes to the admin group.
    const path = new URL(url).pathname;
    expect(path.startsWith('/admin/v1/') && path !== SESSION, url).toBe(false);
  }
  const texts = await Promise.all(bodies);
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) {
    for (const account of a) expect(text.includes(account.id), account.id).toBe(false);
  }
});
