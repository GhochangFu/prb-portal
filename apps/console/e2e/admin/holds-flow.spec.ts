// The held applications in the browser (R1-68 Task 14, TC-R1-68-77, -78, -80): a PRB admin opens the
// queue of a drive and releases a hold; a super admin cancels a hold after a form error; a second
// admin with an old page sees that the hold was decided. The console e2e services have no candidate
// group and no worker (plan edit E7): the hold rows are seeded in kpsi26 (hold-world.ts).
import type { Browser, Page } from '@playwright/test';
import { expectNoAxeViolations, V1280 } from '../helpers';
import { duplicateWorld } from './duplicate-world';
import { expect, test } from './fixtures';
import { HOLD_DRIVE, RD, holdWorld } from './hold-world';
import { navLinks, signInInBrowser, tableOf, tableTexts } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import type { SeedName, World } from './world';

test.afterEach(async ({ world, playwright }) => {
  await holdWorld(world, duplicateWorld(world, playwright)).reset();
});

// A signed-in page of the staff member in a new browser context, with the browser errors.
async function staffPage(
  browser: Browser,
  world: World,
  name: SeedName,
): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    viewport: V1280,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  await signInInBrowser(page, world, name);
  return { page, errors };
}

const holdPath = (id: string): string => `/holds/${HOLD_DRIVE}/${id}`;

// The URL of the hold page with the notice (no other query key).
function holdUrl(id: string, notice?: string): (url: URL) => boolean {
  return (url) =>
    url.pathname === holdPath(id) &&
    (notice === undefined
      ? url.search === ''
      : url.searchParams.get('notice') === notice && url.searchParams.size === 1);
}

// Opens the hold page (click again until the page opens: TC-R1-58-43).
async function openHold(page: Page, applicationNo: string, id: string): Promise<void> {
  const link = page.getByRole('link', { name: `View the hold of ${applicationNo}`, exact: true });
  await expect(async () => {
    if (new URL(page.url()).pathname !== holdPath(id)) await link.click();
    await expect(page).toHaveURL(holdUrl(id), { timeout: 1000 });
  }).toPass();
}

// Saves the decision of the form and waits for the URL of the hold page with the notice.
async function decide(
  page: Page,
  id: string,
  decision: 'Release: the application becomes valid' | 'Cancel the application',
  reason: string,
  notice: string,
): Promise<void> {
  await page.getByRole('radio', { name: decision, exact: true }).check();
  await page.getByRole('textbox', { name: 'Reason for the decision', exact: true }).fill(reason);
  await page.getByRole('button', { name: 'Save the decision', exact: true }).click();
  await expect(page).toHaveURL(holdUrl(id, notice));
}

// The value of the row with the label in the section with the heading.
function rowOf(page: Page, section: string, label: string) {
  return page
    .getByRole('region', { name: section, exact: true })
    .locator('dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');
}

test('TC-R1-68-77 a PRB admin opens the queue of a drive and releases a hold', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const holds = holdWorld(world, duplicateWorld(world, playwright));
  await holds.reset();
  const id = await holds.seedHold({ heldName: 'অনন্যা মণ্ডল', validName: 'ANANYA MONDAL' });
  const { page, errors } = await staffPage(browser, world, 'PA1');
  try {
    // The menu link, then the drive form.
    const menu = navLinks(page).filter({ hasText: 'Held applications' });
    await expect(async () => {
      if (new URL(page.url()).pathname !== '/holds') await menu.click();
      await expect(page).toHaveURL(/\/holds$/, { timeout: 1000 });
    }).toPass();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Held applications');
    await page.getByRole('combobox', { name: 'Drive', exact: true }).selectOption(HOLD_DRIVE);
    await expect(async () => {
      if (!page.url().includes('drive=')) {
        await page.getByRole('button', { name: 'Show', exact: true }).click();
      }
      await expect(page).toHaveURL(`/holds?drive=${HOLD_DRIVE}`, { timeout: 1000 });
    }).toPass();
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      '1 held application in this drive.',
    );
    await expectNoAxeViolations(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Held applications');
    const { head, rows } = await tableTexts(tableOf(page, 'Held applications'));
    expect(head).toEqual(['Held at', 'Held application', 'Valid application', 'Hold']);
    expect(rows).toHaveLength(1);
    const [heldAt, held, valid] = rows[0] ?? [];
    expect(heldAt).toBe('15 Dec 2026, 14:30:00 IST');
    expect(held).toContain('TN24000002');
    expect(held).toContain('অনন্যা মণ্ডল');
    expect(valid).toContain('TN24000001');
    expect(valid).toContain('ANANYA MONDAL');
    await expect(tableOf(page, 'Held applications').locator('[lang="bn"]')).toHaveText(
      'অনন্যা মণ্ডল',
    );

    // The hold page.
    await openHold(page, 'TN24000002', id);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Held application');
    await expect(page.getByRole('heading', { name: 'Decide this hold' })).toBeVisible();
    await expectNoAxeViolations(page);
    await expect(rowOf(page, 'Held application', 'Application number')).toHaveText('TN24000002');
    await expect(rowOf(page, 'Valid application', 'Application number')).toHaveText('TN24000001');
    await expect(rowOf(page, 'Valid application', 'Name')).toHaveText('ANANYA MONDAL');

    // The release.
    await decide(page, id, 'Release: the application becomes valid', RD, 'released');
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'The application is released. It is valid now.',
    );
    await expect(rowOf(page, 'Decision', 'Decision')).toHaveText('Released');
    await expect(rowOf(page, 'Decision', 'Decided by')).toHaveText('ANITA ROY');
    await expect(rowOf(page, 'Decision', 'Reason')).toHaveText(RD);
    await expect(page.locator('main form')).toHaveCount(0);
    expect(await holds.applicationState('TN24000002')).toBe('submitted');

    // The list has no open hold now.
    await page.getByRole('link', { name: 'Back to the list', exact: true }).click();
    await expect(page).toHaveURL(`/holds?drive=${HOLD_DRIVE}`);
    await expect(page.getByText('No held applications in this drive.')).toBeVisible();
    expect(errors).toEqual([]);
    // The log of the console server has no name, no number and no reason.
    const log = (await world.consoleLog()).join('\n');
    for (const text of ['অনন্যা', 'ANANYA', 'TN2400', RD]) expect(log).not.toContain(text);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-68-78 a cancel needs a reason', async ({ browser, world, playwright }) => {
  test.setTimeout(90_000);
  const holds = holdWorld(world, duplicateWorld(world, playwright));
  await holds.reset();
  const id = await holds.seedHold();
  const { page } = await staffPage(browser, world, 'SA1');
  try {
    await page.goto(holdPath(id));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Held application');
    const cancel = page.getByRole('radio', { name: 'Cancel the application', exact: true });
    const summary = page.locator('.rb-errsum');
    // After the load a click can come before the hydration: with no script the act route sends
    // the same form error back (TC-R1-58-43), so the press is the same.
    await expect(async () => {
      await cancel.check();
      await page.getByRole('button', { name: 'Save the decision', exact: true }).click();
      await expect(summary).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(page).toHaveTitle(/^Error: /);
    await expect(summary.getByRole('heading')).toHaveText('There is a problem');
    await expect(
      summary.getByRole('link', { name: 'Enter the reason', exact: true }),
    ).toBeVisible();
    await expect(summary).toBeFocused();
    expect((await holds.holdRow(id))?.status).toBe('open');

    await page.getByRole('textbox', { name: 'Reason for the decision', exact: true }).fill(RD);
    if (!(await cancel.isChecked())) await cancel.check();
    await page.getByRole('button', { name: 'Save the decision', exact: true }).click();
    await expect(page).toHaveURL(holdUrl(id, 'cancelled'));
    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'The application is cancelled.',
    );
    expect(await holds.applicationState('TN24000002')).toBe('cancelled');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-68-80 a second admin with an old page sees that the hold was decided', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const holds = holdWorld(world, duplicateWorld(world, playwright));
  await holds.reset();
  const id = await holds.seedHold();
  const pa1 = await staffPage(browser, world, 'PA1');
  const pa3 = await staffPage(browser, world, 'PA3');
  try {
    for (const { page } of [pa1, pa3]) {
      await page.goto(holdPath(id));
      await expect(page.getByRole('heading', { name: 'Decide this hold' })).toBeVisible();
    }
    await decide(pa1.page, id, 'Release: the application becomes valid', RD, 'released');

    // PA3 sends the form of the old page.
    await decide(pa3.page, id, 'Cancel the application', 'Wrong application', 'already-decided');
    await expect(pa3.page.getByRole('main').getByRole('status')).toHaveText(
      'This hold was already decided. The page shows the current decision.',
    );
    await expect(rowOf(pa3.page, 'Decision', 'Decision')).toHaveText('Released');
    await expect(rowOf(pa3.page, 'Decision', 'Decided by')).toHaveText('ANITA ROY');
    expect(await holds.applicationState('TN24000002')).toBe('submitted');
    expect(await holds.decidedEvents(id)).toBe(1);
  } finally {
    await pa1.page.context().close();
    await pa3.page.context().close();
  }
});
