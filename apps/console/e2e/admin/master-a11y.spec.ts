// Accessibility of the master-data pages (R1-107 Task 9, TC-R1-107-64): axe in Light and Dark at
// 1366 px and 375 px, no horizontal scroll of the page, the structure of each page, and a filter and
// a corrected name with the keyboard alone.
import type { Page } from '@playwright/test';
import { displayCookies, expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { expectNotice, hydrated, masterWorld, REASON, staffPage, valueOf } from './master-world';
import { tableOf } from './pages';

const masters = masterWorld();
test.beforeEach(() => masters.reset());
test.afterEach(() => masters.reset());

const WIDTHS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
] as const;

interface Focused {
  tag: string;
  name: string;
  outlineWidth: string;
  outlineStyle: string;
}

// The focused element: its name (the aria-label, the first text of its label, or its text) and
// its outline (the pattern of duplicates-a11y.spec.ts).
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

// The problems of the structure of the page (the pattern of TC-R1-26-76).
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

// The focus is on the element, and its ring is visible (2 px or more).
async function expectFocusRing(page: Page, step: string): Promise<void> {
  const element = await focused(page);
  expect(element.tag, step).not.toBe('body');
  expect(Number.parseFloat(element.outlineWidth), step).toBeGreaterThanOrEqual(2);
  expect(element.outlineStyle, step).not.toBe('none');
}

const PAGES: readonly { path: string; text: string; tables: number; sendEmpty?: string }[] = [
  { path: '/master-data', text: 'Police stations', tables: 0 },
  { path: '/master-data/police-stations', text: '127 police stations', tables: 1 },
  { path: '/master-data/police-stations/TP111', text: 'Correct the names', tables: 0 },
  {
    path: '/master-data/police-stations/new',
    text: 'There are 5 problems',
    tables: 0,
    sendEmpty: 'Add police station',
  },
  {
    path: '/master-data/subdivisions/TS11/active',
    text: 'efr_test version 1, published',
    tables: 0,
  },
];

test('TC-R1-107-64 the master-data pages have no axe violation, no horizontal scroll and a correct structure in Light and Dark at 1366 px and 375 px', async ({
  browser,
  world,
}) => {
  test.setTimeout(240_000);
  await masters.p127();
  await masters.use();
  const page = await staffPage(browser, world, 'SA1');
  try {
    for (const theme of ['light', 'dark'] as const) {
      await page.context().addCookies(displayCookies({ theme }));
      for (const viewport of WIDTHS) {
        await page.setViewportSize(viewport);
        for (const { path, text, tables, sendEmpty } of PAGES) {
          await test.step(`${theme} ${String(viewport.width)} ${path}`, async () => {
            await page.goto(path);
            // The light theme is the page with no attribute.
            const html = page.locator('html');
            if (theme === 'light') await expect(html).not.toHaveAttribute('data-theme');
            else await expect(html).toHaveAttribute('data-theme', theme);
            if (sendEmpty !== undefined) {
              await hydrated(page, sendEmpty);
              await page.getByRole('button', { name: sendEmpty, exact: true }).click();
              await expect(page.locator('.rb-errsum')).toBeFocused();
            }
            await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
            await expect(page.locator('h1')).toHaveCount(1);
            await expect(page.locator('main table')).toHaveCount(tables);
            // On a phone the filters are behind a button (R1-161): open them for the check of the labels.
            const filters = page.locator('main summary', { hasText: 'Filters' });
            if (await filters.isVisible()) await filters.click();
            expect(await structureProblems(page)).toEqual([]);
            expect(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
              ),
            ).toBe(true);
            await expectNoAxeViolations(page);
          });
        }
      }
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-107-64 (keyboard) a filter and a corrected name work with the keyboard alone', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  await masters.p127();
  const page = await staffPage(browser, world, 'SA1');
  try {
    // The filter: the search text and the button.
    await page.goto('/master-data/districts');
    await pressTo(page, 'Tab', 'Search text');
    await page.keyboard.type('nadia');
    await pressTo(page, 'Tab', 'Apply filters');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/[?&]q=nadia(&|#|$)/);
    await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeFocused();
    await expectFocusRing(page, 'the results');
    await expect(tableOf(page, 'Districts').locator('tbody tr')).toHaveCount(1);

    // Open TD2.
    await pressTo(page, 'Tab', 'Open TD2');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/master-data/districts/TD2');
    await hydrated(page, 'Save the names');

    // A rename with an empty name: the focus is on the error summary, and its link goes to the field.
    const nameEn = page.getByRole('textbox', { name: 'English name' });
    await pressTo(page, 'Tab', 'English name');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await expect(nameEn).toHaveValue('');
    await pressTo(page, 'Tab', 'Reason for the change');
    await page.keyboard.type(REASON);
    await pressTo(page, 'Tab', 'Save the names');
    await page.keyboard.press('Enter');
    const summary = page.locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expectFocusRing(page, 'the error summary');
    await expect(summary.getByRole('link')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(summary.getByRole('link')).toBeFocused();
    await expectFocusRing(page, 'the link of the error');
    await page.keyboard.press('Enter');
    await expect(nameEn).toBeFocused();
    await expectFocusRing(page, 'the field of the error');
    await expect(nameEn).toHaveAttribute('aria-invalid', 'true');

    // Correct it and send it. The typed reason is still there.
    await page.keyboard.type('Nadia District');
    await pressTo(page, 'Tab', 'Reason for the change');
    await expect(page.getByRole('textbox', { name: 'Reason for the change' })).toHaveValue(REASON);
    await pressTo(page, 'Tab', 'Save the names');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/master-data/districts/TD2?notice=renamed');
    await expectNotice(page, 'The names are changed.');
    await expectFocusRing(page, 'the notice');
    await expect(valueOf(page, 'English name')).toHaveText('Nadia District');
    expect(await world.auditCount('master.rename')).toBe(1);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-107-64 (late script) the heading of the results does not take the focus back from the person', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  await masters.m0();
  const page = await staffPage(browser, world, 'SA1');
  try {
    // The scripts of the page wait until the person has moved the focus.
    let release = (): void => undefined;
    const moved = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await moved;
      await route.continue();
    });
    await page.goto('/master-data/districts#results', { waitUntil: 'commit' });
    const link = page.getByRole('link', { name: 'Open TD2', exact: true });
    await link.focus();
    await expect(link).toBeFocused();
    release();
    await hydrated(page, 'Apply filters');
    // The effects of React run after the props: the load of the page is a later point.
    await page.waitForLoadState('networkidle');
    await expect(link).toBeFocused();
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.context().close();
  }
});
