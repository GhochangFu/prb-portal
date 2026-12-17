// The queue page of the duplicate check (R1-26 Task 11): the landing page and the navigation of a
// PRB user with the grant, the filters in the URL, the paging, the empty state, a bad filter and a
// list error. Each test starts with dup.reset() (duplicate-world.ts) and ends with it too, so the
// next spec has prb_app INSERT on audit_event again.
import { type Page } from '@playwright/test';
import { duplicateWorld } from './duplicate-world';
import { TECHNICAL, field, pairLink, queueRows } from './duplicate-pages';
import { expect, test } from './fixtures';
import { navLinks, signInInBrowser } from './pages';

test.afterEach(async ({ world, playwright }) => {
  await duplicateWorld(world, playwright).reset();
});

const BAD_FILTER = 'The filter is not valid. Check the values and try again.';

// The live region of the count.
function count(page: Page) {
  return page.getByRole('main').getByRole('status');
}

// The IDs of the pairs of the list, from the links of the table.
async function listedIds(page: Page): Promise<string[]> {
  const links = page.getByRole('table', { name: 'Duplicate pairs', exact: true }).getByRole('link');
  const hrefs = await links.evaluateAll((all) => all.map((a) => a.getAttribute('href') ?? ''));
  return hrefs.map((href) => href.replace('/duplicates/', ''));
}

// The selected option text of a select field.
function chosen(page: Page, label: string) {
  return field(page, label).locator('option:checked');
}

// No technical detail in the main part of the page (design §16).
async function expectNoTechnical(page: Page): Promise<void> {
  const text = await page.getByRole('main').innerText();
  for (const detail of TECHNICAL) expect(text.includes(detail), detail).toBe(false);
}

test('TC-R1-26-56 a PRB user with the grant lands on the queue and sees the open pairs', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  // R1-25: PU4 has helpdesk.search too (its first page is the helpdesk search); PU7 has only
  // duplicate.check.
  await world.seed('PU7');
  await signInInBrowser(page, world, 'PU7');

  await expect(page).toHaveURL(/\/duplicates$/);
  expect(new URL(page.url()).pathname).toBe('/duplicates');
  await expect(navLinks(page)).toHaveText(['Duplicate check']);
  await expect(navLinks(page)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Duplicate check');
  await expect(chosen(page, 'State')).toHaveText('Open');
  await expect(chosen(page, 'Drive')).toHaveText('All drives');
  await expect(chosen(page, 'Age of the pair')).toHaveText('Any age');
  await expect(count(page)).toHaveText('6 pairs match these filters.');

  expect(await listedIds(page)).toEqual([q.Q1, q.Q2, q.Q3, q.Q4, q.Q5, q.Q6]);
  const rows = await queueRows(page);
  expect(rows).toHaveLength(6);
  const [a1, a2] = [a[0], a[1]];
  if (a1 === undefined || a2 === undefined) throw new Error('no accounts');
  const first = rows[0] ?? [];
  expect(first[0]).toBe('1 Nov 2026, 15:30:00 IST');
  expect(first[1]).toContain(a1.name);
  expect(first[1]).toContain(a1.registrationNo);
  expect(first[2]).toContain(a2.name);
  expect(first[2]).toContain(a2.registrationNo);
  expect(first[3]).toBe('95 of 100');
  expect(first[4]).toBe('Open');
  expect(first[5]).toBe(`View the pair of ${a1.registrationNo} and ${a2.registrationNo}`);
  await expect(pairLink(page, a1.registrationNo, a2.registrationNo)).toHaveAttribute(
    'href',
    `/duplicates/${q.Q1}`,
  );
});

test('TC-R1-26-57 the filters change the list, the count and the URL', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  await signInInBrowser(page, world, 'PU4');
  // R1-25: the first page of PU4 is the helpdesk search (its grant helpdesk.search in wbpc26).
  await expect(page).toHaveURL(/\/helpdesk$/);
  await page.goto('/duplicates');

  await expect(field(page, 'Drive').locator('option')).toHaveText([
    'All drives',
    'kpsi26',
    'wbpc26',
  ]);

  await field(page, 'Drive').selectOption('kpsi26');
  await field(page, 'Age of the pair').selectOption({ label: 'Older than 7 days' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/age=7/);
  expect(new URL(page.url()).search).toBe('?status=open&drive=kpsi26&age=7');
  await expect(count(page)).toHaveText('3 pairs match these filters.');
  expect(await listedIds(page)).toEqual([q.Q1, q.Q3, q.Q4]);
  await expect(chosen(page, 'State')).toHaveText('Open');
  await expect(chosen(page, 'Drive')).toHaveText('kpsi26');
  await expect(chosen(page, 'Age of the pair')).toHaveText('Older than 7 days');

  await field(page, 'State').selectOption({ label: 'Not the same person' });
  await field(page, 'Drive').selectOption({ label: 'All drives' });
  await field(page, 'Age of the pair').selectOption({ label: 'Any age' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/status=not_duplicate/);
  await expect(count(page)).toHaveText('2 pairs match these filters.');
  expect(await listedIds(page)).toEqual([q.Q8, q.Q9]);
  for (const row of await queueRows(page)) expect(row[4]).toBe('Not the same person');

  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/duplicates$/);
  expect(new URL(page.url()).pathname).toBe('/duplicates');
  expect(new URL(page.url()).search).toBe('');
  await expect(count(page)).toHaveText('6 pairs match these filters.');
  expect(await listedIds(page)).toEqual([q.Q1, q.Q2, q.Q3, q.Q4, q.Q5, q.Q6]);
});

test('TC-R1-26-58 Next page and First page walk the 120 pairs', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const ids = await dup.pg();
  await world.seed('PU4');
  await signInInBrowser(page, world, 'PU4');
  // R1-25: the first page of PU4 is the helpdesk search (its grant helpdesk.search in wbpc26).
  await expect(page).toHaveURL(/\/helpdesk$/);
  await page.goto('/duplicates');

  const total = '120 pairs match these filters.';
  await expect(count(page)).toHaveText(total);
  expect(await listedIds(page)).toEqual(ids.slice(0, 50));
  await expect(page.getByRole('link', { name: 'First page' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Next page' }).click();
  await expect.poll(() => listedIds(page)).toEqual(ids.slice(50, 100));
  expect(new URL(page.url()).searchParams.get('status')).toBe('open');
  await expect(count(page)).toHaveText(total);

  await page.getByRole('link', { name: 'Next page' }).click();
  await expect.poll(() => listedIds(page)).toEqual(ids.slice(100, 120));
  expect(new URL(page.url()).searchParams.get('status')).toBe('open');
  await expect(count(page)).toHaveText(total);
  await expect(page.getByRole('link', { name: 'Next page' })).toHaveCount(0);

  await page.getByRole('link', { name: 'First page' }).click();
  await expect.poll(() => listedIds(page)).toEqual(ids.slice(0, 50));
  await expect(count(page)).toHaveText(total);
});

test('TC-R1-26-59 the empty state, a bad filter and a list error', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  await dup.fq();
  await signInInBrowser(page, world, 'PU4');
  // R1-25: the first page of PU4 is the helpdesk search (its grant helpdesk.search in wbpc26).
  await expect(page).toHaveURL(/\/helpdesk$/);
  await page.goto('/duplicates');
  const first = (await (await page.request.get('/admin/v1/duplicates?limit=1')).json()) as {
    nextCursor: string;
  };

  // (a) The empty state.
  await page.goto('/duplicates?status=duplicate&drive=wbpc26');
  await expect(page.getByRole('heading', { name: 'No duplicate pairs' })).toBeVisible();
  await expect(page.getByText('No duplicate pairs match these filters.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expectNoTechnical(page);

  // (b), (c), (d) A bad filter of the console and of the admin group: the ErrorSummary.
  for (const path of [
    '/duplicates?age=14',
    '/duplicates?drive=zz99',
    `/duplicates?drive=kpsi26&cursor=${first.nextCursor}`,
  ]) {
    const answer = await page.goto(path);
    expect(answer?.status(), path).toBe(200);
    const summary = page.getByRole('main').getByRole('alert');
    await expect(summary.getByRole('heading')).toHaveText('There is a problem');
    await expect(summary).toContainText(BAD_FILTER);
    await expect(summary).toBeFocused();
    await expect(page).toHaveTitle(/^Error: /);
    await expect(field(page, 'State')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expectNoTechnical(page);
  }

  // (e) The admin group cannot write the audit event of the read: the list error.
  await dup.take('audit-insert');
  try {
    await page.goto('/duplicates');
    await expect(
      page.getByText('The duplicate queue cannot be shown now. Try again later.'),
    ).toBeVisible();
    await expect(page.getByText(/^Request ID: /)).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expectNoTechnical(page);
  } finally {
    await dup.give('audit-insert');
  }
});
