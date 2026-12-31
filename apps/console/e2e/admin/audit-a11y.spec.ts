// Accessibility of the audit log pages (R1-28 Task 13): axe in each theme and width, the keyboard
// alone, the structure of the list and the detail, the reflow at 320 px with 120 % text, and
// English pages with Bengali only in data. Each test starts with audit.reset() and ends with it
// too (audit-world.ts).
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import {
  displayCookies,
  expectConsoleNavigation,
  expectNoAxeViolations,
  THEMES,
  V1280,
  V320,
} from '../helpers';
import { auditWorld } from './audit-world';
import { CHECKS_58, valuesTable } from './audit-pages';
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';

const DISPLAY_COOKIES = ['prb_theme', 'prb_text_size'];

test.afterEach(async ({ world }) => {
  await auditWorld(world).reset();
});

interface Focused {
  tag: string;
  name: string;
  outlineWidth: string;
  outlineStyle: string;
}

// The focused element: its name (the aria-label, the first text of its label, or its text) and
// its outline (the pattern of keyboard.spec.ts).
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
// control. Gives the names in the order of the focus.
async function pressTo(page: Page, key: 'Tab' | 'Shift+Tab', name: string): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press(key);
    const element = await focused(page);
    if (element.tag !== 'body') {
      expect(element.outlineWidth, element.name).toBe('3px');
      expect(element.outlineStyle, element.name).not.toBe('none');
    }
    seen.push(element.name);
    if (element.name === name) return seen;
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

// The row 703 of TC-R1-28-36: the longest value of each column.
async function seed703(world: Parameters<typeof auditWorld>[0]): Promise<void> {
  const k = 'x'.repeat(262_144 - '{"k": ""}'.length);
  await auditWorld(world).seedEvents('central', [
    {
      id: 703,
      recordedAt: '2026-12-08T07:20:00.000Z',
      device: 'আ'.repeat(512),
      reason: 'র'.repeat(1000),
      orderNo: 'O'.repeat(100),
      action: 'a'.repeat(100),
      newValue: JSON.stringify({ k }),
    },
  ]);
}

test('TC-R1-28-82: axe gives 0 violations on each audit page in each theme and width', async ({
  page,
  world,
}) => {
  // 7 pages in 3 themes and 2 widths: 42 runs of axe.
  test.setTimeout(400_000);
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await audit.seedAD();
  await audit.seedChecks(CHECKS_58);
  await signInInBrowser(page, world, 'SA1');

  const pages: readonly [string, string][] = [
    ['/audit-log', 'View event 102'],
    ['/audit-log?actorRole=boss', 'There is a problem'],
    ['/audit-log?db=wbpc26', 'No audit events'],
    ['/audit-log/event?db=central&id=102', 'Old and new values'],
    ['/audit-log/event?db=central&id=103', 'Redacted (changed)'],
    ['/audit-log/chains', 'Audit chains'],
    [
      '/audit-log?notice=export-too-large',
      'The export has more than 1,00,000 rows. Make the time range shorter or add a filter.',
    ],
  ];
  const context = page.context();
  for (const theme of THEMES) {
    for (const viewport of [V1280, V320]) {
      for (const name of DISPLAY_COOKIES) await context.clearCookies({ name });
      await context.addCookies(displayCookies({ theme }));
      await page.setViewportSize(viewport);
      for (const [path, text] of pages) {
        await page.goto(path);
        await expect(page.locator('main').getByText(text).first(), path).toBeVisible();
        if (theme !== 'light') {
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        }
        await test.step(`${theme} ${String(viewport.width)} ${path}`, () =>
          expectNoAxeViolations(page));
      }
    }
  }
});

test('TC-R1-28-83: each step works with the keyboard alone', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SA1');

  // The Tab order of /audit-log, with a page size of 2 so that "Next page" shows.
  await page.goto('/audit-log?limit=2');
  // A datetime-local field has 1 Tab stop for each of its parts: 1 name for each field.
  const order = (await pressTo(page, 'Tab', 'Next page')).filter(
    (name, i, all) => i === 0 || name !== all[i - 1],
  );
  expect(order[0]).toBe('Skip to main content');
  const nav = ['Dashboard', 'Drive configuration', 'Duplicate check', 'Audit log'].map((name) =>
    order.indexOf(name),
  );
  expect(nav.every((index, i) => index > 0 && (i === 0 || index > (nav[i - 1] ?? 0)))).toBe(true);
  const fields = order.indexOf('Database');
  expect(fields).toBeGreaterThan(nav[3] ?? 0);
  expect(order.slice(fields)).toEqual([
    'Database',
    'From (IST)',
    'To (IST)',
    'Actor ID',
    'Actor role',
    'Action',
    'Object type',
    'Object ID',
    'Source',
    'Apply filters',
    'Clear filters',
    'Export CSV',
    'Chain status',
    // The table region of DataTable takes the focus (it scrolls sideways).
    'Audit events',
    'View event 105',
    'View event 104',
    'Next page',
  ]);

  // The steps, from the home page.
  await page.goto('/');
  await pressTo(page, 'Tab', 'Audit log');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audit-log$/);
  await pressTo(page, 'Tab', 'Actor role');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('Actor role', { exact: true })).toHaveValue('super_admin');
  await pressTo(page, 'Tab', 'Apply filters');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/actorRole=super_admin/);
  await expect(page.getByRole('heading', { name: 'Results' })).toBeFocused();

  await pressTo(page, 'Tab', 'View event 102');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audit-log\/event\?db=central&id=102$/);
  await pressTo(page, 'Tab', 'Back to the list');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audit-log\?.*actorRole=super_admin/);

  await pressTo(page, 'Tab', 'Export CSV');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Enter'),
  ]);
  expect(download.suggestedFilename()).toMatch(/^audit-central-\d{8}T\d{6}Z-\d{8}T\d{6}Z\.csv$/);
  await pressTo(page, 'Tab', 'Chain status');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/audit-log\/chains$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit chain status');
});

// The problems of the structure of the page (TC-R1-28-84).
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
      document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input:not([type="hidden"]), select',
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

test('TC-R1-28-84: the structure of the list page and the detail page', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SA1');
  for (const [path, title] of [
    ['/audit-log', 'Audit log – WBPRB Admin Console'],
    ['/audit-log/event?db=central&id=102', 'Audit event 102 – WBPRB Admin Console'],
  ] as const) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(title);
    await expect(page.locator('h1'), path).toHaveCount(1);
    for (const role of ['banner', 'main', 'contentinfo'] as const) {
      await expect(page.getByRole(role), `${path} ${role}`).toHaveCount(1);
    }
    await expectConsoleNavigation(page, path);
    expect(await structureProblems(page), path).toEqual([]);
  }
  const values = valuesTable(page);
  const rows = values.locator('tbody tr');
  await expect(rows).toHaveCount(1);
  for (const row of await rows.all()) {
    await expect(row.locator('th[scope="row"]')).toHaveCount(1);
  }
});

test('TC-R1-28-85: nothing is cut off at 320 px with 120 % text', async ({ page, world }) => {
  // The detail of 703 has a value of 256 KiB.
  test.setTimeout(120_000);
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await seed703(world);
  await audit.seedChecks(CHECKS_58);
  await signInInBrowser(page, world, 'SA1');
  await page.context().addCookies(displayCookies({ size: '120' }));
  await page.setViewportSize(V320);
  for (const path of ['/audit-log', '/audit-log/event?db=central&id=703', '/audit-log/chains']) {
    const start = Date.now();
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    await expect(page.locator('main table').first()).toBeAttached();
    expect(await page.evaluate(findReflowProblems, 320), path).toEqual([]);
    // The browser lays out the 256 KiB value of 703 in seconds, not in minutes (the CI run of
    // 2026-12-14 hit the test limit of 3 minutes here).
    expect(Date.now() - start, path).toBeLessThan(15_000);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      path,
    ).toBe(true);
    for (const region of await page.locator('main table').all()) {
      const overflow = await region.evaluate((table) => {
        const wrap = table.closest('[role="region"]');
        return wrap === null ? 'none' : getComputedStyle(wrap).overflowX;
      });
      expect(['auto', 'scroll'], path).toContain(overflow);
    }
  }
});

test('TC-R1-28-86: the pages are English and only data has lang="bn"', async ({ page, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await signInInBrowser(page, world, 'SA1');
  for (const path of ['/audit-log', '/audit-log/event?db=central&id=105']) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const problems = await page.evaluate(() => {
      const bengali = /[ঀ-৿]/u;
      const found: string[] = [];
      const main = document.querySelector('main');
      if (main === null) return ['no main'];
      // Each lang="bn" of the page content is a data value with Bengali text.
      for (const element of Array.from(main.querySelectorAll('[lang="bn"]'))) {
        if (!bengali.test(element.textContent)) found.push(`lang=bn with no Bengali text`);
        if (element.closest('table, dl') === null) found.push(`lang=bn outside the data`);
      }
      // The labels, the buttons, the headings, the captions, the column heads, the terms and
      // the messages are English.
      const words = main.querySelectorAll(
        'label, button, h1, h2, h3, caption, thead th, dt, [role="status"], [role="alert"], .rb-hint',
      );
      for (const element of Array.from(words)) {
        if (bengali.test(element.textContent)) found.push(`Bengali in ${element.tagName}`);
      }
      return found;
    });
    expect(problems, path).toEqual([]);
    expect(await page.locator('main [lang="bn"]').count(), path).toBeGreaterThan(0);
    for (const name of ['বাংলা', 'Bengali', 'Language']) {
      await expect(page.getByRole('link', { name })).toHaveCount(0);
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
  }
});
