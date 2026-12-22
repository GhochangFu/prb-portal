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

// The shown communities of the field efr_community: the options of its select, or the labels of
// its radios (a pick-list with few options shows as radios, MAX_RADIOS).
async function communities(page: Page): Promise<string[]> {
  return main(page).evaluate((root) => {
    const select = root.querySelector('select#efr_community');
    if (select instanceof HTMLSelectElement) {
      return [...select.options].filter((o) => o.value !== '').map((o) => o.text.trim());
    }
    return [...root.querySelectorAll('input[name="efr_community"]')].map((input) =>
      ((input as HTMLInputElement).labels?.[0]?.textContent ?? '').trim(),
    );
  });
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
    await expect(
      main(page).locator('#efr_community, input[name="efr_community"]').first(),
    ).toBeVisible();
    await expect.poll(() => communities(page)).toEqual(['Gorkha', 'Jalda']);

    await page.context().clearCookies();
    await drives.setClock(new Date().toISOString());
    await drives.cand(page, { ...PA, category: 'ST' });
    await drives.setClock(T_EFR);
    expect((await apply.draft(page, EFR)).status()).toBe(201);
    await page.goto(`${EFR_APPLY}?section=personal`);
    await expect(
      main(page).locator('#efr_community, input[name="efr_community"]').first(),
    ).toBeVisible();
    // The ST communities and the open ones; not Koch/Rajbansi (SC only).
    await expect
      .poll(async () => (await communities(page)).sort())
      .toEqual(['Garo', 'Gorkha', 'Jalda', 'Kachari', 'Meche', 'Rabha']);
  });
});
