// The pictures of docs/ux/screens/r1-103 (its README has the command). With no R1_103_SCREENS this
// file has no test: advert.spec.ts and advert-look.spec.ts have the checks.
import { fileURLToPath } from 'node:url';
import { setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { C1, C1U, C2, expect, test } from './home-world';

const FOLDER = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-103/', import.meta.url));

if (process.env.R1_103_SCREENS === '1') {
  test('TC-R1-103-33 the pictures of the pages', async ({ browser, drives }) => {
    test.setTimeout(240_000);
    for (const [name, clock, path] of [
      ['open', C1, '/drives/wbp_si_2024'],
      ['open-bn', C1, '/bn/drives/wbp_si_2024'],
      ['soon', C1U, '/drives/wbp_si_2024'],
      ['closed', C1, '/drives/kp_cons_2024'],
      ['home', C2, '/'],
    ] as const) {
      await drives.setClock(clock);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1366, 375]) {
          const context = await browser.newContext({
            viewport: { width, height: 800 },
            deviceScaleFactor: 2,
          });
          await setDisplayCookies(context, { theme }, ORIGIN);
          const page = await context.newPage();
          const res = await page.goto(`${ORIGIN}${path}`);
          expect(res?.status()).toBe(200);
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await page.screenshot({
            path: `${FOLDER}${name}-${theme}-${String(width)}.png`,
            fullPage: true,
          });
          await context.close();
        }
      }
    }
  });
}
