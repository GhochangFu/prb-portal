// The search in the notices of the home page (R1-97 Task A9), and the page with no JavaScript.
import { ORIGIN } from '../world';
import { C2, expect, panels, test } from './home-world';
import { publishCopies, T_COPIES } from './drive-copies';

// R1-132: 1 notice for each drive. The search starts at 4 notices, so the test has 4 drives of 2020.
const ALPHA = ['Applications are open: Alpha drive 1', 'Applications are open: Alpha drive 2'];

test('TC-R1-97-33 search, no match, clear', async ({ page, drives }) => {
  await publishCopies([
    { code: 't_notice_1', names: { en: 'Alpha drive 1', bn: 'পরীক্ষামূলক নিয়োগ ক ১' } },
    { code: 't_notice_2', names: { en: 'Alpha drive 2', bn: 'পরীক্ষামূলক নিয়োগ ক ২' } },
    { code: 't_notice_3', names: { en: 'Beta drive 1', bn: 'পরীক্ষামূলক নিয়োগ খ ১' } },
    { code: 't_notice_4', names: { en: 'Beta drive 2', bn: 'পরীক্ষামূলক নিয়োগ খ ২' } },
  ]);
  await drives.setClock(T_COPIES);
  await page.goto('/');
  const notices = page.locator('.rb-home-notice:visible');
  const box = page.getByLabel('Search in the notices');
  const status = page.locator('.rb-home-notices').getByRole('status');
  await expect(box).toBeVisible();
  await expect(notices).toHaveCount(4);
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await box.pressSequentially(' alpha');
  await expect(notices.getByRole('link')).toHaveText(ALPHA);
  await expect(status).toHaveText('2 notices');

  await box.fill('zzz');
  await expect(notices).toHaveCount(0);
  await expect(status).toHaveText('No notice has "zzz".');
  // No empty row: the search part has no line below it, and the card has 1 colour.
  const card = await page.locator('.rb-home-notices').evaluate((notices) => {
    const search = getComputedStyle(notices.querySelector('.rb-home-search') ?? notices);
    return {
      line: search.borderBottomWidth,
      same: search.backgroundColor === getComputedStyle(notices).backgroundColor,
    };
  });
  expect(card).toEqual({ line: '0px', same: true });

  await page.getByRole('button', { name: 'Clear the search' }).click();
  await expect(notices).toHaveCount(4);
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
  await expect(status).toHaveText('');

  await box.pressSequentially('zzz');
  await expect(notices).toHaveCount(0);
  await box.press('Escape');
  await expect(notices).toHaveCount(4);
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();

  // TC-R1-97-35: a long value causes no side scroll.
  await page.setViewportSize({ width: 320, height: 800 });
  await box.fill('z'.repeat(500));
  await expect(status).toContainText('zzz');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  expect(requests).toEqual([]);
  expect(page.url()).toBe(`${ORIGIN}/`);
});

test('TC-R1-97-36 no JavaScript', async ({ browser, drives }) => {
  await drives.setClock(C2);
  const context = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled: false });
  const page = await context.newPage();
  for (const base of ['', '/bn']) {
    await page.goto(base === '' ? '/' : base);
    await expect(page.locator('.rb-home-hero h1')).toBeVisible();
    await expect(page.locator('.rb-home-hero-actions a')).toHaveCount(2);
    await expect(panels(page)).toHaveCount(2);
    await expect(page.locator('ol.rb-home-steps > li:visible')).toHaveCount(4);
    await expect(page.locator('.rb-home-ready li:visible')).toHaveCount(2);
    const links = page.locator('.rb-home-notice:visible a');
    await expect(links).toHaveCount(2);
    for (const link of await links.all())
      await expect(link).toHaveAttribute('href', new RegExp(`^${base}/drives/wbp_(si|cons)_2024$`));
    await expect(page.locator('.rb-home-search:visible')).toHaveCount(0);
    await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);

    // R1-103: a visitor goes from the notice to the advertisement, with no log-in.
    await links.first().click();
    await expect(page).toHaveURL(new RegExp(`${base}/drives/wbp_(si|cons)_2024$`));
  }
  await context.close();
});
