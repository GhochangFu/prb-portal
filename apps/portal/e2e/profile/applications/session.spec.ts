// The page "My applications" with no session (R1-23, design 16): the redirect to the log-in page
// with the return path, no application number in a redirect answer, then the log-in through
// POST /candidate/v1/session (as TC-R1-13-37) and the returnTo path.
import { ORIGIN } from '../world';
import { NOW, P1, PAGE, expect, test, withRows } from './applications-world';

test.describe('the page My applications with no session', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(NOW);
  });

  test('TC-R1-23-38 no session goes to the log-in page', async ({
    page,
    browser,
    world,
    drives,
    apps,
  }) => {
    // The rows exist: the rows of P1, logged in in a second context.
    const seeded = await browser.newContext({ baseURL: ORIGIN });
    const seededPage = await seeded.newPage();
    const { input } = await withRows(seededPage, drives, apps, P1);
    await seeded.close();

    // /bn/applications, in a context of its own with no cookie.
    const other = await browser.newContext({ baseURL: ORIGIN });
    const bnPage = await other.newPage();
    await bnPage.goto('/bn/applications');
    await expect(bnPage).toHaveURL(`${ORIGIN}/bn/log-in?returnTo=%2Fbn%2Fapplications`);
    // The redirect answer itself (not followed) carries no application.
    for (const path of ['/applications', '/bn/applications']) {
      const answer = await other.request.get(path, { maxRedirects: 0 });
      expect(answer.status(), path).toBeGreaterThanOrEqual(300);
      expect(answer.status(), path).toBeLessThan(400);
      const body = await answer.text();
      for (const word of ['WC000001', 'KC000007', 'Application number', 'আবেদন নম্বর']) {
        expect(body, `${path} ${word}`).not.toContain(word);
      }
    }
    await other.close();

    // /applications.
    await page.goto(PAGE);
    const url = new URL(page.url());
    expect(url.pathname).toBe('/log-in');
    expect(url.search).toBe('?returnTo=%2Fapplications');

    // After the log-in of P1 (POST /candidate/v1/session), the returnTo path shows the rows.
    await world.logIn(page, input);
    const back = url.searchParams.get('returnTo') ?? '';
    expect(back).toBe('/applications');
    await page.goto(back);
    await expect(page).toHaveURL(ORIGIN + PAGE);
    await expect(page.locator('main article')).toHaveCount(3);
  });
});
