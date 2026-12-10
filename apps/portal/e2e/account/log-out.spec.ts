// The log-out page (R1-44 Task 8, planner decision P4): the header link opens /log-out, and only
// the button on that page ends the session. A GET of /log-out never ends a session.
import { A1, ORIGIN } from '../profile/world';
import { record } from './recorder';
import { expect, test } from './support';

const SESSION = '/candidate/v1/session';
const SESSION_COOKIE = '__Host-prb_session';

function isSessionDelete(method: string, url: string): boolean {
  return method === 'DELETE' && new URL(url).pathname === SESSION;
}

test.describe('the log-out page', () => {
  test('TC-R1-44-49 the log-out ends the session and clears the cookie', async ({
    page,
    context,
    world,
    playwright,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const token = (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
    expect(token).toBeDefined();
    const rec = record(context);
    await page.goto('/profile');
    await page.getByRole('banner').getByRole('link', { name: 'Log out' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/log-out`);
    await page.getByRole('main').getByRole('button', { name: 'Log out' }).click();

    await expect(page).toHaveURL(`${ORIGIN}/log-in?notice=logged-out`);
    await expect(page.getByRole('main').getByRole('status')).toHaveText('You are logged out.');
    const deletes = rec.requests.filter((req) => isSessionDelete(req.method, req.url));
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.headers.origin).toBe(ORIGIN);
    const answer = rec.answers.find(
      (res) => new URL(res.url).pathname === SESSION && res.status === 204,
    );
    expect(answer?.headers['set-cookie']).toMatch(
      new RegExp(`${SESSION_COOKIE}=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)`, 'i'),
    );
    expect((await context.cookies()).some((cookie) => cookie.name === SESSION_COOKIE)).toBe(false);

    await page.goBack();
    await expect(page).toHaveURL(/\/log-in/);
    await expect(page.getByText('ANANYA MONDAL')).toHaveCount(0);
    await page.reload();
    await expect(page).toHaveURL(/\/log-in/);
    await expect(page.locator('#login')).toBeVisible();
    await expect(page.getByText('ANANYA MONDAL')).toHaveCount(0);

    const other = await playwright.request.newContext({
      baseURL: ORIGIN,
      extraHTTPHeaders: { cookie: `${SESSION_COOKIE}=${token?.value ?? ''}` },
    });
    expect((await other.get('/candidate/v1/account')).status()).toBe(401);
    await other.dispose();
  });

  test('TC-R1-44-50 a GET of /log-out does not end the session', async ({
    page,
    context,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const rec = record(context);
    await page.goto('/profile');
    // (a) The pointer on the header link for 2 s (a prefetch of Next.js).
    await page.getByRole('banner').getByRole('link', { name: 'Log out' }).hover();
    await page.waitForTimeout(2000);
    // (b) A GET from another site.
    const answer = await page.request.get('/log-out', {
      headers: { referer: 'https://evil.example/' },
    });
    expect(answer.status()).toBe(200);
    expect(rec.requests.filter((req) => isSessionDelete(req.method, req.url))).toEqual([]);
    // (c) The session still works.
    await page.goto('/profile');
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByText('ANANYA MONDAL').first()).toBeVisible();
    await page.getByRole('banner').getByRole('link', { name: 'Log out' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/log-out`);
    await expect(page.getByRole('main').getByRole('button', { name: 'Log out' })).toBeVisible();
    expect(rec.requests.filter((req) => isSessionDelete(req.method, req.url))).toEqual([]);
    expect((await page.request.get('/candidate/v1/account')).status()).toBe(200);
  });

  test('R1-44 guard: /log-out with no session goes to the log-in page', async ({ page }) => {
    await page.goto('/log-out');
    await expect(page).toHaveURL(`${ORIGIN}/log-in`);
    await expect(page.locator('#login')).toBeVisible();
    await page.goto('/bn/log-out');
    await expect(page).toHaveURL(`${ORIGIN}/bn/log-in`);
  });
});
