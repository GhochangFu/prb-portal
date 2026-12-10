import { expect, test } from '@playwright/test';

test('TC-R1-01-35 the home page loads with the security headers and no CSP error', async ({
  page,
}) => {
  const cspMessages: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) cspMessages.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const res = await page.goto('/sign-in');
  expect(res?.status()).toBe(200);
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveTitle('WBPRB Admin Console');

  const headers = res?.headers() ?? {};
  expect(headers['content-security-policy']).toBeTruthy();
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('same-origin');
  expect(headers['x-powered-by']).toBeUndefined();
  expect(cspMessages).toEqual([]);
  expect(pageErrors).toEqual([]);
});
