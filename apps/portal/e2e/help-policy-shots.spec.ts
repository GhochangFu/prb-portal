// The pictures of docs/ux/screens/r1-104 (its README has the command). With no R1_104_SCREENS this
// file has no test: help-policy.spec.ts and help-policy-drafts.spec.ts have the checks.
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { BASE_URL, setDisplayCookies } from './helpers';
import { startNext } from './next-process';

const FOLDER = fileURLToPath(new URL('../../../docs/ux/screens/r1-104/', import.meta.url));

if (process.env.R1_104_SCREENS === '1') {
  test('TC-R1-104-43 the pictures of the pages', async ({ browser }) => {
    test.setTimeout(240_000);
    const drafts = startNext('dev', 3113, { PORTAL_SHOW_DRAFTS: '1', PORTAL_BENGALI: '1' });
    try {
      await expect.poll(drafts.health, { timeout: 90_000 }).toBe(200);
      for (const [name, origin, path] of [
        ['help', BASE_URL, '/help'],
        ['help-bn', BASE_URL, '/bn/help'],
        ['sitemap', BASE_URL, '/sitemap'],
        ['sitemap-bn', BASE_URL, '/bn/sitemap'],
        ['draft-not-found', BASE_URL, '/policies/privacy'],
        ['draft-privacy', drafts.origin, '/policies/privacy'],
        ['draft-privacy-bn', drafts.origin, '/bn/policies/privacy'],
        ['draft-about', drafts.origin, '/about'],
      ] as const) {
        for (const theme of ['light', 'dark'] as const) {
          for (const width of [1366, 375]) {
            const context = await browser.newContext({ viewport: { width, height: 800 } });
            await setDisplayCookies(context, { theme }, origin);
            const page = await context.newPage();
            await page.goto(`${origin}${path}`);
            await page.evaluate(() => {
              document.querySelector('nextjs-portal')?.remove();
              // The first 2 answers are open.
              for (const item of [...document.querySelectorAll('details')].slice(0, 2)) {
                item.open = true;
              }
            });
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({
              path: `${FOLDER}${name}-${theme}-${String(width)}.png`,
              fullPage: true,
            });
            await context.close();
          }
        }
      }
    } finally {
      await drafts.stop();
    }
  });
}
