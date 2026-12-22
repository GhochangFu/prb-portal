// R1-93 (owner answer Q17 b, 2026-12-22): a drive pick-list limited by the category (`limitBy`,
// `allowedFor`) in the browser. The synthetic drive t_efr_2024 (packages/drives/test/fixtures/
// efr_test/v1.json) has the field efr_community limited by the category: Rabha, Meche, Kachari
// and Garo are ST only, Koch/Rajbansi is SC only, Gorkha and Jalda are open. A UR candidate sees
// only the open communities; an ST candidate also sees the ST ones. The test data is synthetic.
import type { Locator, Page } from '@playwright/test';
import { EFR, EFR_APPLY, PA, T_EFR, expect, test } from './area-world';

function main(page: Page): Locator {
  return page.getByRole('main');
}

test.describe('R1-93 a community limited by the category', () => {
  test.beforeEach(async ({ area }) => {
    await area.drive();
  });

  test('TC-R1-93-95 a UR candidate sees only the open communities; an ST candidate also sees the ST ones', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, PA);
    await drives.setClock(T_EFR);
    expect((await apply.draft(page, EFR)).status()).toBe(201);
    await page.goto(`${EFR_APPLY}?section=personal`);
    const community = main(page).getByText('Community', { exact: true }).first();
    await expect(community).toBeVisible();
    await expect(main(page)).toContainText('Gorkha');
    await expect(main(page)).toContainText('Jalda');
    for (const name of ['Rabha', 'Meche', 'Kachari', 'Garo', 'Koch']) {
      await expect(main(page), name).not.toContainText(name);
    }

    await page.context().clearCookies();
    await drives.setClock(new Date().toISOString());
    await drives.cand(page, { ...PA, category: 'ST' });
    await drives.setClock(T_EFR);
    expect((await apply.draft(page, EFR)).status()).toBe(201);
    await page.goto(`${EFR_APPLY}?section=personal`);
    for (const name of ['Gorkha', 'Jalda', 'Rabha', 'Meche', 'Kachari', 'Garo']) {
      await expect(main(page), name).toContainText(name);
    }
    await expect(main(page)).not.toContainText('Koch');
  });
});
