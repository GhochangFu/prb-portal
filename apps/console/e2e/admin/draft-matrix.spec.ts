// The page of the seat matrix of a configuration draft (R1-108 Task 19), in Chromium: the folded
// tables of more than 5 posts (TC-R1-108-64) and the menu item "Seat matrix" (-88).
import type { Page } from '@playwright/test';
import { saveByApi } from './draft-pages';
import { DRAFTS, draftStaffPage, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { navLinks, tableOf } from './pages';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const field = (page: Page, id: string) => page.locator(`[id="${id}"]`);
const nameOf = (index: number): string => `Post number ${String(index)}`;
const CATEGORIES = 6;

// `count` posts with a total of 6 each.
const postsOf = (count: number): object[] =>
  Array.from({ length: count }, (_, index) => ({
    from: null,
    code: `post_${String(index)}`,
    nameEn: nameOf(index),
    nameBn: 'পদ',
    total: CATEGORIES,
  }));

// 1 seat in each category of each post.
async function fillSeats(page: Page, count: number): Promise<void> {
  for (let post = 0; post < count; post += 1) {
    for (let cell = 0; cell < CATEGORIES; cell += 1) {
      await field(page, `seat-${String(post)}-${String(cell)}-seats`).fill('1');
    }
  }
}

for (const javaScriptEnabled of [true, false]) {
  const script = javaScriptEnabled ? 'with' : 'with no';
  test(`TC-R1-108-64 5 posts are open and 6 are folded, ${script} script`, async ({
    browser,
    world,
  }) => {
    test.setTimeout(180_000);
    const drafts = draftWorld(world);
    await drafts.open();
    const page = await draftStaffPage(browser, world, 'SA1', { javaScriptEnabled });
    const save = page.getByRole('button', { name: 'Save the seat matrix', exact: true }).last();
    const saved = page.getByRole('main').getByRole('status');
    try {
      const five = `${DRAFTS}/${await drafts.startDraft(page, R, 'kp_five_2027')}`;
      await saveByApi(page, five, { revision: 1, part: 'posts', posts: postsOf(5) });
      await page.goto(five);
      await page
        .getByRole('link', { name: /seat matrix/i })
        .first()
        .click();
      await expect(page).toHaveURL(/\/seat-matrix/);
      await expect(page.locator('details')).toHaveCount(0);
      for (let post = 0; post < 5; post += 1) {
        await expect(tableOf(page, `Seats of ${nameOf(post)} by category`)).toBeVisible();
      }

      const six = `${DRAFTS}/${await drafts.startDraft(page, R, 'kp_six_2027')}`;
      await saveByApi(page, six, { revision: 1, part: 'posts', posts: postsOf(6) });
      await page.goto(`${six}/seat-matrix`);
      const folds = page.locator('details');
      await expect(folds).toHaveCount(6);
      for (let post = 0; post < 6; post += 1) {
        const summary = folds.nth(post).locator('summary');
        await expect(summary).toContainText(nameOf(post));
        await expect(summary).toContainText(`total ${String(CATEGORIES)}`);
        await expect(field(page, `seat-${String(post)}-0-seats`)).toBeHidden();
        // The keyboard opens the table.
        await summary.focus();
        await page.keyboard.press('Enter');
        await expect(field(page, `seat-${String(post)}-0-seats`)).toBeVisible();
      }

      // 1 seat too many in the 6th post.
      await fillSeats(page, 6);
      await field(page, 'seat-5-0-seats').fill('2');
      await save.click();
      await expect(saved).toHaveText('The seat matrix is saved.');
      await expect(page).toHaveURL(/notice=seat-matrix-saved&check=1#seat-matrix$/);
      await expect(field(page, 'seat-4-0-seats')).toBeHidden();
      await expect(field(page, 'seat-5-0-seats')).toHaveValue('2');
      await expect(field(page, 'seat-5-0-seats')).toBeVisible();
      await expect(field(page, 'seat-5-error')).toContainText('7 seats');
      const alert = page.getByRole('main').getByRole('alert');
      await alert.getByRole('link', { name: /^Post post_5/ }).click();
      await expect(field(page, 'seat-5')).toBeFocused();

      await field(page, 'seat-5-0-seats').fill('1');
      await save.click();
      await expect(page.getByText('The check found no error in the seat matrix.')).toBeVisible();
      await expect(field(page, 'seat-5-error')).toHaveCount(0);
    } finally {
      await page.context().close();
    }
  });
}

test('TC-R1-108-88 only a super admin has the menu item "Seat matrix" and its page', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const admin = await draftStaffPage(browser, world, 'SA1');
  try {
    await drafts.startDraft(admin, R, 'kp_cons_2027');
    await admin.goto('/drives');
    await navLinks(admin).filter({ hasText: 'Seat matrix' }).click();
    await expect(admin).toHaveURL(/\/seat-matrix$/);
    await expect(admin.getByRole('heading', { level: 1 })).toHaveText('Seat matrix');
    await expect(admin.getByRole('main').getByRole('link', { name: 'kp_cons_2027' })).toBeVisible();
  } finally {
    await admin.context().close();
  }
  const user = await draftStaffPage(browser, world, 'PU1');
  try {
    await expect(navLinks(user).filter({ hasText: 'Seat matrix' })).toHaveCount(0);
    const answer = await user.goto('/seat-matrix');
    expect(answer?.status()).toBe(403);
    await expect(user.getByRole('heading', { level: 1 })).toHaveText(
      'You do not have access to this page',
    );
  } finally {
    await user.context().close();
  }
});
