// The checks of a chosen file (R1-15): the browser refuses a wrong source at once and sends no
// request; the check of the server after the upload shows in the field.
import { GIF } from '@prb/files/test-support';
import type { Locator, Page, Request } from '@playwright/test';
import { DOCS, FILES_ORIGIN, P7, T_DOCS, expect, notPdfFile, pdfFile, test } from './upload-world';

function field(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
}

/** The row of a document in the document table, by its row head (R1-60, revamp §8.6). */
function row(page: Page, label: string): Locator {
  return page
    .getByRole('main')
    .locator('table.rb-doctable tbody tr')
    .filter({ has: page.getByRole('rowheader', { name: label, exact: true }) });
}

test.describe('the checks of a chosen file', () => {
  test.beforeEach(async ({ drives, upload }) => {
    await upload.docsDrive();
    await drives.setClock(T_DOCS);
  });

  test('TC-R1-15-64 the browser refuses a wrong source at once', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await drives.cand(page, P7);
    expect((await apply.draft(page, DOCS)).status()).toBe(201);
    await upload.uploadStep(page, DOCS);
    const sent: Request[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/application/files') || request.url().startsWith(FILES_ORIGIN)) {
        sent.push(request);
      }
    });

    const photo = field(page, 'Photograph');
    await photo.locator('input[type="file"]').setInputFiles({
      name: 'photo.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from(GIF(138, 177, 20480)),
    });
    await expect(photo.getByText('Choose a JPEG or PNG image.', { exact: true })).toBeVisible();
    await expect(photo).toHaveAttribute('data-state', 'error');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const admit = row(page, 'Madhyamik admit card');
    await admit.locator('input[type="file"]').setInputFiles(pdfFile(99 * 1024));
    await expect(
      admit.getByText('The Madhyamik admit card must be 100 KB to 300 KB. Your file is 99 KB.', {
        exact: true,
      }),
    ).toBeVisible();
    // A row has no data-state (revamp §8.6): its chooser is marked invalid.
    await expect(admit.locator('input[type="file"]')).toHaveAttribute('aria-invalid', 'true');
    expect(sent.map((request) => `${request.method()} ${request.url()}`)).toEqual([]);
  });

  test('TC-R1-15-65 the server check shows in the field', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    await drives.cand(page, P7);
    expect((await apply.draft(page, DOCS)).status()).toBe(201);
    await upload.uploadStep(page, DOCS);
    const admit = row(page, 'Madhyamik admit card');
    const chooser = admit.locator('input[type="file"]');
    await chooser.focus();
    await chooser.setInputFiles(notPdfFile(204800, 'a.pdf'));
    await expect(admit.getByText('This file is not a PDF.', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    // A row has no data-state (revamp §8.6): its chooser is marked invalid.
    await expect(chooser).toHaveAttribute('aria-invalid', 'true');
    await expect(
      admit.getByRole('button', { name: 'Try again: Madhyamik admit card', exact: true }),
    ).toBeVisible();
    // Gate D2 and D3: the focus comes back to the chooser, and the error is announced.
    await expect(chooser).toBeFocused();
    await expect(page.locator('#rb-apply-live')).toHaveText('This file is not a PDF.');
    const rows = await upload.fileRows(DOCS);
    expect(rows.map((row) => [row.slot, row.state, row.refusal_code])).toEqual([
      ['document.madhyamik_admit', 'refused', 'wrong_type'],
    ]);
  });
});
