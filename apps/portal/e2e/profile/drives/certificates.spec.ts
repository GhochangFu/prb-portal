// The certificate details in the browser (R1-153 part 1): an OBC candidate with an old
// certificate gives the renewed certificate, checks the preview and submits.
import type { Locator, Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { V1280, V390, axeViolations } from '../../helpers';
import { CERT, DOCUMENT, certDraft } from './cert-world';
import { submitAndWait, submitButton } from './submit-world';
import { P7, expect, test } from './upload-world';

const main = (page: Page): Locator => page.getByRole('main');

/** The row with the caption and the details of a document. */
const detailsOf = (page: Page, id: string): Locator =>
  main(page).locator(`[data-details="document.${id}"]`);

const FILE = { name: 'document.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(DOCUMENT) };

async function fill(page: Page, id: string, day: readonly [string, string, string]) {
  const box = detailsOf(page, id);
  const key = id.replace('_certificate', '');
  await box.locator(`#${key}_no`).fill('TESTNO/1');
  const [d, m, y] = day;
  await box.getByRole('textbox', { name: 'Day' }).fill(d);
  await box.getByRole('textbox', { name: 'Month' }).fill(m);
  await box.getByRole('textbox', { name: 'Year' }).fill(y);
  await box.locator(`#${key}_authority`).fill('Test Office');
}

async function choose(page: Page, id: string): Promise<void> {
  const row = main(page).locator(`tr:has(+ [data-details="document.${id}"])`);
  await row.locator('input[type="file"]').setInputFiles(FILE);
  await expect(row.locator('.rb-docstate')).toHaveText('Uploaded', { timeout: 20_000 });
}

async function clean(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await page.evaluate(findReflowProblems, page.viewportSize()?.width ?? 0)).toEqual([]);
}

/** The top of each label and the bottom of each box of a document: 1 line each, when they are side by side. */
async function expectLevel(page: Page, id: string): Promise<void> {
  const box = detailsOf(page, id);
  const key = id.replace('_certificate', '');
  const fields = ['no', 'date-day', 'date-month', 'date-year', 'authority'];
  const boxes = await Promise.all(
    fields.map((part) => box.locator(`#${key}_${part}`).boundingBox()),
  );
  const bottoms = boxes.map((item) => Math.round((item?.y ?? 0) + (item?.height ?? 0)));
  expect(new Set(bottoms).size, `the boxes of ${id}: ${bottoms.join()}`).toBe(1);
  const labels = await box
    .locator('.rb-fieldgrid > * > * > :is(.rb-label, .rb-legend)')
    .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  expect(labels).toHaveLength(3);
  expect(new Set(labels).size, `the labels of ${id}: ${labels.join()}`).toBe(1);
}

for (const [name, size] of [
  ['390 px', V390],
  ['1280 px', V1280],
] as const) {
  test(`TC-R1-153-29 an old OBC certificate needs the renewed one, at ${name}`, async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    page.setDefaultTimeout(8_000);
    await page.setViewportSize(size);
    await certDraft(page, drives, apply, upload, P7);
    await upload.uploadStep(page, CERT);
    await expect(detailsOf(page, 'obc_renewed_certificate')).toHaveCount(0);
    // TC-R1-153-95 The warning about the details, and the chooser of the first document near it.
    const warning = main(page).locator('.rb-notice-warning', {
      hasText: 'Check the document details carefully',
    });
    await expect(warning).toBeVisible();
    await clean(page);
    const noticeBox = await warning.boundingBox();
    const firstRow = await main(page).locator('.rb-doctable tbody tr').first().boundingBox();
    expect((firstRow?.y ?? 0) - (noticeBox?.y ?? 0)).toBeLessThan(name === '390 px' ? 330 : 200);
    await fill(page, 'obc_certificate', ['31', '12', '2021']);
    // The renewed certificate shows with its details, with no request.
    await expect(detailsOf(page, 'obc_renewed_certificate')).toBeVisible();
    await choose(page, 'obc_certificate');
    // The typed details stay after the upload.
    await expect(detailsOf(page, 'obc_certificate').getByRole('textbox').first()).toHaveValue(
      'TESTNO/1',
    );
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(main(page).locator('.rb-errsum')).toBeFocused();
    await expect(main(page).locator('.rb-errsum')).toContainText('Renewed OBC certificate');
    await expect(main(page).locator('.rb-errsum li')).toHaveText([
      /^Add: /,
      /"Renewed OBC certificate no\./,
      /"Issue date of/,
      /"Issuing authority of/,
    ]);
    // TC-R1-153-119 The labels and the boxes of each document are level, also with a hint and an error.
    if (name === '1280 px') {
      await expectLevel(page, 'obc_certificate');
      await expectLevel(page, 'obc_renewed_certificate');
    }
    // A field has a useful width, also in the card of a phone.
    const authority = await detailsOf(page, 'obc_certificate')
      .locator('#obc_authority')
      .boundingBox();
    expect(authority?.width ?? 0).toBeGreaterThan(200);
    await clean(page);
    await fill(page, 'obc_renewed_certificate', ['01', '01', '2022']);
    await choose(page, 'obc_renewed_certificate');
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(submitButton(page)).toBeVisible();
    await expect(detailsOf(page, 'obc_renewed_certificate')).toContainText('1 January 2022');
    // TC-R1-160-10 Each caption and each value has a useful width (it was 1 letter on a line).
    for (const line of await detailsOf(page, 'obc_renewed_certificate').locator('dt, dd').all()) {
      expect((await line.boundingBox())?.width ?? 0).toBeGreaterThan(120);
    }
    await clean(page);
    for (const box of await main(page).locator('input[type="checkbox"]').all()) await box.check();
    await main(page).getByRole('textbox', { name: 'Place' }).fill('Kolkata');
    expect(await submitAndWait(page, 'Submit application', CERT)).toBe(200);
    // The read-only view of the submitted application shows the details with the document.
    await page.goto(`/drives/${CERT}/apply?section=uploads`);
    await expect(detailsOf(page, 'obc_certificate')).toContainText('31 December 2021');
    await clean(page);
  });
}
