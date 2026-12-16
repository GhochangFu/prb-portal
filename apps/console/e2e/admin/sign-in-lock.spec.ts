// The wait of the login limit on the sign-in page of the console (R1-46): after 5 wrong passwords
// from 1 IP address, the right password waits too, with the R1-24 text of a 429. The test starts M
// with 2 trusted hops (TRUST_PROXY_HOPS=2), so that the X-Forwarded-For header of the browser
// context is the entry of the first trusted proxy (the CDN of design §16.1); the fixture `world`
// starts M again with the default settings before the next test (control.reset()).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { PENDING_COOKIE, SESSION } from './world';

const IP = '203.0.113.7';
const CREDENTIALS = 'The e-mail address or the password is not correct.';
const WAIT = 'Too many tries. Try again after 1 minute.';

// Types the values and selects Sign in. Gives the status and the Retry-After of the answer of
// POST /admin/v1/session. A click before the hydration does not send that request: the values are
// typed and the click is repeated until the request goes (as TC-R1-58-43).
async function signIn(
  page: Page,
  email: string,
  password: string,
): Promise<{ status: number; retryAfter: string | undefined }> {
  const answer = page.waitForResponse(
    (res) => new URL(res.url()).pathname === SESSION && res.request().method() === 'POST',
  );
  let sent = false;
  void answer.then(() => {
    sent = true;
  });
  await expect(async () => {
    if (!sent) {
      await page.getByLabel('E-mail address').fill(email);
      await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
    }
    expect(sent).toBe(true);
  }).toPass({ timeout: 15_000 });
  const res = await answer;
  return { status: res.status(), retryAfter: res.headers()['retry-after'] };
}

test('TC-R1-46-63 the sign-in page shows the wait after 5 wrong passwords', async ({
  browser,
  world,
  control,
}) => {
  const sa1 = await world.seed('SA1');
  await control.mStart({ TRUST_PROXY_HOPS: '2' });
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    extraHTTPHeaders: { 'x-forwarded-for': IP },
  });
  try {
    const page = await context.newPage();
    const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
    for (let n = 0; n < 5; n += 1) {
      await page.goto('/sign-in');
      expect((await signIn(page, sa1.email, 'wrong-password-123')).status).toBe(401);
      await expect(summary).toContainText(CREDENTIALS);
    }
    await page.goto('/sign-in');
    const last = await signIn(page, sa1.email, sa1.password);
    expect(last.status).toBe(429);
    const seconds = Number(last.retryAfter);
    expect(seconds).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThanOrEqual(60);
    await expect(summary).toContainText(WAIT);
    await expect(page).toHaveURL(/\/sign-in(\?|$)/);
    const body = await page.locator('body').innerText();
    expect(body).not.toContain(IP);
    expect(body).not.toContain(sa1.email);
    for (const word of ['locked', 'password is correct']) {
      expect(body.toLowerCase()).not.toContain(word);
    }
    // The lead of the page has the word "account" ("Sign in with your staff account."): the
    // message has none.
    expect((await summary.innerText()).toLowerCase()).not.toContain('account');
    expect((await context.cookies()).some((cookie) => cookie.name === PENDING_COOKIE)).toBe(false);
  } finally {
    await context.close();
  }
});
