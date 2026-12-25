import { expect, test } from '@playwright/test';
import { t } from '@prb/ui';
import { BASE_URL } from './helpers';
import { HOME_LOOK } from './home-look';
import { expectLook } from './look';

test('TC-R1-01-35 the home page loads with the security headers and no CSP error', async ({
  page,
}) => {
  const cspMessages: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) cspMessages.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveTitle('WBPRB Recruitment Portal');

  const headers = res?.headers() ?? {};
  expect(headers['content-security-policy']).toBeTruthy();
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('same-origin');
  expect(headers['x-powered-by']).toBeUndefined();
  expect(cspMessages).toEqual([]);
  expect(pageErrors).toEqual([]);
});

// The tests of the project `chromium` have no API: the page shows its state with no drive data.
test('TC-R1-97-42 LOOK(home) with no API', async ({ browser }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/`);
  await expect(page.locator('.rb-home-board')).toHaveText(t('en', 'home.open.unavailable'));
  await page.close();
  await expectLook(context, { ...HOME_LOOK, origin: BASE_URL }, 'no API');
  await context.close();
});

test('TC-R1-97-42 the footer has the date of the change of the home page', async ({ page }) => {
  for (const [path, text] of [
    ['/', 'Last updated 24 December 2026'],
    ['/bn', 'শেষ হালনাগাদ ২৪ ডিসেম্বর ২০২৬'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('contentinfo')).toContainText(text);
  }
});
