// The upload step in Bengali (R1-15, TC-R1-15-66): <html lang="bn">, the step title, the buttons,
// the limit lines and the error text of a file that is too large are the Bengali texts of
// packages/ui/i18n, with no English word of the same key, and the numbers of the limits are
// formatNumber of @prb/ui.
import { formatNumber, t, type MessageKey } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { card } from './legacy-world';
import { DBW, P1, T1, expect, test } from './upload-world';

// The card titles (R1-60 P9, revamp §8.1, §8.2).
const PHOTO = t('bn', 'upload.photo.title');
const SIGNATURE = t('bn', 'upload.signature.title');
/** The largest source of a photo (15 MB) and 1 byte. */
const TOO_LARGE = 15 * 1024 * 1024 + 1;

function main(page: Page): Locator {
  return page.getByRole('main');
}

/** The FileUpload of a slot, by its title. */
function field(page: Page, title: string): Locator {
  return main(page)
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
}

/** A decimal number with the Bengali digits (formatNumber takes only whole numbers). */
function bnDigits(text: string): string {
  return text.replace(/[0-9]/g, (digit) => String.fromCharCode(0x09e6 + Number(digit)));
}

/** The words of 2 or more Latin letters of the English text of a key. */
function englishWords(key: MessageKey): string[] {
  return (t('en', key).match(/[A-Za-z]{2,}/g) ?? []).filter((word) => word !== 'KB');
}

// The text has Bengali letters, no Latin letter and no English word of the key.
function expectBengali(text: string, key: MessageKey): void {
  expect(text, key).toMatch(/[ঀ-৿]/);
  expect(text, key).not.toMatch(/[A-Za-z]/);
  for (const word of englishWords(key)) expect(text, `${key}: ${word}`).not.toContain(word);
}

test.describe('the upload step in Bengali', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-15-66 the upload step is in Bengali', async ({ page, drives, upload }) => {
    test.setTimeout(90_000);
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page, DBW, 'bn');
    await expect(page).toHaveURL(/\/bn\/drives\/wbp_cons_2024\/apply\?section=uploads$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');

    // The step title.
    const heading = main(page).getByRole('heading', { level: 2 }).first();
    await expect(heading).toHaveText(t('bn', 'upload.stepTitle'));
    expectBengali(await heading.innerText(), 'upload.stepTitle');

    // The buttons: the 2 choose buttons and "Save and continue".
    const buttons: [Locator, MessageKey][] = [
      [field(page, PHOTO).locator('label.rb-btn'), 'upload.choosePhoto'],
      [field(page, SIGNATURE).locator('label.rb-btn'), 'upload.chooseSignature'],
      [main(page).locator('form button[type="submit"]'), 'apply.saveContinue'],
    ];
    for (const [button, key] of buttons) {
      await expect(button, key).toHaveText(t('bn', key));
      expectBengali(await button.innerText(), key);
    }

    // The limit lines are the chips of each card (R1-60, revamp §8.1, §8.2): the type, the KB
    // range, the pixel size and the print size.
    const limits: ['photo' | 'signature', number, number, number, number, string, string][] = [
      ['photo', 10, 50, 138, 177, '3.5', '4.5'],
      ['signature', 10, 30, 350, 90, '9.2', '2.4'],
    ];
    for (const [kind, minKb, maxKb, width, height, widthCm, heightCm] of limits) {
      const lines = card(page, kind, 'bn').locator('.rb-chip');
      await expect(lines).toHaveText([
        t('bn', 'upload.chip.jpeg'),
        t('bn', 'upload.specSize', {
          min: formatNumber(minKb, 'bn'),
          max: formatNumber(maxKb, 'bn'),
        }),
        t('bn', 'upload.specPixels', {
          width: formatNumber(width, 'bn'),
          height: formatNumber(height, 'bn'),
        }),
        t('bn', 'upload.chip.cm', { width: bnDigits(widthCm), height: bnDigits(heightCm) }),
      ]);
      const texts = await lines.allInnerTexts();
      expectBengali(texts[0] ?? '', 'upload.chip.jpeg');
      expectBengali(texts[1] ?? '', 'upload.specSize');
      expectBengali(texts[2] ?? '', 'upload.specPixels');
      expectBengali(texts[3] ?? '', 'upload.chip.cm');
      for (const line of texts) expect(line).not.toMatch(/[0-9]/);
    }

    // A photo source that is too large: the Bengali error at once, no dialog.
    const photo = field(page, PHOTO);
    await photo.locator('input[type="file"]').setInputFiles({
      name: 'large.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(TOO_LARGE),
    });
    await expect(photo).toHaveAttribute('data-state', 'error');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const error = photo.locator('.rb-error-msg');
    await expect(error).toHaveText(t('bn', 'upload.error.source_large'));
    expectBengali(await error.innerText(), 'upload.error.source_large');
    // The choose button stays in Bengali.
    await expect(photo.locator('label.rb-btn')).toHaveText(t('bn', 'upload.choosePhoto'));
    expect(await page.locator('body').innerText()).not.toContain('�');
  });
});
