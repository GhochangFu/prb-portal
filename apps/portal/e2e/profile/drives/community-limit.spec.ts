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

// The texts of the options of a select that have a value (not the empty first option).
async function optionTexts(select: Locator): Promise<string[]> {
  return select
    .locator('option')
    .evaluateAll((all) =>
      all
        .filter((o) => (o as HTMLOptionElement).value !== '')
        .map((o) => o.textContent.trim()),
    );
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
    // The field is optional: its label is "Community (optional)".
    const community = main(page).getByRole('combobox', { name: /^Community/ });
    await expect(community).toBeVisible();
    await expect.poll(() => optionTexts(community)).toEqual(['Gorkha', 'Jalda']);

    await page.context().clearCookies();
    await drives.setClock(new Date().toISOString());
    await drives.cand(page, { ...PA, category: 'ST' });
    await drives.setClock(T_EFR);
    expect((await apply.draft(page, EFR)).status()).toBe(201);
    await page.goto(`${EFR_APPLY}?section=personal`);
    const stCommunity = main(page).getByRole('combobox', { name: /^Community/ });
    await expect(stCommunity).toBeVisible();
    // The ST communities and the open ones; not Koch/Rajbansi (SC only).
    await expect
      .poll(async () => (await optionTexts(stCommunity)).sort())
      .toEqual(['Garo', 'Gorkha', 'Jalda', 'Kachari', 'Meche', 'Rabha']);
  });
});
