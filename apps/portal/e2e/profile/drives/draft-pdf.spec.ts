// The draft PDF before the final submit, in the browser (R1-153 part 3, TC 75).
import type { Locator, Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { V1280, V390, axeViolations } from '../../helpers';
import { pdfText } from '../../pdf/pdf-read';
import { DL, downloadBytes, draftPdfMode, makeDraftPdfs, makePdf } from './pdf-world';
import { draftD4, fillPreview, openPreview, submitAndWait, submitButton } from './submit-world';
import { T1, expect, test } from './upload-world';

const main = (page: Page): Locator => page.getByRole('main');
const button = (page: Page, name: string): Locator =>
  main(page).getByRole('button', { name, exact: true });
const tick = (page: Page): Locator =>
  main(page).getByRole('checkbox', { name: 'I checked the draft' });

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(15_000);
  await draftPdfMode('fallback');
});
test.afterEach(async () => {
  await draftPdfMode('off');
});

/** Asks for the draft, makes it as the worker does, opens it and gives its text. */
async function openDraft(page: Page): Promise<string> {
  await button(page, 'Make the draft PDF').click();
  await expect(main(page).getByText('The draft PDF is in work.')).toBeVisible();
  expect(await makeDraftPdfs()).toBe(1);
  await expect(tick(page)).toBeDisabled();
  await button(page, 'Open the draft PDF').click();
  const window = page.getByRole('dialog');
  await expect(window.locator('canvas[data-ready]')).toBeVisible();
  const download = page.waitForEvent('download');
  await window.getByRole('link', { name: 'Download' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('application-draft.pdf');
  return pdfText(new Uint8Array(await downloadBytes(file)));
}

/** The lines of a PDF without the mark, the number and the time. */
const linesOf = (text: string): string[] =>
  text
    .replaceAll('DRAFT - NOT SUBMITTED', '')
    .replaceAll(/WC24\d{6}/g, 'DRAFT')
    .replaceAll(/\d{1,2} \w+ 2024(, \d{1,2}:\d{2} [ap]m)?/gi, 'DRAFT')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

for (const [name, size] of [
  ['390', V390],
  ['1280', V1280],
] as const) {
  test(`TC-R1-153-75 ${name}: open, tick, change, again, submit`, async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(150_000);
    await drives.setClock(T1);
    await page.setViewportSize(size);
    const input = await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page);
    const first = await openDraft(page);
    expect(first).toContain('DRAFT - NOT SUBMITTED');
    expect(first).not.toMatch(/WC24\d{6}/);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(button(page, 'Open the draft PDF')).toBeFocused();
    await expect(tick(page)).toBeEnabled();

    // No tick: no submit.
    await submitButton(page).click();
    await expect(main(page).locator('.rb-errsum')).toBeFocused();
    await tick(page).check();
    await expect(tick(page)).toBeChecked();
    expect(await axeViolations(page)).toEqual([]);
    expect(await page.evaluate(findReflowProblems, size.width)).toEqual([]);

    // Another place: a new draft and a new tick.
    await main(page).locator('#preview-place').fill('Howrah');
    await expect(tick(page)).toHaveCount(0);
    const second = await openDraft(page);
    expect(second).toContain('Howrah');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await tick(page).check();
    await expect(tick(page)).toBeChecked();
    expect(await submitAndWait(page)).toBe(200);

    // The final PDF has the same values, and no mark.
    await expect(page).toHaveURL(/section=submitted/);
    await makePdf(input.mobile);
    const link = await page.request.get(DL(), { maxRedirects: 0 });
    const pdf = await page.request.get(link.headers().location ?? '');
    const final = await pdfText(new Uint8Array(await pdf.body()));
    expect(final).not.toContain('DRAFT');
    expect(final).toMatch(/WC24\d{6}/);
    expect(linesOf(second)).toEqual(linesOf(final));
  });
}

test('TC-R1-153-75 a new file from another window makes the draft old at the submit', async ({
  page,
  drives,
  apply,
  upload,
}) => {
  test.setTimeout(120_000);
  await drives.setClock(T1);
  await draftD4(page, drives, apply, upload);
  await openPreview(page);
  await fillPreview(page);
  await openDraft(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await tick(page).check();
  await expect(tick(page)).toBeChecked();
  // A new signature: the server refuses, and the step starts again with no draft PDF.
  const { J } = await import('@prb/files/test-support');
  expect((await upload.apiUpload(page, 'signature', J(350, 90, 11_000))).status()).toBe(200);
  expect(await submitAndWait(page)).toBe(409);
  await expect(main(page).locator('#rb-submit-notice')).toBeVisible();
  await expect(tick(page)).toHaveCount(0);
  await expect(button(page, 'Make the draft PDF')).toBeVisible();
});

test('TC-R1-153-75 no worker: the way out after 60 seconds', async ({
  page,
  drives,
  apply,
  upload,
}) => {
  test.setTimeout(120_000);
  await drives.setClock(T1);
  await draftD4(page, drives, apply, upload);
  await openPreview(page);
  await fillPreview(page);
  await button(page, 'Make the draft PDF').click();
  await expect(main(page).getByText('The draft PDF is in work.')).toBeVisible();
  await drives.setClock(new Date(Date.parse(T1) + 61_000).toISOString());
  const way = main(page).getByRole('checkbox', { name: 'I checked my answers on this page' });
  await way.check();
  await expect(way).toBeChecked();
  expect(await submitAndWait(page)).toBe(200);
});
