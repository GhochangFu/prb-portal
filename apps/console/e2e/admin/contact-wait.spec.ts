// The change of both contact values, a repeated request and the shared computer in the console
// (R1-105 Task 16): the console parts of TC-R1-105-82, -86 and -88.
import type { Page } from '@playwright/test';
import {
  ACCOUNTS,
  contactWorld,
  E1,
  fillRequest,
  N1,
  press,
  PROOF,
  REASON,
  valueOf,
} from './contact-world';
import { expect, test } from './fixtures';
import { signedIn } from './helpdesk-pages';
import { tableOf } from './pages';
import { E2E_ORIGIN } from './ports';

const SEND = 'Open the request';
const WAIT_END = '29 Dec 2026, 12:00 IST';

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

async function expectResult(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', { level: 2, name: 'The request is open', exact: true }),
  ).toBeFocused();
}

test('TC-R1-105-82 both values lost: the form shows the wait and the drive that closes before its end', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  // T0 + 36000 s: before the end of the wait of 24 hours.
  await contact.draftInClosingDrive(ids.A1, '2026-12-28T22:00:00+05:30');
  const page = await signedIn(browser, world, 'PA1');
  try {
    await page.goto(`/contact-changes/candidates/${ids.A1}`);
    const main = page.getByRole('main');
    await expect(main).not.toContainText('no exception');
    await fillRequest(page, N1, E1);
    const wait = main.locator('.rb-notice').filter({ hasText: 'must wait 24 hours' });
    await expect(wait).toBeVisible();
    await expect(wait.getByRole('listitem')).toHaveCount(1);
    await expect(wait.getByRole('listitem')).toHaveText(/: closes 28 Dec 2026, 22:00 IST$/);
    await expect(wait).toContainText('no exception');
    expect(await contact.rows()).toHaveLength(0);

    await press(page, SEND);
    await expectResult(page);
    await expect(valueOf(page, 'Can be confirmed from')).toHaveText(WAIT_END);
  } finally {
    await page.context().close();
  }

  const admin = await signedIn(browser, world, 'SA1');
  try {
    await admin.goto('/contact-changes/requests');
    const row = tableOf(admin, 'Open requests').locator('tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Both lost');
    await expect(row).toContainText(WAIT_END);
  } finally {
    await admin.context().close();
  }
});

test('TC-R1-105-86 2 activations make 1 request; "Back" and a second send ask to replace it', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'PA1');
  try {
    const path = `/contact-changes/candidates/${ids.A1}`;
    await page.goto('/contact-changes');
    await page.goto(path);
    await fillRequest(page, N1);
    let posts = 0;
    // Each request waits 1 s before it goes on: the page waits for its answer for that time.
    await page.route(`**${path}/act`, async (route) => {
      posts += 1;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.continue();
    });
    await page.getByRole('button', { name: SEND, exact: true }).dblclick();
    await expectResult(page);
    expect(posts).toBe(1);
    const first = await contact.rows();
    expect(first).toHaveLength(1);
    expect(first[0]?.warned_at).not.toBeNull();

    // "Back", then the form again.
    await page.goBack();
    await expect(page).toHaveURL(`${E2E_ORIGIN}/contact-changes`);
    await page.goForward();
    await expect(page).toHaveURL(`${E2E_ORIGIN}${path}`);
    await expect(page.getByRole('heading', { name: 'The request is open' })).toHaveCount(0);
    await fillRequest(page, N1);
    await press(page, SEND);
    const panel = page.getByRole('region', { name: 'Replace the open request?' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button')).toHaveText([
      'Replace the open request',
      'Keep the open request',
    ]);
    const rows = await contact.rows();
    expect(rows.map((row) => [row.id, row.state])).toEqual([[first[0]?.id, 'waiting']]);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-105-88 after the sign-out, "Back" shows no contact value and no proof', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'PA1');
  const secrets = [N1, E1, PROOF, REASON, ACCOUNTS.A1.name, ACCOUNTS.A1.mobile, ACCOUNTS.A1.email];
  const kept: string[] = [];
  let seen = 0;
  page.on('response', (res) => {
    const { origin, pathname } = new URL(res.url());
    if (origin !== E2E_ORIGIN || !pathname.startsWith('/contact-changes')) return;
    seen += 1;
    const cache = res.headers()['cache-control'] ?? '';
    if (!cache.includes('no-store')) kept.push(`${pathname}: ${cache}`);
  });
  try {
    await page.goto(`/contact-changes/candidates/${ids.A1}`);
    await fillRequest(page, N1, E1);
    await press(page, SEND);
    await expectResult(page);
    expect(seen).toBeGreaterThan(1);
    expect(kept).toEqual([]);

    await page.getByRole('banner').getByRole('link', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-out`);
    await press(page, 'Sign out');
    await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=signed-out`);
    for (let index = 0; index < 2; index += 1) {
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
      const html = await page.content();
      for (const secret of secrets) expect(html, 'after Back').not.toContain(secret);
    }
    const stored = await page.evaluate(() =>
      JSON.stringify([Object.entries(window.localStorage), Object.entries(window.sessionStorage)]),
    );
    for (const secret of secrets) expect(stored).not.toContain(secret);
  } finally {
    await page.context().close();
  }
});
