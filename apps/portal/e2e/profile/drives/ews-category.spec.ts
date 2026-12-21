// R1-93 (owner decision 2026-12-21, point 2): a candidate whose profile category is EWS sees 1 line
// "Category: EWS" in step 1 and in the preview of the application, and no line "Economically
// weaker section". The stored values of the draft stay category G and ews true.
import type { Page } from '@playwright/test';
import { V1280 } from '../../helpers';
import { checkboxes, draftD4, openPreview } from './submit-world';
import { P1, T1, expect, test } from './upload-world';

const EWS = { ...P1, category: 'EWS' };

function main(page: Page) {
  return page.getByRole('main');
}

test.describe('R1-93 the EWS category in the application', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-93-40 step 1 and the preview show Category EWS and no EWS line', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(V1280);
    await draftD4(page, drives, apply, upload, EWS);

    // The stored values do not change: category G and ews true.
    const draft = await page.request.get('/candidate/v1/drives/wbp_cons_2024/application');
    const values = ((await draft.json()) as { values: Record<string, unknown> }).values;
    expect(values.category).toBe('G');
    expect(values.ews).toBe(true);

    await page.goto('/drives/wbp_cons_2024/apply?section=personal');
    const category = main(page).getByRole('group', { name: 'Category', exact: true });
    await expect(category).toContainText('EWS');
    await expect(category).not.toContainText('General');
    await expect(
      main(page).getByRole('group', { name: 'Economically weaker section', exact: true }),
    ).toHaveCount(0);

    await openPreview(page);
    await expect(main(page).getByText('Economically weaker section', { exact: true })).toHaveCount(
      0,
    );
    const row = main(page).locator('dl div', {
      has: page.locator('dt', { hasText: /^Category$/ }),
    });
    // The value cell can have a separator mark after the value (as other preview rows).
    await expect(row.first().locator('dd')).toHaveText(/^EWS\b/);
    await expect(row.first().locator('dd')).not.toContainText('General');
    await expect(
      checkboxes(page).locator('xpath=..').filter({ hasText: 'My category is EWS' }),
    ).toHaveCount(1);

    await page.goto('/bn/drives/wbp_cons_2024/apply?section=personal');
    await expect(main(page)).toContainText('ইডব্লিউএস');
  });
});
