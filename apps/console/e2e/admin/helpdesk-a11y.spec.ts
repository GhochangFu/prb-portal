// Accessibility of the helpdesk pages (R1-25 Task 11): axe in each theme and width on each page and
// state of the row TC-R1-25-79, and no cut-off content at 320 px with 120 % text (-82). Each test
// starts with hd.reset() and ends with it too (helpdesk-world.ts).
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { displayCookies, expectNoAxeViolations, THEMES, V1280, V320 } from '../helpers';
import { expect, test } from './fixtures';
import {
  fillSearch,
  openDetail,
  resultTable,
  search,
  searchButton,
  signedIn,
  transitionsDone,
} from './helpdesk-pages';
import { LONG, helpdeskWorld, type HIds, type HelpdeskE2e } from './helpdesk-world';
import type { World } from './world';

const DISPLAY_COOKIES = ['prb_theme', 'prb_text_size'];

test.afterEach(async ({ world }) => {
  await helpdeskWorld(world).reset();
});

// HW with the part of the detail: the profiles, the file rows and the configuration of kpsi26.
async function detailWorld(world: World): Promise<{ hd: HelpdeskE2e; ids: HIds }> {
  const hd = helpdeskWorld(world);
  await hd.reset();
  const ids = await hd.hw();
  await hd.profiles(ids);
  await hd.files(ids);
  await hd.kpsi26Config();
  return { hd, ids };
}

function main(page: Page) {
  return page.getByRole('main');
}

test('TC-R1-25-79 axe gives 0 violations on each helpdesk page in each theme and width', async ({
  browser,
  world,
}) => {
  // 9 pages and states in 3 themes and 2 widths: 54 runs of axe.
  test.setTimeout(600_000);
  const { hd, ids } = await detailWorld(world);
  await hd.priya(21);
  await hd.closedDrive(ids);
  const page = await signedIn(browser, world, 'SA1');
  // Each state: how the page gets it, and a text that shows when it is there.
  const states: readonly [string, () => Promise<void>][] = [
    [
      'the empty form',
      async () => {
        await page.goto('/helpdesk');
        await expect(searchButton(page)).toBeVisible();
      },
    ],
    [
      'the results of TC-R1-25-68',
      async () => {
        await page.goto('/helpdesk');
        await search(page, 'Mobile number', '98765 43210');
        await expect(resultTable(page).locator('caption')).toHaveText('1 candidate found');
      },
    ],
    [
      'the ErrorSummary of TC-R1-25-70',
      async () => {
        await page.goto('/helpdesk');
        await fillSearch(page, 'Name and date of birth', 'ANANYA MONDAL', '');
        await searchButton(page).click();
        await expect(
          page.getByRole('alert').filter({ hasText: 'There is a problem' }),
        ).toBeFocused();
      },
    ],
    [
      'the empty state',
      async () => {
        await page.goto('/helpdesk');
        await search(page, 'E-mail address', 'nobody@example.com');
        await expect(main(page).getByRole('heading', { name: 'No candidate found' })).toBeVisible();
      },
    ],
    [
      'the notice of TC-R1-25-72',
      async () => {
        await page.goto('/helpdesk');
        await search(page, 'Name and date of birth', 'PRIYA DAS', '2000-01-01');
        await expect(main(page).getByText(/^More than 20 candidates match/)).toBeVisible();
      },
    ],
    [
      'the detail of H1',
      async () => {
        await page.goto('/helpdesk');
        await search(page, 'Mobile number', '9876543210');
        await openDetail(page, 'WBPRB26R0000001', ids.H1);
        await expect(main(page).getByRole('link', { name: 'Open the photo' })).toBeVisible();
      },
    ],
    [
      'the detail of H3',
      async () => {
        await page.goto(`/helpdesk/candidates/${ids.H3}`);
        await expect(main(page).getByText('Cannot be read', { exact: true })).toBeVisible();
      },
    ],
    [
      'the search error of TC-R1-25-77 (a)',
      async () => {
        await page.goto('/helpdesk');
        await hd.auditInsert(false);
        try {
          await fillSearch(page, 'Mobile number', '9876543210');
          await searchButton(page).click();
          await expect(
            main(page).getByText('The search cannot be done now. Try again later.'),
          ).toBeVisible();
        } finally {
          await hd.auditInsert(true);
        }
      },
    ],
    [
      'the closed drive of TC-R1-25-77 (b)',
      async () => {
        await page.goto(`/helpdesk/candidates/${ids.H2}`);
        await expect(
          main(page).getByText('The files of drive kpc26 cannot be shown now. Try again later.'),
        ).toBeVisible();
      },
    ],
  ];
  try {
    for (const theme of THEMES) {
      for (const viewport of [V1280, V320]) {
        const context = page.context();
        for (const name of DISPLAY_COOKIES) await context.clearCookies({ name });
        await context.addCookies(displayCookies({ theme }));
        await page.setViewportSize(viewport);
        for (const [name, show] of states) {
          await test.step(`${theme} ${String(viewport.width)} ${name}`, async () => {
            await show();
            if (theme !== 'light') {
              await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            }
            await transitionsDone(page);
            await expectNoAxeViolations(page);
          });
        }
      }
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-82 nothing is cut off at 320 px with 120 % text', async ({ browser, world }) => {
  test.setTimeout(180_000);
  const { hd, ids } = await detailWorld(world);
  const long = await hd.long();
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.context().addCookies(displayCookies({ size: '120' }));
    await page.setViewportSize(V320);
    const expectReflow = async (label: string): Promise<void> => {
      await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
      expect(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        label,
      ).toBe(true);
    };
    const cases: readonly [string, string, string, string][] = [
      ['E-mail address', LONG.email, 'WBPRB26R0000007', long],
      ['Mobile number', '9876543210', 'WBPRB26R0000001', ids.H1],
    ];
    for (const [kind, value, registrationNo, id] of cases) {
      await page.goto('/helpdesk');
      await search(page, kind as Parameters<typeof search>[1], value);
      await expect(resultTable(page).locator('caption')).toHaveText('1 candidate found');
      await expectReflow(`results of ${registrationNo}`);
      await openDetail(page, registrationNo, id);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectReflow(`detail of ${registrationNo}`);
    }
    // The long values show in full (they wrap).
    await page.goto(`/helpdesk/candidates/${long}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG.name);
    await expect(main(page).getByText(LONG.email, { exact: true })).toBeVisible();
  } finally {
    await page.context().close();
  }
});
