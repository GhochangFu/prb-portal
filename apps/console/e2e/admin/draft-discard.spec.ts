// The discard of a configuration draft (R1-108 Task 9), in Chromium: with no script (TC-R1-108-59),
// and the check of the reason with a script.
import type { Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { DRAFTS, draftStaffPage, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, hydrated, valueOf } from './master-world';
import { UA } from './ports';
import { ORIGIN } from './world';

const LINK = 'Discard this draft';
const BUTTON = 'Discard the draft';
const REASON = 'Wrong source version';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const press = (page: Page) => page.getByRole('button', { name: BUTTON, exact: true }).click();

test('TC-R1-108-59 a super admin discards a draft with no script', async ({ browser, world }) => {
  test.setTimeout(150_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1', { javaScriptEnabled: false });
  const pa1 = await draftStaffPage(browser, world, 'PA1', { javaScriptEnabled: false });
  try {
    const draft = `${DRAFTS}/${await drafts.startDraft(sa1, R, 'kp_cons_2027')}`;
    await pa1.goto(draft);
    await expect(pa1.getByRole('heading', { level: 1 })).toHaveText('Draft of kp_cons_2027');
    await expect(pa1.getByRole('link', { name: LINK })).toHaveCount(0);
    expect((await pa1.goto(`${draft}/discard`))?.status()).toBe(403);
    await expect(pa1.locator('form, textarea, button')).toHaveCount(0);
    // Next.js writes the text of each 403 page of the console with a script only: the same session
    // in a browser with a script.
    const scripted = await browser.newContext({
      baseURL: ORIGIN,
      userAgent: UA,
      storageState: await pa1.context().storageState(),
    });
    const page = await scripted.newPage();
    expect((await page.goto(`${draft}/discard`))?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'You do not have access to this page',
    );
    await scripted.close();

    const urls: string[] = [];
    sa1.on('request', (request) => urls.push(request.url()));
    await sa1.goto(draft);
    await sa1.getByRole('link', { name: LINK, exact: true }).click();
    await expect(sa1).toHaveURL(`${draft}/discard`);
    await expect(sa1.getByRole('heading', { level: 1 })).toHaveText(LINK);

    await press(sa1);
    await expect(sa1).toHaveURL(`${draft}/discard?error=reason_required`);
    await expect(sa1).toHaveTitle(/^Error: Discard this draft/);
    const reason = sa1.getByLabel('Reason');
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await expect(sa1.locator('#discard-reason-error')).toHaveText('Enter the reason');
    await sa1.getByRole('link', { name: 'Enter the reason', exact: true }).click();
    await expect(reason).toBeFocused();
    await pa1.goto(draft);
    await expect(valueOf(pa1, 'State')).toHaveText('Open');

    await reason.fill(REASON);
    await press(sa1);
    await expect(sa1).toHaveURL(`${DRAFTS}?notice=discarded`);
    const main = sa1.getByRole('main');
    await expect(main.getByRole('status')).toHaveText('The draft is discarded.');
    await expect(main).not.toContainText('kp_cons_2027');

    await sa1.goto(draft);
    await expect(valueOf(sa1, 'State')).toHaveText('Discarded');
    await expect(valueOf(sa1, 'Discarded by')).toHaveText(world.seeded('SA1').name);
    await expect(valueOf(sa1, 'Discarded on')).toHaveText(/ IST$/);
    await expect(main.locator('input, select, textarea, button, form')).toHaveCount(0);
    await expect(sa1.getByRole('link', { name: LINK })).toHaveCount(0);
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.filter((url) => /wrong|source/i.test(new URL(url).search))).toEqual([]);
  } finally {
    await sa1.context().close();
    await pa1.context().close();
  }
});

test('TC-R1-108-59 (script) the form checks the reason before it sends', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const path = `${DRAFTS}/${await drafts.startDraft(page, R, 'kp_cons_2027')}/discard`;
    await page.goto(path);
    await hydrated(page, BUTTON);
    // axe needs a script. The page with the error of the act route is the same as with no script.
    await expectNoAxeViolations(page);
    await page.goto(`${path}?error=reason_required`);
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.goto(path);
    await hydrated(page, BUTTON);
    const reason = page.getByLabel('Reason');
    await reason.fill('x'.repeat(1001));
    await press(page);
    await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
    await expect(page.locator('#discard-reason-error')).toHaveText(
      'The reason must be 1000 characters or fewer',
    );
    await expect(reason).toHaveValue('x'.repeat(1001));
    await expect(page).toHaveURL(path);

    await reason.fill(REASON);
    await press(page);
    await expect(page).toHaveURL(`${DRAFTS}?notice=discarded`);
    await expectNotice(page, 'The draft is discarded.');
  } finally {
    await page.context().close();
  }
});
