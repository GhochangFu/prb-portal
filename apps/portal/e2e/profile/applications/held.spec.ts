// A held application on the page "My applications" (R1-68, plan edit E8): a seeded summary row of
// the signed-in account (drive wbp_cons_2024, TN240000002, held, not_required) shows "In process"
// with no action, in English and in Bengali, at 1280 px and 390 px, with no axe violation and no
// candidate value in the browser log. The test data is synthetic.
import { t } from '@prb/ui';
import type { Page } from '@playwright/test';
import { V1280, V390, axeViolations } from '../../helpers';
import { NAMES, NOW, P1, PAGE, card, expect, test } from './applications-world';

const HELD = {
  drive: 'wbp_cons_2024',
  applicationId: 2,
  applicationNo: 'TN240000002',
  state: 'held',
  paymentState: 'not_required',
} as const;

// Opens the menu of 390 px (the button Menu works after hydration: press again until it opens).
async function openMenu(page: Page): Promise<void> {
  const menu = page.locator('header.rb-banner').getByRole('button', { name: 'Menu', exact: true });
  await expect(async () => {
    if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
  }).toPass();
}

test.describe('a held application on the page My applications', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(NOW);
  });

  test('TC-R1-68-81 a held application shows In process with no action, in English and in Bengali', async ({
    page,
    drives,
    apps,
  }) => {
    test.setTimeout(120_000);
    const logs: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`${error.name} ${error.message}`));

    // The account is A2 of W68 (ANANYA MANDAL); ANANYA MONDAL is A1, the other account.
    const input = await drives.cand(page, { ...P1, name: 'ANANYA MANDAL' });
    const id = await apps.accountId(input.mobile);
    await apps.seedRow(id, HELD);

    for (const viewport of [V1280, V390]) {
      const label = String(viewport.width);
      await page.setViewportSize(viewport);
      await page.goto(PAGE);
      const cards = page.locator('main article');
      await expect(cards).toHaveCount(1);
      const held = card(page, NAMES.wbp_cons_2024);
      await expect(held.locator('.rb-id')).toHaveText(HELD.applicationNo);
      await expect(held.getByText('In process', { exact: true })).toBeVisible();
      await expect(held.getByRole('button')).toHaveCount(0);
      await expect(held.getByRole('link')).toHaveCount(0);
      await expect(
        page.getByRole('main').getByRole('link', { name: /View the application/ }),
      ).toHaveCount(0);
      const text = (await page.locator('body').innerText()).toLowerCase();
      expect(text, label).not.toContain('held');
      expect(text, label).not.toContain('tn24000001');
      expect(text, label).not.toContain('ananya mondal');
      await expect(page.locator('header.rb-banner')).toContainText('ANANYA MANDAL');

      // The menu links stay (behind the button Menu at 390 px).
      const banner = page.locator('header.rb-banner');
      if (viewport === V390) await openMenu(page);
      for (const name of ['Dashboard', 'My applications', 'Admit cards']) {
        await expect(banner.getByRole('link', { name, exact: true }), label).toBeVisible();
      }
      if (viewport === V390) await page.keyboard.press('Escape');
      expect.soft(await axeViolations(page), `${label} en`).toStrictEqual([]);

      await page.goto('/bn/applications');
      await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
      await expect(page.locator('main article')).toHaveCount(1);
      const bn = page.locator('main article').first();
      await expect(bn.locator('.rb-id')).toHaveText(HELD.applicationNo);
      await expect(
        bn.getByText(t('bn', 'applications.state.other'), { exact: true }),
      ).toBeVisible();
      await expect(bn.getByRole('button')).toHaveCount(0);
      await expect(bn.getByRole('link')).toHaveCount(0);
      expect((await page.locator('body').innerText()).toLowerCase(), `${label} bn`).not.toContain(
        'held',
      );
      expect.soft(await axeViolations(page), `${label} bn`).toStrictEqual([]);
    }

    for (const word of [HELD.applicationNo, 'TN240000001', 'ANANYA MONDAL', input.mobile, id]) {
      expect(
        logs.filter((text) => text.includes(word)),
        word,
      ).toEqual([]);
    }
  });
});
