// R1-104: a draft with its mark. No draft is open on the production server, so this file starts a
// development server with PORTAL_SHOW_DRAFTS=1 and stops it at the end.
import { expect, test } from '@playwright/test';
import { contrastRatio } from '@prb/ui/testing';
import { axeViolations, backgroundOf, setDisplayCookies, THEMES } from './helpers';
import { type NextProcess, startNext } from './next-process';
import { expectGoodLayout } from './text-page-checks';

const LANGS = ['en', 'bn'] as const;
let server: NextProcess | undefined;

function serverOrigin(): string {
  if (server === undefined) throw new Error('the development server does not run');
  return server.origin;
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const started = startNext('dev', 3113, { PORTAL_SHOW_DRAFTS: '1', PORTAL_BENGALI: '1' });
  server = started;
  await expect.poll(started.health, { timeout: 90_000 }).toBe(200);
});

test.afterAll(async () => {
  await server?.stop();
});

test('TC-R1-104-06 with the drafts the refund page is also unknown', async ({ page }) => {
  for (const path of ['/policies/refund', '/bn/policies/refund']) {
    expect((await page.request.get(`${serverOrigin()}${path}`)).status(), path).toBe(404);
  }
  // The footer of each page has the links to the drafts here.
  await page.goto(`${serverOrigin()}/help`);
  const footer = page.getByRole('contentinfo');
  await expect(footer.locator('a[href="/about"]')).toHaveCount(1);
  await expect(footer.locator('a[href^="/policies/"]')).toHaveCount(6);
});

for (const lang of LANGS) {
  test(`TC-R1-104-44 a draft in the browser (${lang})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const path = lang === 'en' ? '/policies/privacy' : '/bn/policies/privacy';
    for (const theme of THEMES) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
      await setDisplayCookies(context, { theme }, serverOrigin());
      const page = await context.newPage();
      const answer = await page.goto(`${serverOrigin()}${path}`);
      expect(answer?.status()).toBe(200);
      const notices = page.locator('main .rb-notice');
      // On /bn also the line "only in English".
      await expect(notices).toHaveCount(lang === 'en' ? 1 : 2);
      await expect(notices.first()).toContainText(lang === 'en' ? 'Draft' : 'খসড়া');
      await expect(page.locator('main mark').first()).toContainText('[GAP: ');
      for (const text of await page.locator('main .rb-notice p, main mark').all()) {
        const colour = await text.evaluate((element) => getComputedStyle(element).color);
        expect(contrastRatio(colour, await text.evaluate(backgroundOf))).toBeGreaterThanOrEqual(
          theme === 'contrast' ? 7 : 4.5,
        );
      }
      for (const width of [320, 375, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await axeViolations(page), `${theme} ${String(width)}`).toEqual([]);
        await expectGoodLayout(page, width, `${path} ${theme} ${String(width)}`);
      }
      await context.close();
    }
  });
}
