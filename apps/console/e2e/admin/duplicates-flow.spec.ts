// The full flow of the duplicate pages in the browser (R1-26 Task 16, TC-R1-26-79 (console)): a
// PRB user confirms a pair, a PRB admin unlinks it, and a super admin finds the events of the pair
// in the audit log. The console e2e services have no candidate group and no worker (planner
// decision D20): the pair is seeded; TC-R1-26-79 (api) does the registration and the worker step.
import type { Browser, Page } from '@playwright/test';
import { R1, U1, duplicateWorld, type SeedCandidate } from './duplicate-world';
import { field, openPair, pairLink } from './duplicate-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { navLinks, signInInBrowser, tableOf, tableTexts } from './pages';
import type { SeedName, World } from './world';

test.afterEach(async ({ world, playwright }) => {
  await duplicateWorld(world, playwright).reset();
});

// A signed-in page of the staff member in a new browser context.
async function staffPage(browser: Browser, world: World, name: SeedName): Promise<Page> {
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await context.newPage();
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  await signInInBrowser(page, world, name);
  return page;
}

// Opens "Duplicate check" of the side navigation (click again until the page opens).
async function openQueue(page: Page): Promise<void> {
  const menu = navLinks(page).filter({ hasText: 'Duplicate check' });
  await expect(async () => {
    if (new URL(page.url()).pathname !== '/duplicates') await menu.click();
    await expect(page).toHaveURL(/\/duplicates$/, { timeout: 1000 });
  }).toPass();
}

function inOrder(x: SeedCandidate, y: SeedCandidate): [SeedCandidate, SeedCandidate] {
  return x.registrationNo < y.registrationNo ? [x, y] : [y, x];
}

// A time of the datetime-local fields (IST) of the audit filter.
function istField(ms: number): string {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 16);
}

test('TC-R1-26-79 (console) a PRB user confirms, a PRB admin unlinks, and a super admin reads the audit log', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c1, c2] = [await dup.named('C1'), await dup.named('C2')];
  const id = await dup.entry(c1, c2);
  const [p1, p2] = inOrder(c1, c2);
  const pages: Page[] = [];
  try {
    // PU4 confirms.
    const pu4 = await staffPage(browser, world, 'PU4');
    pages.push(pu4);
    await openQueue(pu4);
    await expect(pu4.getByRole('main').getByRole('status')).toHaveText(
      '1 pair matches these filters.',
    );
    await openPair(pu4, pairLink(pu4, p1.registrationNo, p2.registrationNo), id);
    await field(pu4, 'Reason for the confirm').fill(R1);
    await pu4.getByRole('button', { name: 'Confirm: same person' }).click();
    await expect(pu4).toHaveURL(new RegExp(`/duplicates/${id}\\?notice=confirmed$`));
    await expect(pu4.getByRole('main').getByRole('status')).toHaveText(
      'The 2 accounts are linked.',
    );

    // PA1 unlinks.
    const pa1 = await staffPage(browser, world, 'PA1');
    pages.push(pa1);
    await openQueue(pa1);
    await field(pa1, 'State').selectOption({ label: 'Same person (linked)' });
    await pa1.getByRole('button', { name: 'Apply filters' }).click();
    await expect(pa1).toHaveURL(/status=duplicate/);
    await expect(pa1.getByRole('main').getByRole('status')).toHaveText(
      '1 pair matches these filters.',
    );
    await openPair(pa1, pairLink(pa1, p1.registrationNo, p2.registrationNo), id);
    await field(pa1, 'Reason code').selectOption({ label: 'Different persons' });
    await field(pa1, 'Reason for the unlink').fill(U1);
    await pa1.getByRole('button', { name: 'Unlink the 2 accounts' }).click();
    await expect(pa1).toHaveURL(new RegExp(`/duplicates/${id}\\?notice=unlinked$`));
    await expect(pa1.getByRole('main').getByRole('status')).toHaveText(
      'The 2 accounts are unlinked.',
    );

    // SA1 reads the events of the pair in the audit log. The events have the time of the
    // database, so the range is the real time around now.
    const sa1 = await staffPage(browser, world, 'SA1');
    pages.push(sa1);
    await sa1.goto('/audit-log');
    const now = Date.now();
    await field(sa1, 'From (IST)').fill(istField(now - 3_600_000));
    await field(sa1, 'To (IST)').fill(istField(now + 3_600_000));
    await field(sa1, 'Object type').fill('duplicate_entry');
    await field(sa1, 'Object ID').fill(id);
    await expect(async () => {
      if (!sa1.url().includes('objectId=')) {
        await sa1.getByRole('button', { name: 'Apply filters' }).click();
      }
      await expect(sa1).toHaveURL(/objectId=/, { timeout: 1000 });
    }).toPass();
    await expect(sa1.getByRole('status').filter({ hasText: 'shown' })).toBeVisible();

    const { head, rows } = await tableTexts(tableOf(sa1, 'Audit events'));
    const actor = head.indexOf('Actor');
    const action = head.indexOf('Action');
    expect(actor).toBeGreaterThanOrEqual(0);
    expect(action).toBeGreaterThanOrEqual(0);
    // The list is newest first: from old to new is the reverse order.
    const oldToNew = rows.reverse().map((row) => [row[action] ?? '', row[actor] ?? '']);
    const pu4Id = world.seeded('PU4').id;
    const pa1Id = world.seeded('PA1').id;
    const wanted: [string, string][] = [
      ['duplicate.read', pu4Id],
      ['duplicate.decide', pu4Id],
      ['duplicate.read', pa1Id],
      ['duplicate.unlink', pa1Id],
    ];
    let next = 0;
    for (const [rowAction, rowActor] of oldToNew) {
      const want = wanted[next];
      if (want === undefined) break;
      if (rowAction === want[0] && rowActor === want[1]) next += 1;
    }
    expect(next, JSON.stringify(oldToNew)).toBe(wanted.length);
  } finally {
    for (const page of pages) await page.context().close();
  }
});
