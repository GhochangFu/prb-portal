// The sign-in steps of the login-limit tests of the console (R1-46, R1-70).
import { expect, type Page } from '@playwright/test';
import { SESSION } from './world';

// Types the values and selects Sign in. Gives the status and the Retry-After of the answer of
// POST /admin/v1/session. A click before the hydration does not send that request: the values are
// typed and the click is repeated until the request goes (as TC-R1-58-43).
export async function signIn(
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
