// The upload step in the layout-A frame (R1-59): the stepper with the upload step current and
// "Preview and submit" locked, "Step 4 of 5" in the head, and the error summary that follows the
// current error of each field (W6).
import { GIF, J } from '@prb/files/test-support';
import type { Locator, Page } from '@playwright/test';
import { V1280 } from '../../helpers';
import { ORIGIN } from '../world';
import { P1, T1, expect, test } from './upload-world';
import { W, stepper } from './layout-world';

const TITLE = 'Photo, signature and documents';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function field(page: Page, title: string): Locator {
  return main(page)
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
}

test.describe('the upload step in layout A', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-59-17 upload step is current; "Preview and submit" stays locked', async ({
    page,
    drives,
    upload,
  }) => {
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await page.goto(W);
    await expect(
      main(page).getByRole('heading', { level: 2, name: TITLE, exact: true }),
    ).toBeVisible();
    const items = stepper(page).locator('ol > li');
    await expect(items).toHaveCount(5);
    for (const index of [0, 1, 2]) {
      const item = items.nth(index);
      await expect(item.locator('a'), String(index)).toHaveCount(1);
      await expect(item.locator('.rb-hstep-state'), String(index)).toHaveText('Completed');
      await expect(item.locator('.rb-hstep-mark svg'), String(index)).toHaveCount(1);
    }
    const four = items.nth(3);
    await expect(four).toHaveAttribute('aria-current', 'step');
    await expect(four.locator('.rb-hstep-state')).toHaveText('In progress');
    const five = items.nth(4);
    await expect(five.locator('.rb-hstep-name')).toHaveText('Preview and submit');
    await expect(five.locator('.rb-hstep-state')).toHaveText('Locked');
    await expect(five.locator('a')).toHaveCount(0);
    await expect(main(page).locator('#rb-apply-section')).toContainText('Step 4 of 5');
    await expect(main(page).locator('.rb-strip')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Help', exact: true })).toBeVisible();
  });

  test('TC-R1-59-60 (review) a step in progress that is not current is a link', async ({
    page,
    drives,
    upload,
  }) => {
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    // 1 of the 2 files is checked: the upload step is in progress.
    expect((await upload.apiUpload(page, 'photo', J(138, 177, 20480))).status()).toBe(200);
    await page.goto(`${W}?section=education`);
    await expect(
      main(page).getByRole('heading', { level: 2, name: 'Education', exact: true }),
    ).toBeVisible();
    const items = stepper(page).locator('ol > li');
    const four = items.nth(3);
    await expect(four.locator('.rb-hstep-state')).toHaveText('In progress');
    await expect(four).not.toHaveAttribute('aria-current', /.*/);
    await expect(four.locator('a')).toHaveAttribute('href', `${W}?section=uploads`);
    await expect(items.nth(2).locator('a')).toHaveCount(0);
    await expect(items.nth(4).locator('a')).toHaveCount(0);
    await four.locator('a').click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=uploads`);
    await expect(
      main(page).getByRole('heading', { level: 2, name: TITLE, exact: true }),
    ).toBeVisible();
  });

  test('TC-R1-59-40 W6 on the upload step: the summary follows the field', async ({
    page,
    drives,
    upload,
  }) => {
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page);
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    const links = main(page).locator('.rb-errsum').getByRole('link');
    // R1-60 (revamp §8.1, P19): the declaration of each card is checked after its file; the
    // signature card title is "Full signature in longhand" (P9).
    const PHOTO_RULES = 'Open the photo rules and samples, then tick the declaration.';
    const SIGNATURE_LINKS = [
      'Add: Full signature in longhand',
      'Open the signature rules and samples, then tick the declaration.',
    ];
    await expect(links).toHaveText(['Add: Photograph', PHOTO_RULES, ...SIGNATURE_LINKS]);

    const chooser = field(page, 'Photograph').locator('input[type="file"]');
    await chooser.focus();
    await chooser.setInputFiles({
      name: 'photo.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from(GIF(138, 177, 20480)),
    });
    await expect(
      field(page, 'Photograph').getByText('Choose a JPEG or PNG image.', { exact: true }),
    ).toBeVisible();
    await expect(links).toHaveText([
      'Choose a JPEG or PNG image.',
      PHOTO_RULES,
      ...SIGNATURE_LINKS,
    ]);
    await expect(main(page).getByText('Add: Photograph')).toHaveCount(0);
    await expect(chooser).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await links.first().click();
    await expect(chooser).toBeFocused();
  });
});
