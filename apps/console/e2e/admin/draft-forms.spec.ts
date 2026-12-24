// The forms of a configuration draft with no script (R1-108 Task 7b): the rows of the posts and the
// error of the check beside its field (TC-R1-108-48), and a refused save that keeps the typed
// values (-91).
import type { Page } from '@playwright/test';
import { DRAFTS, draftStaffPage, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';

test.beforeEach(async ({ world }) => {
  await draftWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await draftWorld(world).reset();
});

const field = (page: Page, id: string) => page.locator(`[id="${id}"]`);
const press = (page: Page, button: string) =>
  page.getByRole('button', { name: button, exact: true }).click();
const saved = (page: Page) =>
  expect(page.getByRole('main').getByRole('status')).toHaveText('The posts are saved.');

const POSTS = [
  { code: 'si', nameEn: 'Sub-Inspector', nameBn: 'সাব-ইন্সপেক্টর', total: '100' },
  { code: 'lsi', nameEn: 'Lady Sub-Inspector', nameBn: 'লেডি সাব-ইন্সপেক্টর', total: '-1' },
];

async function fillPost(page: Page, index: number, post: Record<string, string>): Promise<void> {
  for (const [name, value] of Object.entries(post)) {
    await field(page, `post-${String(index)}-${name}`).fill(value);
  }
}
async function expectPost(page: Page, index: number, post: Record<string, string>): Promise<void> {
  for (const [name, value] of Object.entries(post)) {
    await expect(field(page, `post-${String(index)}-${name}`)).toHaveValue(value);
  }
}

test('TC-R1-108-48 the posts work with no script: add, save, check and remove', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1', { javaScriptEnabled: false });
  try {
    const id = await drafts.startDraft(page, R, 'kp_cons_2027');
    await page.goto(`${DRAFTS}/${id}`);
    await press(page, 'Add a post');
    await saved(page);
    await press(page, 'Add a post');
    await saved(page);
    await expect(field(page, 'post-1-code')).toHaveValue('');
    await expect(field(page, 'post-2-code')).toHaveCount(0);

    await fillPost(page, 0, POSTS[0] ?? {});
    await fillPost(page, 1, POSTS[1] ?? {});
    await press(page, 'Save the posts');
    await saved(page);
    await expect(page).toHaveURL(new RegExp(`/${id}\\?notice=posts-saved&check=1#posts$`));
    await expectPost(page, 0, POSTS[0] ?? {});
    await expectPost(page, 1, POSTS[1] ?? {});

    await page.getByRole('link', { name: /^Check the draft/ }).click();
    const total = field(page, 'post-1-total');
    await expect(total).toHaveAttribute('aria-invalid', 'true');
    await expect(field(page, 'post-1-total-error')).toHaveText(
      'Enter a whole number from 0 to 1000000.',
    );
    await expect(field(page, 'post-0-total')).not.toHaveAttribute('aria-invalid');
    const alert = page.getByRole('main').getByRole('alert');
    await alert.getByRole('link', { name: /^Post 2: total/ }).click();
    await expect(page).toHaveURL(/#post-1-total$/);

    // A typed value stays at "Add a post" and at "Remove". Enter in a field saves.
    await field(page, 'post-0-nameEn').fill('Sub-Inspector (UB)');
    await press(page, 'Add a post');
    await expect(field(page, 'post-0-nameEn')).toHaveValue('Sub-Inspector (UB)');
    await field(page, 'post-2-code').fill('wsi');
    await field(page, 'post-2-code').press('Enter');
    await saved(page);
    await expect(field(page, 'post-2-code')).toHaveValue('wsi');

    await press(page, 'Remove post 1');
    await saved(page);
    await expectPost(page, 0, POSTS[1] ?? {});
    await expect(field(page, 'post-1-code')).toHaveValue('wsi');
    await expect(field(page, 'post-2-code')).toHaveCount(0);
    await expect(field(page, 'post-0-total')).toHaveAttribute('aria-invalid', 'true');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-108-91 a refused save shows each typed value and changes nothing', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const drafts = draftWorld(world);
  await drafts.open();
  const page = await draftStaffPage(browser, world, 'SA1', { javaScriptEnabled: false });
  try {
    const id = await drafts.startDraft(page, R, 'kp_cons_2027');
    await page.goto(`${DRAFTS}/${id}`);
    await press(page, 'Add a post');
    await press(page, 'Add a post');
    await fillPost(page, 0, POSTS[0] ?? {});
    await fillPost(page, 1, { ...POSTS[1], total: 'abc' });
    const answer = page.waitForResponse((response) => response.request().method() === 'POST');
    await press(page, 'Save the posts');
    expect((await answer).status()).toBe(422);
    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The values are not saved');
    await expect(main.getByRole('listitem')).toHaveText([/^Post 2: total: Enter a number/]);
    for (const text of ['si', 'Sub-Inspector', 'সাব-ইন্সপেক্টর', '100', 'lsi', 'abc']) {
      await expect(main.getByRole('cell', { name: text, exact: true })).toHaveCount(1);
    }
    await page.getByRole('link', { name: 'Go back to the draft', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${DRAFTS}/${id}#posts$`));
    await expectPost(page, 0, { code: '', nameEn: '', nameBn: '', total: '' });
    await expectPost(page, 1, { code: '', nameEn: '', nameBn: '', total: '' });
  } finally {
    await page.context().close();
  }
});
