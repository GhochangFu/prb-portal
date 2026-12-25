// The look of the public page of an advertisement (R1-103): LOOK(page) for a visitor, a candidate and
// a closed advertisement.
import { expectLook } from '../../look';
import { A1, ORIGIN } from '../world';
import { advertLook } from './advert-look';
import { C1, expect, test } from './home-world';

for (const [who, code, actions] of [
  ['visitor', 'wbp_si_2024', 2],
  ['candidate', 'wbp_si_2024', 1],
  ['closed', 'kp_cons_2024', 0],
] as const) {
  test(`TC-R1-103-32 LOOK(advertisement), ${who}`, async ({ browser, world, drives }) => {
    test.setTimeout(300_000);
    await drives.setClock(C1);
    const context = await browser.newContext({ baseURL: ORIGIN });
    try {
      const page = await context.newPage();
      if (who === 'candidate') {
        await world.seedAccount(A1);
        await world.logIn(page, A1);
      }
      await page.goto(`/drives/${code}`);
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.locator('.rb-home-hero-actions a')).toHaveCount(actions);
      await page.close();
      await expectLook(context, { ...advertLook(code), origin: ORIGIN }, `advertisement ${who}`);
    } finally {
      await context.close();
    }
  });
}
