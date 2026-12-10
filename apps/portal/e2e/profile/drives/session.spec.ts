// The drive list page with no session (R1-13, TC-R1-13-37). Lead decision C2: the log-in page of
// R1-44 is not on this branch, so the test checks the redirect and its returnTo value, then logs in
// through POST /candidate/v1/session and opens the returnTo path.
import { ORIGIN } from '../world';
import { P1, T1, expect, test } from './drives-world';

test.describe('the drive list page with no session', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-13-37 no session goes to the log-in page', async ({ page, browser, drives }) => {
    // (b) /bn/drives, in a context of its own with no cookie.
    const other = await browser.newContext({ baseURL: ORIGIN });
    const bnPage = await other.newPage();
    await bnPage.goto('/bn/drives');
    await expect(bnPage).toHaveURL(`${ORIGIN}/bn/log-in?returnTo=%2Fbn%2Fdrives`);
    // The redirect answer itself (not followed) carries no drive and no result. The log-in page of
    // R1-44 is not on this branch, so its content proves nothing here.
    for (const path of ['/drives', '/bn/drives']) {
      const answer = await other.request.get(path, { maxRedirects: 0 });
      expect(answer.status(), path).toBeGreaterThanOrEqual(300);
      expect(answer.status(), path).toBeLessThan(400);
      const body = await answer.text();
      for (const word of ['Constable', 'কনস্টেবল', 'Meets the rule', 'শর্ত পূরণ হয়েছে']) {
        expect(body, `${path} ${word}`).not.toContain(word);
      }
    }
    await other.close();

    // (a) /drives.
    await page.goto('/drives');
    const url = new URL(page.url());
    expect(url.pathname).toBe('/log-in');
    expect(url.search).toBe('?returnTo=%2Fdrives');

    // After the log-in, the returnTo path shows the drives.
    await drives.cand(page, P1);
    const back = url.searchParams.get('returnTo') ?? '';
    expect(back).toBe('/drives');
    await page.goto(back);
    await expect(page).toHaveURL(`${ORIGIN}/drives`);
    await expect(page.locator('main article')).toHaveCount(3);
  });
});
