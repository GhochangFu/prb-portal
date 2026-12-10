// Accessibility of the drive configuration pages of the console (R1-29 Task 17): axe, the
// headings, the tables and the labels in each viewport and display setting, the reflow at 320 px,
// and the refusal of a version with the keyboard only. The world is `G1` of the test-case file
// (world.drivesWorld()).
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { TEXT } from '../../lib/messages';
import { displayCookies, expectNoAxeViolations, V1280, V320 } from '../helpers';
import { expect, test } from './fixtures';
import { signInInBrowser } from './pages';

const CODE = 'kp_cons_2024';
const PAGE = `/drives/${CODE}/versions/2`;
const REASON = 'The fee row does not match the order';
const DISPLAY_COOKIES = ['prb_theme', 'prb_text_size'];

interface Display {
  name: string;
  viewport: { width: number; height: number };
  dark: boolean;
}

// Each viewport, with the default display and then with "dark" and text size "120".
const DISPLAYS: readonly Display[] = [V320, V1280].flatMap((viewport) => [
  { name: `default ${String(viewport.width)} px`, viewport, dark: false },
  { name: `dark, text 120 ${String(viewport.width)} px`, viewport, dark: true },
]);

async function useDisplay(page: Page, display: Display): Promise<void> {
  const context = page.context();
  for (const name of DISPLAY_COOKIES) await context.clearCookies({ name });
  if (display.dark) await context.addCookies(displayCookies({ theme: 'dark', size: '120' }));
  await page.setViewportSize(display.viewport);
}

// The problems of the structure of the page: the tables with no caption and no aria-label, the
// th cells with no scope, and the form controls with no visible label.
function structureProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const nameOf = (element: Element): string =>
      `${element.tagName.toLowerCase()}#${element.id || '?'}`;
    for (const table of Array.from(document.querySelectorAll('table'))) {
      const caption = (table.querySelector('caption')?.textContent ?? '').trim();
      const label = (table.getAttribute('aria-label') ?? '').trim();
      if (caption === '' && label === '') problems.push(`table with no caption: ${nameOf(table)}`);
    }
    for (const th of Array.from(document.querySelectorAll('th'))) {
      if ((th.getAttribute('scope') ?? '') === '') {
        problems.push(`th with no scope: ${th.textContent.trim()}`);
      }
    }
    const controls = document.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >('input:not([type="hidden"]), select, textarea');
    for (const control of Array.from(controls)) {
      const visible = Array.from(control.labels ?? []).some(
        (label) => label.checkVisibility() && label.textContent.trim() !== '',
      );
      if (!visible) problems.push(`control with no visible label: ${nameOf(control)}`);
    }
    return problems;
  });
}

// The tables that are wider than their parent and are not in a region with tabindex="0" and a
// label.
function wideTableProblems(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('table')).flatMap((table) => {
      const parent = table.parentElement;
      if (parent === null || table.offsetWidth <= parent.clientWidth) return [];
      const region = table.closest('[role="region"]');
      const label = (region?.getAttribute('aria-label') ?? '').trim();
      return region !== null && region.getAttribute('tabindex') === '0' && label !== ''
        ? []
        : [
            `wide table not in a labelled region: ${table.querySelector('caption')?.textContent ?? ''}`,
          ];
    }),
  );
}

async function checkPage(page: Page, display: Display): Promise<void> {
  const html = page.locator('html');
  if (display.dark) {
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(html).toHaveAttribute('data-text-size', '120');
  } else {
    await expect(html).not.toHaveAttribute('data-theme', /./);
    await expect(html).not.toHaveAttribute('data-text-size', /./);
  }
  await expect(page.locator('h1')).toHaveCount(1);
  expect(await structureProblems(page)).toEqual([]);
  if (display.viewport.width === 320) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    expect(await wideTableProblems(page)).toEqual([]);
    // No content goes past 320 px or is cut, except inside a table region (TC-R1-24-79).
    expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
  }
  await expectNoAxeViolations(page);
}

test('TC-R1-29-81 axe, headings, tables and labels in each viewport and setting', async ({
  page,
  world,
}) => {
  // 6 pages in 4 displays: 24 runs of axe.
  test.setTimeout(180_000);
  await world.drivesWorld();
  await world.recordEdited(CODE, 4, 'K2F');
  await world.drivePrepare(CODE, 2, 'SA1');
  await signInInBrowser(page, world, 'SA2');

  const pages: readonly [string, () => Promise<void>][] = [
    [
      '/drives',
      async () => {
        await page.goto('/drives');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drive configuration');
      },
    ],
    [
      'the drive page',
      async () => {
        await page.goto(`/drives/${CODE}`);
        await expect(page.getByLabel('From version')).toBeVisible();
      },
    ],
    [
      'the version page',
      async () => {
        await page.goto(PAGE);
        await expect(page.getByRole('button', { name: TEXT.refuse, exact: true })).toBeVisible();
      },
    ],
    [
      'the refuse form with an error',
      async () => {
        await page.goto(PAGE);
        await page.getByRole('button', { name: TEXT.refuse, exact: true }).click();
        await expect(
          page.getByRole('alert').filter({ hasText: 'There is a problem' }),
        ).toBeFocused();
      },
    ],
    [
      'the compare page',
      async () => {
        await page.goto(`/drives/${CODE}/compare?from=1&to=4`);
        await expect(page.locator('main table').first()).toBeVisible();
      },
    ],
  ];
  for (const display of DISPLAYS) {
    for (const [name, visit] of pages) {
      await test.step(`${name}, ${display.name}`, async () => {
        await useDisplay(page, display);
        await visit();
        await checkPage(page, display);
      });
    }
  }

  await world.driveApprove(CODE, 2, 'SA3');
  await world.drivePublish(CODE, 2, 'SA1');
  for (const display of DISPLAYS) {
    await test.step(`the re-check page, ${display.name}`, async () => {
      await useDisplay(page, display);
      await page.goto(`${PAGE}/recheck`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Re-check of the applications for version 2',
      );
      await checkPage(page, display);
    });
  }
});

interface Step {
  ok: boolean; // the focus went to the next visible control in the DOM order
  name: string; // the label, the aria-label or the text of the focused element
  outline: number; // the outline width in px (0 when the outline style is none)
}

// Presses the key once. Before the key, the page finds the next (Tab) or the previous (Shift+Tab)
// visible control in the DOM order from the focused element; after the key, it compares.
async function press(page: Page, key: 'Tab' | 'Shift+Tab'): Promise<Step> {
  await page.evaluate((back) => {
    const selector =
      'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], summary';
    const controls = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.matches(':disabled') &&
        element.checkVisibility({ visibilityProperty: true }),
    );
    const from = document.activeElement;
    let expected: HTMLElement | undefined;
    if (from === null || from === document.body) {
      expected = back ? controls.at(-1) : controls[0];
    } else if (back) {
      expected = controls
        .filter((c) => c.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING)
        .at(-1);
    } else {
      expected = controls.find(
        (c) => c.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_PRECEDING,
      );
    }
    (window as unknown as { expectedFocus?: HTMLElement | undefined }).expectedFocus = expected;
  }, key === 'Shift+Tab');
  await page.keyboard.press(key);
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    const expected = (window as unknown as { expectedFocus?: HTMLElement | undefined })
      .expectedFocus;
    if (element === null || element === document.body) {
      return { ok: false, name: 'body', outline: 0 };
    }
    const labels = (element as HTMLInputElement).labels;
    const label = labels?.item(0) ?? null;
    const name = (
      element.getAttribute('aria-label') ??
      (label === null ? null : (label.firstChild?.textContent ?? label.textContent)) ??
      element.textContent
    )
      .replace(/\s+/g, ' ')
      .trim();
    const style = getComputedStyle(element);
    return {
      ok: element === expected,
      name,
      outline: style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth),
    };
  });
}

// Presses the key until the focused element has the name. Each step must follow the DOM order and
// show an outline of 2 px or more.
async function pressTo(page: Page, key: 'Tab' | 'Shift+Tab', name: string): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    const step = await press(page, key);
    seen.push(step.name);
    expect(step.ok, `focus order: ${seen.join(' | ')}`).toBe(true);
    expect(step.outline, `outline of "${step.name}"`).toBeGreaterThanOrEqual(2);
    if (step.name === name) return;
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

test('TC-R1-29-82 the refusal with the keyboard only', async ({ page, world }) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const sa2 = world.seeded('SA2');

  // Sign in SA2 with the keyboard.
  await page.goto('/sign-in');
  await pressTo(page, 'Tab', 'E-mail address');
  await page.keyboard.type(sa2.email);
  await pressTo(page, 'Tab', 'Password');
  await page.keyboard.type(sa2.password);
  await pressTo(page, 'Tab', 'Sign in');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in\/code/);
  const code = page.getByRole('textbox', { name: 'Code', exact: true });
  await expect(code).toBeVisible();
  if (!(await code.evaluate((field) => field === document.activeElement))) {
    await pressTo(page, 'Tab', 'Code');
  }
  await page.keyboard.type(await world.code('SA2'));
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/\/sign-in/);

  // "Drive configuration", the drive, version 2.
  await pressTo(page, 'Tab', 'Drive configuration');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/drives$/);
  await pressTo(page, 'Tab', CODE);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/drives/${CODE}$`));
  await pressTo(page, 'Tab', 'View version 2');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${PAGE}$`));

  // The reason field (back from "Refuse" with Shift+Tab), the reason, "Refuse".
  await pressTo(page, 'Tab', TEXT.refuse);
  await pressTo(page, 'Shift+Tab', TEXT.refusalReason);
  await page.keyboard.type(REASON);
  await pressTo(page, 'Tab', TEXT.refuse);
  await page.keyboard.press('Enter');
  await page.waitForURL((url) => url.searchParams.get('notice') === 'refused');

  const status = page.getByRole('status').filter({ hasText: TEXT.noticeRefused });
  await expect(status).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const element = document.activeElement;
        if (element === null) return '';
        const role = element.getAttribute('role') ?? element.tagName.toLowerCase();
        return `${role}: ${element.textContent.replace(/\s+/g, ' ').trim()}`;
      }),
    )
    .toMatch(new RegExp(`^(status|h1): .*${TEXT.noticeRefused.replace('.', '\\.')}`));
  expect((await world.publishRow(CODE, 2))?.state).toBe('refused');
});
