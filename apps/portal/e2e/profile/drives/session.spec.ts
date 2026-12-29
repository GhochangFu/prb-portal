// The drive list page with no session (R1-132, before it TC-R1-13-37): the menu item
// "Advertisements" opens the public list with no log-in. It has no value of a candidate.
import AxeBuilder from '@axe-core/playwright';
import { V390, allowAxeTime } from '../../helpers';
import { ORIGIN } from '../world';
import { P1, T1, expect, test } from './drives-world';

const D4 = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'];

test.describe('the drive list page with no session', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-132-06 a visitor goes from the menu to the list and to 1 advertisement', async ({
    page,
    drives,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Advertisements', exact: true })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}/drives`);
    await expect(page.locator('h1')).toHaveText('Advertisements');
    const main = page.locator('main');
    // Other tests can leave closed drives: only the 3 open drives are fixed.
    await expect(main.locator('article').filter({ hasText: 'Open now' })).toHaveCount(3);
    for (const [index, code] of D4.entries()) {
      await expect(main.locator('article').nth(index).getByRole('link')).toHaveAttribute(
        'href',
        `/drives/${code}`,
      );
    }
    await expect(main.locator('article').filter({ hasText: 'Closed' }).first()).toBeVisible();
    for (const word of ['Meets the rule', 'Start application', 'Reg. no.']) {
      await expect(page.locator('body')).not.toContainText(word);
    }
    allowAxeTime();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toStrictEqual([]);
    await page.setViewportSize(V390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

    await main.locator('article').first().getByRole('link').click();
    await expect(page).toHaveURL(`${ORIGIN}/drives/kp_cons_2024`);
    await expect(page.getByRole('link', { name: 'Log in to apply' })).toBeVisible();

    // After the log-in, the same address has the list of the candidate.
    await drives.cand(page, P1);
    await page.goto('/drives');
    await expect(main.locator('article')).toHaveCount(3);
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(3);
  });
});
