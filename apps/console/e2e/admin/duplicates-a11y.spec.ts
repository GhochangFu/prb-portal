// Accessibility and language of the duplicate pages (R1-26 Task 15): axe in each theme and width,
// the queue, a confirm and an unlink with the keyboard alone, the structure of the 3 pages, the
// reflow at 320 px with 120 % text, and English pages with Bengali only in data. Each test starts
// with dup.reset() and ends with it too (duplicate-world.ts).
import { randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import {
  displayCookies,
  expectConsoleNavigation,
  expectNoAxeViolations,
  THEMES,
  V1280,
  V320,
} from '../helpers';
import { R1, U1, duplicateWorld, type SeedCandidate } from './duplicate-world';
import { field, pairLink, pairUrl } from './duplicate-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { signInInBrowser, tableOf } from './pages';
import type { SeedName, World } from './world';

const DISPLAY_COOKIES = ['prb_theme', 'prb_text_size'];

test.afterEach(async ({ world, playwright }) => {
  await duplicateWorld(world, playwright).reset();
});

interface Focused {
  tag: string;
  name: string;
  outlineWidth: string;
  outlineStyle: string;
}

// The focused element: its name (the aria-label, the first text of its label, or its text) and
// its outline (the pattern of audit-a11y.spec.ts).
function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return { tag: 'body', name: '', outlineWidth: '', outlineStyle: '' };
    }
    const labels: NodeListOf<HTMLLabelElement> | null | undefined = (element as HTMLInputElement)
      .labels;
    const label: HTMLLabelElement | null = labels?.item(0) ?? null;
    const name = (
      element.getAttribute('aria-label') ??
      (label === null ? null : (label.firstChild?.textContent ?? label.textContent)) ??
      element.textContent
    )
      .replace(/\s+/g, ' ')
      .trim();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      name,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
    };
  });
}

// Presses the key until the focused element has the name; checks the ring of each focused
// control (2 px or more). Gives the names in the order of the focus.
async function pressTo(page: Page, key: 'Tab' | 'Shift+Tab', name: string): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press(key);
    const element = await focused(page);
    if (element.tag !== 'body') {
      expect(Number.parseFloat(element.outlineWidth), element.name).toBeGreaterThanOrEqual(2);
      expect(element.outlineStyle, element.name).not.toBe('none');
    }
    seen.push(element.name);
    if (element.name === name) return seen;
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

// The problems of the structure of the page (the pattern of TC-R1-28-84, with the text areas).
function structureProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) =>
      Number(h.tagName.slice(1)),
    );
    levels.forEach((level, i) => {
      const before = i === 0 ? 0 : (levels[i - 1] ?? 0);
      if (level > before + 1)
        problems.push(`heading level ${String(level)} after ${String(before)}`);
    });
    for (const control of Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        'input:not([type="hidden"]), select, textarea',
      ),
    )) {
      const visible = Array.from(control.labels ?? []).some(
        (label) => label.checkVisibility() && label.textContent.trim() !== '',
      );
      if (!visible) problems.push(`no visible label: ${control.id}`);
    }
    for (const table of Array.from(document.querySelectorAll('table'))) {
      const caption = (table.querySelector('caption')?.textContent ?? '').trim();
      if (caption === '') problems.push('table with no caption');
      for (const th of Array.from(table.querySelectorAll('thead th'))) {
        if (th.getAttribute('scope') !== 'col') problems.push(`thead th: ${th.textContent}`);
      }
    }
    return problems;
  });
}

async function seedStaff(world: World, name: SeedName): Promise<void> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
}

// A signed-in page of the staff member in a new browser context.
async function staffPage(browser: Browser, world: World, name: SeedName): Promise<Page> {
  const context = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await context.newPage();
  await seedStaff(world, name);
  await signInInBrowser(page, world, name);
  return page;
}

// The 2 candidates in the order of the registration number.
function inOrder(x: SeedCandidate, y: SeedCandidate): [SeedCandidate, SeedCandidate] {
  return x.registrationNo < y.registrationNo ? [x, y] : [y, x];
}

test('TC-R1-26-73 axe gives 0 violations on each duplicate page in each theme and width', async ({
  browser,
  world,
  playwright,
}) => {
  // 10 pages in 3 themes and 2 widths: 60 runs of axe.
  test.setTimeout(400_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const eo = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  const unlinked = await dup.entry(await dup.named('C8'), await dup.named('C9'));
  await dup.decide('PU4', unlinked, 'duplicate');
  await dup.unlink('PA1', unlinked);

  const pages: Record<'PU4' | 'PA1' | 'PU1', Page> = {
    PU4: await staffPage(browser, world, 'PU4'),
    PA1: await staffPage(browser, world, 'PA1'),
    PU1: await staffPage(browser, world, 'PU1'),
  };
  const checks: readonly ['PU4' | 'PA1' | 'PU1', string, string][] = [
    ['PU4', '/duplicates', 'pairs match these filters.'],
    ['PU4', '/duplicates?status=duplicate&drive=wbpc26', 'No duplicate pairs match these filters.'],
    ['PU4', '/duplicates?age=14', 'There is a problem'],
    ['PU4', `/duplicates/${eo}`, 'Decide this pair'],
    ['PU4', `/duplicates/${eo}?form=confirm&error=reason_required`, 'Enter the reason'],
    ['PA1', `/duplicates/${q.Q7}`, 'Unlink the 2 accounts'],
    [
      'PA1',
      `/duplicates/${q.Q7}?form=unlink&error=reason_code_invalid&error=reason_required`,
      'Select a reason code',
    ],
    ['PA1', `/duplicates/${unlinked}`, 'Unlinked by'],
    ['PU1', '/duplicates', 'You do not have access to this page'],
    ['PU4', `/duplicates/${randomUUID()}`, 'Duplicate pair not found'],
  ];
  try {
    for (const theme of THEMES) {
      for (const viewport of [V1280, V320]) {
        for (const page of Object.values(pages)) {
          const context = page.context();
          for (const name of DISPLAY_COOKIES) await context.clearCookies({ name });
          await context.addCookies(displayCookies({ theme }));
          await page.setViewportSize(viewport);
        }
        for (const [name, path, text] of checks) {
          const page = pages[name];
          await page.goto(path);
          await expect(page.locator('main').getByText(text).first(), path).toBeVisible();
          if (theme !== 'light') {
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          }
          await test.step(`${theme} ${String(viewport.width)} ${name} ${path}`, () =>
            expectNoAxeViolations(page));
        }
      }
    }
  } finally {
    for (const page of Object.values(pages)) await page.context().close();
  }
});

test('TC-R1-26-74 the queue and a confirm work with the keyboard alone', async ({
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
  const view = `View the pair of ${a1.registrationNo} and ${a2.registrationNo}`;
  await seedStaff(world, 'PU4');

  // The sign-in with the keyboard.
  await page.goto('/sign-in');
  await pressTo(page, 'Tab', 'E-mail address');
  await page.keyboard.type(world.seeded('PU4').email);
  await pressTo(page, 'Tab', 'Password');
  await page.keyboard.type(world.seeded('PU4').password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in\/code/);
  await pressTo(page, 'Tab', 'Code');
  await page.keyboard.type(await world.code('PU4'));
  await page.keyboard.press('Enter');
  // R1-25: the first page of PU4 is the helpdesk search (its grant helpdesk.search in wbpc26).
  await expect(page).toHaveURL(/\/helpdesk$/);
  await page.goto('/duplicates');

  // The Tab order of /duplicates.
  const order = await pressTo(page, 'Tab', view);
  expect(order[0]).toBe('Skip to main content');
  const nav = order.indexOf('Duplicate check');
  expect(nav).toBeGreaterThan(0);
  const fields = order.indexOf('State');
  expect(fields).toBeGreaterThan(nav);
  expect(order.slice(fields)).toEqual([
    'State',
    'Drive',
    'Age of the pair',
    'Apply filters',
    'Clear filters',
    // The table region of DataTable takes the focus (it scrolls sideways).
    'Duplicate pairs',
    view,
  ]);

  // The filters with the arrow keys.
  await pressTo(page, 'Shift+Tab', 'Drive');
  await page.keyboard.press('ArrowDown');
  await expect(field(page, 'Drive')).toHaveValue('kpsi26');
  await pressTo(page, 'Tab', 'Age of the pair');
  await page.keyboard.press('ArrowDown');
  await expect(field(page, 'Age of the pair')).toHaveValue('7');
  await pressTo(page, 'Tab', 'Apply filters');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?status=open&drive=kpsi26&age=7(#results)?$/);
  await expect(page.getByRole('heading', { name: 'Results' })).toBeFocused();

  await pressTo(page, 'Tab', view);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(pairUrl(q.Q1));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Duplicate pair');

  // The Tab order of the pair page.
  const pairOrder = await pressTo(page, 'Tab', 'Refuse: not the same person');
  const back = pairOrder.indexOf('Back to the queue');
  expect(back).toBeGreaterThan(0);
  expect(pairOrder.slice(back)).toEqual([
    'Back to the queue',
    'The 2 candidate accounts',
    'Reason for the confirm',
    'Confirm: same person',
    'Reason for the refusal',
    'Refuse: not the same person',
  ]);

  await pressTo(page, 'Shift+Tab', 'Reason for the confirm');
  await page.keyboard.type(R1);
  await pressTo(page, 'Tab', 'Confirm: same person');
  await page.keyboard.press('Enter');
  // The filters of the queue stay in the query (TC-R1-26-83).
  await expect(page).toHaveURL(
    pairUrl(q.Q1, 'confirmed', { status: 'open', drive: 'kpsi26', age: '7' }),
  );
  const notice = page.getByRole('main').getByRole('status');
  await expect(notice).toHaveText('The 2 accounts are linked.');
  await expect(notice).toBeFocused();
  expect((await dup.entryRow(q.Q1))?.status).toBe('duplicate');
});

test('TC-R1-26-75 the unlink works with the keyboard alone', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  const [a1, a3] = [a[0], a[2]];
  if (a1 === undefined || a3 === undefined) throw new Error('no accounts');
  const [p1, p2] = inOrder(a1, a3);
  const view = `View the pair of ${p1.registrationNo} and ${p2.registrationNo}`;

  await page.goto('/sign-in');
  await pressTo(page, 'Tab', 'E-mail address');
  await page.keyboard.type(world.seeded('PA1').email);
  await pressTo(page, 'Tab', 'Password');
  await page.keyboard.type(world.seeded('PA1').password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in\/code/);
  await pressTo(page, 'Tab', 'Code');
  await page.keyboard.type(await world.code('PA1'));
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/\/sign-in/);

  await pressTo(page, 'Tab', 'Duplicate check');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/duplicates$/);
  await pressTo(page, 'Tab', 'State');
  await page.keyboard.press('ArrowDown');
  await expect(field(page, 'State')).toHaveValue('duplicate');
  await pressTo(page, 'Tab', 'Apply filters');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/status=duplicate/);
  await expect(page.getByRole('heading', { name: 'Results' })).toBeFocused();
  await expect(pairLink(page, p1.registrationNo, p2.registrationNo)).toBeVisible();
  await pressTo(page, 'Tab', view);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(pairUrl(q.Q7));

  await pressTo(page, 'Tab', 'Reason code');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(field(page, 'Reason code')).toHaveValue('wrong_decision');
  await pressTo(page, 'Tab', 'Reason for the unlink');
  await page.keyboard.type(U1);
  await pressTo(page, 'Tab', 'Unlink the 2 accounts');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(pairUrl(q.Q7, 'unlinked', { status: 'duplicate' }));
  const notice = page.getByRole('main').getByRole('status');
  await expect(notice).toHaveText('The 2 accounts are unlinked.');
  await expect(notice).toBeFocused();

  expect((await dup.entryRow(q.Q7))?.status).toBe('not_duplicate');
  const link = await dup.linkRow(q.Q7);
  expect(link?.unlinked_at).not.toBeNull();
  expect(link?.unlink_reason_code).toBe('wrong_decision');
});

test('TC-R1-26-76 the structure of the 3 pages', async ({ page, world, playwright }) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  await seedStaff(world, 'SA1');
  await signInInBrowser(page, world, 'SA1');

  for (const [path, title] of [
    ['/duplicates', 'Duplicate check – WBPRB Admin Console'],
    [`/duplicates/${q.Q1}`, 'Duplicate pair – WBPRB Admin Console'],
    [`/duplicates/${q.Q7}`, 'Duplicate pair – WBPRB Admin Console'],
  ] as const) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(title);
    await expect(page.locator('h1'), path).toHaveCount(1);
    for (const role of ['banner', 'main', 'contentinfo'] as const) {
      await expect(page.getByRole(role), `${path} ${role}`).toHaveCount(1);
    }
    await expectConsoleNavigation(page, path);
    expect(await structureProblems(page), path).toEqual([]);
    if (path !== '/duplicates') {
      const rows = tableOf(page, 'The 2 candidate accounts').locator('tbody tr');
      await expect(rows).toHaveCount(5);
      for (const row of await rows.all()) {
        await expect(row.locator('th[scope="row"]')).toHaveCount(1);
      }
    }
  }

  await page.goto(`/duplicates/${q.Q1}`);
  const labels = await page.locator('main textarea').evaluateAll((all) =>
    all.map((area) => {
      const label = (area as HTMLTextAreaElement).labels[0];
      return label === undefined ? '' : label.textContent.trim();
    }),
  );
  expect(labels).toHaveLength(2);
  expect(labels[0]).not.toBe(labels[1]);
});

test('TC-R1-26-77 nothing is cut off at 320 px with 120 % text', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const long = await dup.candidate({
    name: 'A'.repeat(100),
    dateOfBirth: '2000-05-06',
    mobile: '9876500077',
    father: 'ABDUL KARIM',
  });
  const bengaliName = 'অনন্যা মণ্ডল '.repeat(5).trim().slice(0, 60);
  expect(Array.from(bengaliName)).toHaveLength(60);
  const bengali = await dup.candidate({
    name: bengaliName,
    dateOfBirth: '2000-05-06',
    mobile: '9876500078',
    father: 'ABDUL KARIM',
  });
  const id = await dup.entry(long, bengali);
  await seedStaff(world, 'PU4');
  await signInInBrowser(page, world, 'PU4');
  await page.context().addCookies(displayCookies({ size: '120' }));
  await page.setViewportSize(V320);

  for (const path of ['/duplicates', `/duplicates/${id}`]) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    await expect(page.locator('main table').first()).toBeAttached();
    expect(await page.evaluate(findReflowProblems, 320), path).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      path,
    ).toBe(true);
    for (const table of await page.locator('main table').all()) {
      const region = await table.evaluate((element) => {
        const wrap = element.closest('[role="region"]');
        return wrap === null
          ? null
          : {
              overflow: getComputedStyle(wrap).overflowX,
              tabindex: wrap.getAttribute('tabindex'),
              label: wrap.getAttribute('aria-label') ?? wrap.getAttribute('aria-labelledby'),
            };
      });
      expect(region, path).not.toBeNull();
      expect(['auto', 'scroll'], path).toContain(region?.overflow);
      expect(region?.tabindex, path).toBe('0');
      expect(region?.label ?? '', path).not.toBe('');
    }
  }
});

test('TC-R1-26-78 the pages are English, and only Bengali data has lang="bn"', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c3, c4, c12, c13] = [
    await dup.named('C3'),
    await dup.named('C4'),
    await dup.named('C12'),
    await dup.named('C13'),
  ];
  const e34 = await dup.entry(c3, c4);
  const e1213 = await dup.entry(c12, c13, { fields: { name: true } });
  await seedStaff(world, 'PU4');
  await signInInBrowser(page, world, 'PU4');

  for (const path of ['/duplicates', `/duplicates/${e34}`, `/duplicates/${e1213}`]) {
    await page.goto(path);
    await expect(page.locator('main table').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const problems = await page.evaluate(() => {
      const bengali = /[ঀ-৿]/u;
      const found: string[] = [];
      const main = document.querySelector('main');
      if (main === null) return ['no main'];
      // Each lang="bn" of the page content is a data value with Bengali text.
      for (const element of Array.from(main.querySelectorAll('[lang="bn"]'))) {
        if (!bengali.test(element.textContent)) found.push('lang=bn with no Bengali text');
        if (element.closest('table, dl') === null) found.push('lang=bn outside the data');
      }
      // The labels, the buttons, the headings, the captions, the column heads, the terms and
      // the messages are English.
      const words = main.querySelectorAll(
        'label, button, h1, h2, h3, caption, thead th, tbody th, dt, [role="status"], [role="alert"], .rb-hint',
      );
      for (const element of Array.from(words)) {
        if (bengali.test(element.textContent)) found.push(`Bengali in ${element.tagName}`);
      }
      return found;
    });
    expect(problems, path).toEqual([]);
    // The Latin names show as stored, with no lang="bn".
    const latin = await page.evaluate(() => {
      const main = document.querySelector('main');
      const shown: Record<string, boolean> = {};
      for (const name of ['RAHIM SHEIKH', 'SK. RAHAMAN', 'SHAIKH RAHMAN']) {
        const holders = Array.from(main?.querySelectorAll('span, td, th, a') ?? []).filter(
          (element) =>
            Array.from(element.childNodes).some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() === name,
            ),
        );
        if (holders.length === 0) continue;
        shown[name] = holders.every((element) => element.closest('[lang="bn"]') === null);
      }
      return shown;
    });
    for (const ok of Object.values(latin)) expect(ok, path).toBe(true);
    if (path === '/duplicates') {
      expect(Object.keys(latin).sort()).toEqual(['RAHIM SHEIKH', 'SHAIKH RAHMAN', 'SK. RAHAMAN']);
    }
  }

  // The pair of e(12,13): the Bengali name in lang="bn", the Latin name with no lang="bn", and
  // the row "Name" shows "Yes".
  await page.goto(`/duplicates/${e1213}`);
  const table = tableOf(page, 'The 2 candidate accounts');
  await expect(table.locator('[lang="bn"]').filter({ hasText: 'রহিম শেখ' })).toHaveCount(1);
  const nameRow = table
    .locator('tbody tr')
    .filter({ has: page.locator('th', { hasText: /^Name$/ }) });
  await expect(nameRow.locator('td').last()).toHaveText('Yes');
  await expect(nameRow).toContainText('RAHIM SHEIKH');
  await expect(page.locator('main [lang="bn"]')).toHaveCount(1);
});
