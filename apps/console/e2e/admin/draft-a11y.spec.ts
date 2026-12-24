// Accessibility of the pages of the configuration drafts (R1-108 Task 8, TC-R1-108-57): axe in Light
// and Dark at 1366 px and 375 px, no horizontal scroll, the structure of each page, the link of each
// error to its input, the 2 plain pages, and the posts and the check with the keyboard alone.
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { displayCookies, expectNoAxeViolations } from '../helpers';
import { makeDrafts, openConflict, openRefused, WRONG_FIELDS } from './draft-pages';
import { DRAFTS, draftStaffPage, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, hydrated } from './master-world';

const WIDTHS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
] as const;
const VIEWS = (['light', 'dark'] as const).flatMap((theme) =>
  WIDTHS.map((viewport) => ({ theme, viewport })),
);

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const field = (page: Page, id: string) => page.locator(`[id="${id}"]`);
const errorList = (page: Page) => page.getByRole('main').getByRole('alert');

// The problems of the structure of the page (the pattern of master-a11y.spec.ts).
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
      const headers = Array.from(table.querySelectorAll('thead th'));
      if (headers.length === 0) problems.push('table with no header cells');
      for (const th of headers) {
        if (th.getAttribute('scope') !== 'col') problems.push(`thead th: ${th.textContent}`);
      }
    }
    return problems;
  });
}

async function expectGoodPage(page: Page, width: number): Promise<void> {
  await expect(page.locator('h1')).toHaveCount(1);
  expect(await structureProblems(page)).toEqual([]);
  expect(await page.evaluate(findReflowProblems, width)).toEqual([]);
  await expectNoAxeViolations(page);
}

async function useView(page: Page, view: (typeof VIEWS)[number]): Promise<void> {
  await page.context().addCookies(displayCookies({ theme: view.theme }));
  await page.setViewportSize(view.viewport);
}

// The light theme is the page with no attribute.
async function expectTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  const html = page.locator('html');
  if (theme === 'light') await expect(html).not.toHaveAttribute('data-theme');
  else await expect(html).toHaveAttribute('data-theme', theme);
}

// The error list has the focus and 1 link for each wrong input. Each input names its own error.
async function expectLinkedErrors(page: Page): Promise<void> {
  await expect(errorList(page)).toBeFocused();
  const links = errorList(page).getByRole('link');
  await expect(links).toHaveCount(WRONG_FIELDS.length);
  await expect(page.locator('main [aria-invalid="true"]')).toHaveCount(WRONG_FIELDS.length);
  for (const [index, id] of WRONG_FIELDS.entries()) {
    await expect(links.nth(index)).toHaveAttribute('href', `#${id}`);
    await expect(field(page, id)).toHaveAttribute('aria-invalid', 'true');
    await expect(field(page, id)).toHaveAttribute('aria-describedby', new RegExp(`\\b${id}-error`));
    await expect(field(page, `${id}-error`)).toBeVisible();
  }
}

interface Shown {
  path: string;
  heading: string;
  text: string;
  also?: (page: Page) => Promise<void>;
}

async function expectPages(page: Page, pages: readonly Shown[]): Promise<void> {
  for (const view of VIEWS) {
    await useView(page, view);
    for (const { path, heading, text, also } of pages) {
      const { width } = view.viewport;
      await test.step(`${view.theme} ${String(width)} ${path}`, async () => {
        await page.goto(path);
        await expectTheme(page, view.theme);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
        await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
        await also?.(page);
        await expectGoodPage(page, width);
      });
    }
  }
}

test('TC-R1-108-57 the pages of a super admin have no axe violation, no horizontal scroll and a correct structure in Light and Dark at 1366 px and 375 px', async ({
  browser,
  world,
}) => {
  test.setTimeout(420_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const list = 'Configuration drafts';
    await expectPages(page, [{ path: DRAFTS, heading: list, text: 'No open drafts' }]);

    const { wrong, good } = await makeDrafts(page, drafts);
    const start = `${DRAFTS}/new?drive=${R.code}&version=${String(R.version)}`;
    await expectPages(page, [
      { path: DRAFTS, heading: list, text: 'kp_cons_2027' },
      {
        path: `${start}&error=code_invalid`,
        heading: 'Start a draft',
        text: 'Drive code of the draft',
      },
      { path: wrong, heading: 'Draft of kp_cons_2027', text: 'Post 3' },
      {
        path: `${wrong}?check=1`,
        heading: 'Draft of kp_cons_2027',
        text: 'This result is for revision 2',
        also: expectLinkedErrors,
      },
      {
        path: `${good}/other-parts`,
        heading: 'Other parts of the draft',
        text: 'Vertical seats',
      },
      {
        path: `${good}/discard?error=reason_required`,
        heading: 'Discard this draft',
        text: 'Enter the reason',
      },
    ]);

    // The plain pages have no theme.
    for (const viewport of WIDTHS) {
      await page.setViewportSize(viewport);
      for (const open of [openRefused, openConflict]) {
        await test.step(`${open.name} ${String(viewport.width)}`, async () => {
          await open(page, wrong);
          await expect(page.getByRole('table', { name: 'The values of the form' })).toBeVisible();
          await expectGoodPage(page, viewport.width);
        });
      }
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-57 (read only) the pages of a PRB admin and a discarded draft', async ({
  browser,
  world,
}) => {
  test.setTimeout(300_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const page = await draftStaffPage(browser, world, 'PA1');
  try {
    const { wrong, good } = await makeDrafts(sa1, drafts);
    await sa1.goto(`${good}/discard`);
    await sa1.getByLabel('Reason').fill('Wrong source version');
    await sa1.getByRole('button', { name: 'Discard the draft', exact: true }).click();
    await expect(sa1).toHaveURL(`${DRAFTS}?notice=discarded`);
    await expectPages(page, [
      { path: wrong, heading: 'Draft of kp_cons_2027', text: 'Post 3: code' },
      {
        path: `${wrong}?check=1`,
        heading: 'Draft of kp_cons_2027',
        text: 'This result is for revision 2',
      },
      { path: good, heading: 'Draft of kp_si_2027', text: 'Discarded by' },
    ]);
  } finally {
    await sa1.context().close();
    await page.context().close();
  }
});

test('TC-R1-108-57 (320 px) the pages of a draft do not scroll sideways', async ({
  browser,
  world,
}) => {
  test.setTimeout(150_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const { wrong, good } = await makeDrafts(page, drafts);
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of [
      DRAFTS,
      wrong,
      `${wrong}?check=1`,
      `${good}/other-parts`,
      `${good}/discard`,
    ]) {
      await page.goto(path);
      await expect(page.locator('h1')).toHaveCount(1);
      expect.soft(await page.evaluate(findReflowProblems, 320), path).toEqual([]);
    }
  } finally {
    await page.context().close();
  }
});

// The focused element: its ID or its text, and its outline.
function focused(page: Page): Promise<{ id: string; text: string; ring: boolean }> {
  return page.evaluate(() => {
    const element = document.activeElement ?? document.body;
    const style = getComputedStyle(element);
    return {
      id: element.id,
      text: element.textContent.replace(/\s+/g, ' ').trim(),
      ring:
        element === document.body ||
        (Number.parseFloat(style.outlineWidth) >= 2 && style.outlineStyle !== 'none'),
    };
  });
}

// Presses Tab until the element with the ID or the text has the focus. Each stop has a ring.
async function tabTo(page: Page, name: string): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < 90; i += 1) {
    await page.keyboard.press('Tab');
    const { id, text, ring } = await focused(page);
    expect(ring, `the focus ring of ${id === '' ? text : id}`).toBe(true);
    if (id === name || text === name) return;
    seen.push(id === '' ? text.slice(0, 40) : id);
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

test('TC-R1-108-57 (keyboard) Enter in a field of the posts saves and removes no post, and an error of the check goes to its field', async ({
  browser,
  world,
}) => {
  test.setTimeout(150_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const { wrong } = await makeDrafts(page, drafts);
    await page.goto(wrong);
    await hydrated(page, 'Save the posts');
    await tabTo(page, 'post-0-nameEn');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Constable (Kolkata Police)');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\?notice=posts-saved&check=1#posts$/);
    await expectNotice(page, 'The posts are saved.');
    await expect(field(page, 'post-0-nameEn')).toHaveValue('Constable (Kolkata Police)');
    await expect(page.getByRole('group', { name: /^Post \d$/ })).toHaveCount(3);
    await expect(field(page, 'post-2-nameEn')).toHaveValue('Driver');

    // The check, the error list, its first link and the field.
    await page.goto(wrong);
    await tabTo(page, 'Check the draft');
    await page.keyboard.press('Enter');
    await expectLinkedErrors(page);
    expect((await focused(page)).ring).toBe(true);
    await page.keyboard.press('Tab');
    await expect(errorList(page).getByRole('link').first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(field(page, 'post-1-total')).toBeFocused();
    expect((await focused(page)).ring).toBe(true);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('20');
    await page.keyboard.press('Enter');
    await expectNotice(page, 'The posts are saved.');
    await expect(page.locator('main [aria-invalid="true"]')).toHaveCount(1);

    // The discard page.
    await page.goto(`${wrong}/discard`);
    await hydrated(page, 'Discard the draft');
    await tabTo(page, 'Discard the draft');
    await page.keyboard.press('Enter');
    await expect(errorList(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(field(page, 'discard-reason')).toBeFocused();
    await page.keyboard.type('Wrong source version');
    await tabTo(page, 'Discard the draft');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${DRAFTS}?notice=discarded`);
    await expectNotice(page, 'The draft is discarded.');
  } finally {
    await page.context().close();
  }
});
