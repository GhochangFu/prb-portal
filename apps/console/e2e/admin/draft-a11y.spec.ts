// Accessibility of the pages of the configuration drafts (R1-108 Task 8, TC-R1-108-57): axe in Light
// and Dark at 1366 px and 375 px, no horizontal scroll, the structure of each page, the link of each
// error to its input, the 2 plain pages, and the posts and the check with the keyboard alone. Task 23
// (TC-R1-108-89): the same for the seat matrix, the changed results, the send with its results and
// the version page, also in the high-contrast theme, at 320 px and with no script.
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { displayCookies, expectNoAxeViolations, THEMES, type Theme } from '../helpers';
import {
  makeCodesOld,
  makeDrafts,
  makeSendDrafts,
  makeSentDrafts,
  openCodeNeeded,
  openConflict,
  openFolds,
  openRefused,
  openSeatsRefused,
  SIX_POSTS,
  WRONG_FIELDS,
  WRONG_SEATS,
} from './draft-pages';
import { DRAFTS, draftStaffPage, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { expectNotice, hydrated } from './master-world';

const WIDTHS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
] as const;
interface View {
  theme: Theme;
  viewport: (typeof WIDTHS)[number];
}
const viewsOf = (themes: readonly Theme[]): View[] =>
  themes.flatMap((theme) => WIDTHS.map((viewport) => ({ theme, viewport })));
const VIEWS = viewsOf(['light', 'dark']);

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
      // A part of the form that is hidden: the seats by gender of a post with no split.
      if (!control.checkVisibility()) continue;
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

async function expectGoodStructure(page: Page, width: number): Promise<void> {
  await expect(page.locator('h1')).toHaveCount(1);
  expect(await structureProblems(page)).toEqual([]);
  expect(await page.evaluate(findReflowProblems, width)).toEqual([]);
}

async function expectGoodPage(page: Page, width: number): Promise<void> {
  await expectGoodStructure(page, width);
  await expectNoAxeViolations(page);
}

async function useView(page: Page, view: View): Promise<void> {
  await page.context().addCookies(displayCookies({ theme: view.theme }));
  await page.setViewportSize(view.viewport);
}

// The light theme is the page with no attribute.
async function expectTheme(page: Page, theme: Theme): Promise<void> {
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

async function expectPages(
  page: Page,
  pages: readonly Shown[],
  views: readonly View[] = VIEWS,
): Promise<void> {
  for (const view of views) {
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

// ---- The seat matrix, the changed results, the send and the version page (TC-R1-108-89). ----

// Each result has its own box with the ID of the candidate, and the error is at the reason.
async function expectResults(page: Page): Promise<void> {
  await expect(page.getByRole('checkbox')).toHaveCount(150);
  await expect(field(page, 'accept-reason')).toHaveAttribute('aria-invalid', 'true');
  await expect(errorList(page)).toBeFocused();
}

// The tables with an error are open. The error of a cell is at its input, that of a post at the post.
async function expectWrongSeats(page: Page): Promise<void> {
  const links = errorList(page).getByRole('link');
  await expect(links).toHaveCount(WRONG_SEATS.length);
  for (const [index, id] of WRONG_SEATS.entries()) {
    await expect(links.nth(index)).toHaveAttribute('href', `#${id}`);
    await expect(field(page, `${id}-error`)).toBeVisible();
    // The text is not a column of single words below a short field.
    const box = await field(page, `${id}-error`).boundingBox();
    expect(box?.width, `the width of ${id}-error`).toBeGreaterThanOrEqual(160);
  }
  await expect(page.locator('main details[open]')).toHaveCount(2);
  await openFolds(page);
}

test('TC-R1-108-89 the matrix, the results and the send have no axe violation, no sideways scroll and a visible label for each input, in 3 themes', async ({
  browser,
  world,
}) => {
  test.setTimeout(600_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const { good } = await makeDrafts(page, drafts);
    const { matrix, results, send } = await makeSendDrafts(page, drafts);
    await expectPages(
      page,
      [
        { path: '/seat-matrix', heading: 'Seat matrix', text: 'kp_six_2027' },
        {
          path: `${matrix}/seat-matrix`,
          heading: 'Seat matrix',
          text: SIX_POSTS[5]?.nameEn ?? '',
          also: openFolds,
        },
        {
          path: `${matrix}/seat-matrix?check=1&rows=3`,
          heading: 'Seat matrix',
          text: 'Kind 3',
          also: expectWrongSeats,
        },
        { path: `${good}/seat-matrix`, heading: 'Seat matrix', text: 'Lady Sub-Inspector' },
        {
          path: `${results}/results?error=reason_required`,
          heading: 'Changed results',
          text: 'Accept a result only when the new result is correct.',
          also: expectResults,
        },
        {
          path: `${send}/results`,
          heading: 'Changed results',
          text: 'There is nothing to accept.',
        },
        {
          path: `${send}/send?error=reason_required`,
          heading: 'Send the draft',
          text: 'An operator must make the database of the drive first',
          also: async () => {
            await expect(field(page, 'send-reason')).toHaveAttribute('aria-invalid', 'true');
          },
        },
        {
          path: `${results}/send`,
          heading: 'Send the draft',
          text: 'You can send the draft after the check passed.',
        },
      ],
      viewsOf(THEMES),
    );

    // The plain pages have no theme.
    await makeCodesOld();
    for (const viewport of WIDTHS) {
      await page.setViewportSize(viewport);
      await openSeatsRefused(page, matrix);
      await expectGoodPage(page, viewport.width);
      await openCodeNeeded(page, send);
      await expectGoodPage(page, viewport.width);
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-89 (states) the states of a send and the version page of a draft, in 3 themes', async ({
  browser,
  world,
}) => {
  test.setTimeout(600_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const sa2 = await draftStaffPage(browser, world, 'SA2');
  const sa3 = await draftStaffPage(browser, world, 'SA3');
  try {
    const paths = await makeSentDrafts([sa1, sa2, sa3], drafts);
    const views = viewsOf(THEMES);
    const pages: Shown[] = [
      {
        path: `${paths.queued}?notice=send-saved`,
        heading: 'Draft of kp_wait_2027',
        text: 'The draft waits for the record',
      },
      {
        path: `${paths.queued}/send`,
        heading: 'Send the draft',
        text: 'This draft is not open. You cannot send it.',
      },
      {
        path: paths.refused,
        heading: 'Draft of kp_new_2027',
        text: 'The drive has no database.',
      },
      {
        path: paths.recorded,
        heading: 'Draft of kp_rec_2027',
        text: 'The draft is recorded',
      },
      {
        path: paths.changedVersion,
        heading: 'Version 3',
        text: 'Another super admin account is necessary.',
      },
      {
        path: paths.oldSourceVersion,
        heading: 'Version 4',
        text: 'It does not contain the changes of versions 2 to 3.',
      },
    ];
    await expectPages(sa2, pages, views);
    await sa2.setViewportSize({ width: 320, height: 640 });
    for (const { path } of pages) {
      await sa2.goto(path);
      expect.soft(await sa2.evaluate(findReflowProblems, 320), path).toEqual([]);
    }
  } finally {
    for (const page of [sa1, sa2, sa3]) await page.context().close();
  }
});

test('TC-R1-108-89 (read only) the matrix, the results and the send for a PRB admin, and each page at 320 px with the text size 120', async ({
  browser,
  world,
}) => {
  test.setTimeout(300_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const page = await draftStaffPage(browser, world, 'PA1');
  try {
    const { matrix, results, send } = await makeSendDrafts(sa1, drafts);
    await expectPages(
      page,
      [
        {
          path: `${matrix}/seat-matrix`,
          heading: 'Seat matrix',
          text: SIX_POSTS[0]?.nameEn ?? '',
          also: openFolds,
        },
        { path: `${results}/results`, heading: 'Changed results', text: 'Test candidate' },
        { path: `${send}/send`, heading: 'Send the draft', text: 'The check passed' },
      ],
      viewsOf(['light', 'contrast']),
    );
    await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);

    await sa1.context().addCookies(displayCookies({ size: '120' }));
    await sa1.setViewportSize({ width: 320, height: 640 });
    for (const path of [
      '/seat-matrix',
      `${matrix}/seat-matrix?check=1&rows=3`,
      `${results}/results?error=reason_required`,
      `${send}/send?error=reason_required`,
      `${results}/send`,
    ]) {
      await sa1.goto(path);
      await expect(sa1.locator('html')).toHaveAttribute('data-text-size', '120');
      await openFolds(sa1);
      expect.soft(await sa1.evaluate(findReflowProblems, 320), path).toEqual([]);
    }
  } finally {
    for (const one of [sa1, page]) await one.context().close();
  }
});

test('TC-R1-108-89 (keyboard) the matrix, 1 accept and the send with the keyboard alone, and each new state has the focus', async ({
  browser,
  world,
}) => {
  test.setTimeout(240_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1');
  try {
    const { matrix, results, send } = await makeSendDrafts(page, drafts);
    const type = async (id: string, text: string): Promise<void> => {
      await tabTo(page, id);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(text);
    };

    // The folded table of the last post, its wrong seats, and Enter in a field.
    await page.goto(`${matrix}/seat-matrix`);
    await expect(page.locator('main details[open]')).toHaveCount(0);
    await tabTo(page, 'seat-5');
    await page.keyboard.press('Enter');
    await type('seat-5-0-seats', '20');
    await type('seat-5-0-g-M', '11');
    await page.keyboard.press('Enter');
    await expectNotice(page, 'The seat matrix is saved.');
    // The link of the last error opens its table and goes to its field.
    await expect(errorList(page).getByRole('link')).toHaveCount(2);
    await tabTo(
      page,
      'Post con, ST: seats of Ex-servicemen – The seats of this kind are more than the 20 seats of the category.',
    );
    await page.keyboard.press('Enter');
    await expect(field(page, 'seat-0-2-h-0')).toBeFocused();

    // 1 result.
    await page.goto(`${results}/results`);
    await hydrated(page, 'Accept the selected results');
    await tabTo(page, 'Go to the reason and the buttons');
    // The box of the table can scroll, so it is a stop of its own.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('region', { name: 'Changed results' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('checkbox').first()).toBeFocused();
    expect((await focused(page)).ring).toBe(true);
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(field(page, 'accept')).toBeFocused();
    await type('accept-reason', 'Order 12/2026');
    await tabTo(page, 'Accept the selected results');
    await page.keyboard.press('Enter');
    await expectNotice(page, 'The results are accepted.');
    await expect(page.getByRole('checkbox')).toHaveCount(149);

    // The send. An empty reason is an error with the focus.
    await page.goto(`${send}/send`);
    await hydrated(page, 'Send the draft');
    await tabTo(page, 'Send the draft');
    await page.keyboard.press('Enter');
    await expect(errorList(page)).toBeFocused();
    await type('send-reason', 'Order 12/2026');
    await tabTo(page, 'Send the draft');
    await page.keyboard.press('Enter');
    await expectNotice(page, 'The draft is sent. This page shows the result of the record.');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-89 (no script) the matrix, the accept and the send work with JavaScript off', async ({
  browser,
  world,
}) => {
  test.setTimeout(240_000);
  const drafts = draftWorld(world);
  await drafts.open();
  // Axe cannot run in a page with JavaScript off. The tests before run it on the same pages.
  // The drafts are of a page with a script; the page with none has the session of another person.
  const sa1 = await draftStaffPage(browser, world, 'SA1');
  const page = await draftStaffPage(browser, world, 'SA2', { javaScriptEnabled: false });
  const { width } = page.viewportSize() ?? { width: 0 };
  const press = (name: string) => page.getByRole('button', { name, exact: true }).first().click();
  const saved = page.getByRole('main').getByRole('status');
  try {
    const { matrix, results, send } = await makeSendDrafts(sa1, drafts);
    await page.goto(`${matrix}/seat-matrix?check=1`);
    await expectWrongSeats(page);
    await expectGoodStructure(page, width);
    await field(page, 'seat-0-2-h-0').fill('2');
    await field(page, 'seat-5-0-seats').fill('20');
    await field(page, 'seat-5-0-g-M').fill('11');
    await press('Save the seat matrix');
    await expect(saved).toHaveText('The seat matrix is saved.');
    await expect(page.getByRole('main')).toContainText(
      'The check found no error in the seat matrix.',
    );

    // No reason: the error is at the field, and the page has the choice again.
    await page.goto(`${results}/results`);
    await press('Accept all 150 results');
    await expect(field(page, 'accept-reason')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveTitle(/^Error: /);
    await expectGoodStructure(page, width);
    await page.getByRole('checkbox').first().check();
    await field(page, 'accept-reason').fill('Order 12/2026');
    await press('Accept the selected results');
    await expect(saved).toHaveText('The results are accepted.');
    await expect(page.getByRole('checkbox')).toHaveCount(149);

    await page.goto(`${send}/send`);
    await expectGoodStructure(page, width);
    await field(page, 'send-reason').fill('Order 12/2026');
    await press('Send the draft');
    await expect(saved).toHaveText('The draft is sent. This page shows the result of the record.');
    await expectGoodStructure(page, width);
  } finally {
    for (const one of [sa1, page]) await one.context().close();
  }
});
