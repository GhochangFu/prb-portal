// The helpdesk search page in the browser (R1-25 Task 10): the form (TC-R1-25-67), a search with
// its result row (-68), a Bengali name (-69), the input errors (-70), no result (-71), more than 20
// results (-72), no access (-76) and a double activation (-78). Each test starts with hd.reset()
// and ends with it too (helpdesk-world.ts).
import type { Browser, Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import {
  DOB_LABEL,
  KIND_LABEL,
  LEAD,
  NO_ACCESS,
  VALUE_LABEL,
  dobField,
  fillSearch,
  helpdeskLink,
  kindField,
  openFromNavigation,
  resultRows,
  resultTable,
  resultsHeading,
  search,
  searchButton,
  valueField,
} from './helpdesk-pages';
import { CANDIDATE_VALUES, SEARCH_ROUTE, helpdeskWorld, type HelpdeskE2e } from './helpdesk-world';
import { E2E_ORIGIN, UA } from './ports';
import { signInInBrowser } from './pages';
import type { SeedName, World } from './world';

test.afterEach(async ({ world }) => {
  await helpdeskWorld(world).reset();
});

const TITLE = 'Helpdesk search – WBPRB Admin Console';

// A page in a new browser context of the console origin, signed in as `name`.
async function signedIn(browser: Browser, world: World, name: SeedName): Promise<Page> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await context.newPage();
  await signInInBrowser(page, world, name);
  return page;
}

// HW, and SA1 on /helpdesk.
async function onSearchPage(
  browser: Browser,
  world: World,
): Promise<{ hd: HelpdeskE2e; page: Page }> {
  const hd = helpdeskWorld(world);
  await hd.reset();
  await hd.hw();
  const page = await signedIn(browser, world, 'SA1');
  await page.goto('/helpdesk');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helpdesk search');
  return { hd, page };
}

test('TC-R1-25-67 the search page has the form, the lead text and 1 button', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const hd = helpdeskWorld(world);
  await hd.reset();
  await hd.hw();
  const page = await signedIn(browser, world, 'PU1');
  try {
    await openFromNavigation(page);
    await expect(page).toHaveTitle(TITLE);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Helpdesk search');
    await expect(helpdeskLink(page)).toHaveAttribute('aria-current', 'page');
    const main = page.getByRole('main');
    await expect(main.getByText(LEAD, { exact: true })).toBeVisible();
    await expect(kindField(page)).toBeVisible();
    await expect(kindField(page).locator('option')).toHaveText([
      'Application number',
      'Registration number',
      'Mobile number',
      'E-mail address',
      'Name and date of birth',
    ]);
    await expect(valueField(page)).toBeVisible();
    await expect(dobField(page)).toHaveAttribute('type', 'date');
    await expect(main.getByRole('button')).toHaveCount(1);
    await expect(searchButton(page)).toBeVisible();
    await expect(main.locator('form')).toHaveCount(1);
    await expect(main.getByRole('search')).toHaveCount(1);
    for (const label of [KIND_LABEL, VALUE_LABEL, DOB_LABEL]) {
      await expect(main.getByText(label, { exact: false }).first()).toBeVisible();
    }
    await expectNoAxeViolations(page);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-68 a search by mobile number shows the row and keeps the URL', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const { page } = await onSearchPage(browser, world);
  try {
    const history = await page.evaluate(() => window.history.length);
    await search(page, 'Mobile number', '98765 43210');
    await expect(page).toHaveURL(`${E2E_ORIGIN}/helpdesk`);
    expect(await page.evaluate(() => window.history.length)).toBe(history);
    await expect(resultTable(page).locator('caption')).toHaveText('1 candidate found');
    expect(await resultRows(page)).toEqual([
      [
        'View WBPRB26R0000001',
        'ANANYA MONDAL',
        '14 Aug 2003',
        '+91 98XXX XX210',
        'an***@example.com',
        '2',
        '16 Dec 2026, 13:30 IST',
      ],
    ]);
    const link = page.getByRole('link', { name: 'View WBPRB26R0000001', exact: true });
    expect(await link.getAttribute('href')).toMatch(/^\/helpdesk\/candidates\/[0-9a-f-]{36}$/);
    // The search text is only in the field.
    const text = await page.getByRole('main').innerText();
    expect(text.includes('98765 43210')).toBe(false);
    expect(text.includes('9876543210')).toBe(false);
    await expect(valueField(page)).toHaveValue('98765 43210');
    await expect(resultsHeading(page)).toBeFocused();
    await expectNoAxeViolations(page);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-69 a search by a Bengali name and the date of birth', async ({ browser, world }) => {
  test.setTimeout(90_000);
  const { page } = await onSearchPage(browser, world);
  try {
    await search(page, 'Name and date of birth', 'রহিম শেখ', '1998-05-02');
    await expect(resultTable(page).locator('caption')).toHaveText('2 candidates found');
    const rows = await resultRows(page);
    expect(rows.map((row) => row[0])).toEqual(['View WBPRB26R0000003', 'View WBPRB26R0000004']);
    expect(rows.map((row) => row[1])).toEqual(['রহিম শেখ'.normalize('NFC'), 'RAHIM SHEIKH']);
    const bengali = resultTable(page).locator('tbody tr').first().locator('[lang="bn"]');
    await expect(bengali).toHaveCount(1);
    expect(await bengali.textContent()).toBe('রহিম শেখ'.normalize('NFC'));
    await expect(resultTable(page).locator('tbody tr').nth(1).locator('[lang]')).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-70 an input error shows the ErrorSummary and sends no search', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const { hd, page } = await onSearchPage(browser, world);
  try {
    const posts: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === SEARCH_ROUTE) posts.push(request.method());
    });
    const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
    const cases: [Parameters<typeof fillSearch>[1], string, string, string, string][] = [
      // (a) no date of birth for a name search.
      [
        'Name and date of birth',
        'ANANYA MONDAL',
        '',
        'Enter the date of birth for a name search.',
        'helpdesk-dob',
      ],
      // (b) a mobile number that is not complete.
      [
        'Mobile number',
        '98765',
        '',
        'Enter the full mobile number of 10 digits.',
        'helpdesk-value',
      ],
    ];
    for (const [kind, value, dob, message, fieldId] of cases) {
      await fillSearch(page, kind, value, dob);
      await searchButton(page).click();
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link', { name: message, exact: true })).toHaveAttribute(
        'href',
        `#${fieldId}`,
      );
      await expect(page).toHaveTitle(`Error: ${TITLE}`);
      const field = page.locator(`#${fieldId}`);
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator(`#${fieldId}-error`)).toHaveText(message);
      await expect(resultTable(page)).toHaveCount(0);
      await expectNoAxeViolations(page);
    }
    expect(posts).toEqual([]);
    expect(await hd.searchEvents()).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-71 a search with no result shows the EmptyState', async ({ browser, world }) => {
  test.setTimeout(90_000);
  const { hd, page } = await onSearchPage(browser, world);
  try {
    await search(page, 'E-mail address', 'nobody@example.com');
    const empty = page.getByRole('main').locator('.rb-empty');
    await expect(empty.getByRole('heading', { name: 'No candidate found' })).toBeVisible();
    await expect(empty).toContainText(
      'No candidate matches this search. Check the value and try again.',
    );
    await expect(resultTable(page)).toHaveCount(0);
    const events = await hd.searchEvents();
    expect(events).toHaveLength(1);
    expect((events[0]?.new_value as { resultCount: number }).resultCount).toBe(0);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-72 more than 20 results show the first 20 and the notice', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const hd = helpdeskWorld(world);
  await hd.reset();
  await hd.priya(21);
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.goto('/helpdesk');
    await search(page, 'Name and date of birth', 'PRIYA DAS', '2000-01-01');
    await expect(resultTable(page).locator('caption')).toHaveText('20 candidates found');
    await expect(
      page
        .getByRole('main')
        .getByText(
          'More than 20 candidates match. Only the first 20 show. Add more details to the search.',
          { exact: true },
        ),
    ).toBeVisible();
    const rows = await resultRows(page);
    expect(rows).toHaveLength(20);
    expect(rows.map((row) => row[0])).toEqual(
      Array.from({ length: 20 }, (_, i) => `View WBPRB26R${String(i + 1).padStart(7, '0')}`),
    );
    await expect(page.getByText('Next page')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(1);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-76 a staff member without helpdesk.search has no menu entry and gets 403', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const hd = helpdeskWorld(world);
  await hd.reset();
  const ids = await hd.hw();
  // Test-case edit: PU4 of the console world has helpdesk.search in wbpc26, so PU7 of the
  // console world (its only grant duplicate.check) is the PRB user with no grant; then PA1 (L1).
  for (const name of ['PU7', 'PA1'] as const) {
    const page = await signedIn(browser, world, name);
    try {
      await expect(page.getByRole('navigation', { name: 'Console' })).toBeVisible();
      await expect(helpdeskLink(page)).toHaveCount(0);
      for (const path of ['/helpdesk', `/helpdesk/candidates/${ids.H1}`]) {
        const res = await page.goto(path);
        expect(res?.status(), `${name} ${path}`).toBe(403);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
        const html = await page.content();
        for (const value of CANDIDATE_VALUES) {
          expect(html.includes(value), `${name} ${path} has ${value}`).toBe(false);
        }
        await expect(kindField(page)).toHaveCount(0);
      }
      await test.step(`axe on the 403 page of ${name}`, () => expectNoAxeViolations(page));
    } finally {
      await page.context().close();
    }
  }
});

test('TC-R1-25-78 a double activation sends 1 search', async ({ browser, world }) => {
  test.setTimeout(90_000);
  const { hd, page } = await onSearchPage(browser, world);
  try {
    const posts: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === SEARCH_ROUTE) posts.push(request.method());
    });
    // Each search waits at the route until the test releases it. started resolves when the
    // handler of the route runs for the search (so release() never comes before the gate).
    let markStarted: () => void = () => undefined;
    let release: () => void = () => undefined;
    let started = Promise.resolve();
    let gate = Promise.resolve();
    const arm = (): void => {
      started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    await page.route(`**${SEARCH_ROUTE}`, async (route) => {
      markStarted();
      await gate;
      await route.continue();
    });
    const runs: ['dblclick' | 'enter', number][] = [
      ['dblclick', 1],
      ['enter', 2],
    ];
    for (const [how, expected] of runs) {
      await fillSearch(page, 'Mobile number', '9876543210');
      arm();
      if (how === 'dblclick') {
        await searchButton(page).dblclick();
      } else {
        await valueField(page).focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
      }
      await started;
      await expect(searchButton(page)).toHaveAttribute('aria-disabled', 'true');
      expect(posts).toHaveLength(expected);
      release();
      await expect(resultsHeading(page)).toBeFocused();
      await expect(searchButton(page)).not.toHaveAttribute('aria-disabled', 'true');
      await expect(resultTable(page)).toHaveCount(1);
      expect(await resultRows(page)).toHaveLength(1);
      expect(posts).toHaveLength(expected);
      await expect
        .poll(async () => (await hd.searchEvents()).length, { message: how })
        .toBe(expected);
    }
  } finally {
    await page.context().close();
  }
});
