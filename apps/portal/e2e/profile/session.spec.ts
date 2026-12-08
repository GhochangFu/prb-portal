// The session of the browser through the proxy, and the profile page with no session (TC-R1-12-72).
import { A1, ORIGIN } from './world';
import { expect, test } from './fixtures';

const LOG_IN_URL = '/log-in?returnTo=%2Fprofile';
// The texts of the profile of A1 that the answers must not have.
const A1_TEXTS = ['ANANYA', 'SUBRATA', '9876500001', '2346'];

test.describe('the session of the profile pages', () => {
  test('R1-12 base: the session cookie of C works through the proxy', async ({
    page,
    context,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const cookies = await context.cookies();
    const session = cookies.find((cookie) => cookie.name === '__Host-prb_session');
    expect(session?.secure).toBe(true);
    expect(session?.httpOnly).toBe(true);
    const res = await page.request.get('/candidate/v1/profile');
    expect(res.status()).toBe(200);
  });

  test('TC-R1-12-72 a page with no session goes to the log-in page and is never kept', async ({
    page,
    playwright,
    world,
  }) => {
    // FULL(A1), made in another request context: the browser context has no cookie.
    await world.seedAccount(A1);
    const setup = await playwright.request.newContext({ baseURL: ORIGIN });
    await world.logIn({ request: setup }, A1);
    await world.api({ request: setup }).full();
    await setup.dispose();

    // (a) No session.
    const answers: { url: string; status: number; location: string | undefined }[] = [];
    page.on('response', (response) => {
      answers.push({
        url: response.url(),
        status: response.status(),
        location: response.headers().location,
      });
    });
    await page.goto('/profile');
    const first = answers[0];
    expect(first?.url).toBe(`${ORIGIN}/profile`);
    expect([302, 303, 307, 308]).toContain(first?.status);
    expect(first?.location).toBe(LOG_IN_URL);
    const firstBody = await page.request.get('/profile', { maxRedirects: 0 });
    expect(firstBody.status()).toBe(first?.status);
    const bodyText = await firstBody.text();
    const finalText = await page.content();
    for (const text of A1_TEXTS) {
      expect(bodyText, text).not.toContain(text);
      expect(finalText, text).not.toContain(text);
    }
    expect(page.url()).toBe(`${ORIGIN}${LOG_IN_URL}`);

    // (b) With a session, then after the log out.
    await world.logIn(page, A1);
    const profile = await page.goto('/profile');
    expect(profile?.status()).toBe(200);
    expect(profile?.headers()['cache-control']).toContain('no-store');
    await expect(page.getByText('ANANYA MONDAL').first()).toBeVisible();
    await page.goto('/');
    const out = await page.request.delete('/candidate/v1/session', {
      headers: { origin: ORIGIN },
    });
    expect(out.status()).toBeLessThan(300);
    // goBack can return before the redirect of the server: wait for the URL of the log-in page.
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}${LOG_IN_URL}`);
    expect(await page.content()).not.toContain('ANANYA MONDAL');
    await page.reload();
    await expect(page).toHaveURL(`${ORIGIN}${LOG_IN_URL}`);
    expect(await page.content()).not.toContain('ANANYA MONDAL');
  });
});
