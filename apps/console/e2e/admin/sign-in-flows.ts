// The sign-in steps of the login-limit tests of the console (R1-46, R1-70).
import { expect, type Page, type Request, type Response } from '@playwright/test';
import { SECOND_FACTOR, SESSION } from './world';

function isPost(path: string): (item: Request | Response) => boolean {
  return (item) => {
    const req = 'request' in item ? item.request() : item;
    return new URL(req.url()).pathname === path && req.method() === 'POST';
  };
}

/**
 * Does the action (type the values and select the button) until the page sends POST `path`, and
 * gives its answer. A click before the hydration does not send that request, so the action is
 * repeated (as TC-R1-58-43). The action is never repeated after the request went: a second
 * request would count a second try. Each step has a short limit, so a page that has left the form
 * (after the request) never blocks the loop.
 */
export async function submitUntilSent(
  page: Page,
  path: string,
  action: () => Promise<void>,
): Promise<Response> {
  const answer = page.waitForResponse(isPost(path));
  let sent = false;
  const onRequest = (req: Request): void => {
    if (isPost(path)(req)) sent = true;
  };
  page.on('request', onRequest);
  try {
    await expect(async () => {
      if (!sent) {
        await action();
        // The request of a hydrated form goes at once; wait a little for it before a new try.
        await page.waitForRequest(isPost(path), { timeout: 1_000 }).catch(() => undefined);
      }
      expect(sent).toBe(true);
    }).toPass({ timeout: 15_000 });
  } finally {
    page.off('request', onRequest);
  }
  return answer;
}

// Types the values and selects Sign in. Gives the status and the Retry-After of the answer of
// POST /admin/v1/session.
export async function signIn(
  page: Page,
  email: string,
  password: string,
): Promise<{ status: number; retryAfter: string | undefined }> {
  const res = await submitUntilSent(page, SESSION, async () => {
    const limit = { timeout: 2_000 };
    await page.getByLabel('E-mail address').fill(email, limit);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password, limit);
    await page.getByRole('button', { name: 'Sign in' }).click(limit);
  });
  return { status: res.status(), retryAfter: res.headers()['retry-after'] };
}

// Types the code on /sign-in/code and selects Continue. Gives the status of the answer of
// POST /admin/v1/session/second-factor.
export async function enterCode(page: Page, code: string): Promise<number> {
  await expect(page).toHaveURL(/\/sign-in\/code(\?|$)/);
  const res = await submitUntilSent(page, SECOND_FACTOR, async () => {
    const limit = { timeout: 2_000 };
    await page.getByRole('textbox', { name: 'Code', exact: true }).fill(code, limit);
    await page.getByRole('button', { name: 'Continue' }).click(limit);
  });
  return res.status();
}
