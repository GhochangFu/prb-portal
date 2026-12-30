// The preview of the uploaded documents in the browser (R1-153 part 2): the small picture of each
// row, the larger view, the number of links and loads, and the files that a preview must not trust.
import { J } from '@prb/files/test-support';
import type { Locator, Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { V1280, V390, axeViolations } from '../../helpers';
import {
  JPEG_100_MP,
  MANY,
  PDF_3,
  PDF_BROKEN,
  PDF_JPEG_2000,
  PDF_SCRIPT,
  SLOTS,
  manyDraft,
  slowPhone,
  trafficOf,
} from './preview-world';
import { readLogs } from '../service-logs';
import { submitAndWait, submitButton } from './submit-world';
import { expect, test } from './upload-world';

const JPEG = J(1200, 1600, 409_600);
const main = (page: Page): Locator => page.getByRole('main');
const rowOf = (page: Page, slot: string): Locator =>
  main(page).locator(`.rb-docthumb[data-slot="${slot}"]`);
const openOf = (page: Page, slot: string): Locator =>
  rowOf(page, slot).getByRole('button', { name: /^Show a larger view of / });
const pictures = (page: Page): Locator =>
  main(page).locator('.rb-docthumb :is(img, canvas)[data-ready]');

async function scrollToAll(page: Page): Promise<void> {
  // The first scroll waits for a result: on a slow page the rows watch the screen only after the start
  // of React, and a row that the scroll left before that loads when it comes back on the screen.
  const first = rowOf(page, SLOTS[0] ?? '');
  await first.scrollIntoViewIfNeeded();
  await expect(first.locator('[data-ready], .rb-docthumb-none')).toBeVisible({ timeout: 30_000 });
  for (const slot of SLOTS) {
    await rowOf(page, slot).scrollIntoViewIfNeeded();
    // A row loads when the browser draws it on the screen: a scroll by hand takes more than 1 frame.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
  }
}

/** The colour of the middle of a canvas. */
const middleOf = (canvas: Locator): Promise<number[]> =>
  canvas.evaluate((node) => {
    const element = node as HTMLCanvasElement;
    const data = element
      .getContext('2d')
      ?.getImageData(Math.floor(element.width / 2), Math.floor(element.height / 2), 1, 1).data;
    return [...(data ?? [])];
  });

test('TC-R1-153-44 -45 -50 10 JPEG files: 1 link and 1 load for each row on the screen, no pdf.js', async ({
  page,
  drives,
  apply,
  upload,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(10_000);
  await page.setViewportSize(V390);
  await manyDraft(page, drives, apply, upload, Array(10).fill(JPEG) as Uint8Array[]);
  const traffic = trafficOf(page);
  let bytes = 0;
  page.on('response', (response) => {
    if (response.url().includes('X-Amz-Signature')) {
      void response.body().then((body) => (bytes += body.length));
    }
  });
  await upload.uploadStep(page, MANY);
  await page.waitForLoadState('networkidle');
  const documents = (): number => traffic.links.filter((path) => path.includes('document.')).length;
  // The first screen shows the photo card: no document row is on the screen.
  expect(documents()).toBe(0);
  await scrollToAll(page);
  await expect(pictures(page)).toHaveCount(10);
  expect(documents()).toBe(10);
  await openOf(page, SLOTS[3] ?? '').click();
  await expect(page.getByRole('dialog').locator('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await scrollToAll(page);
  expect(documents()).toBe(10);
  // The photo and the signature have their own link and picture (R1-15).
  expect(traffic.loads.length).toBe(12);
  expect(traffic.pdfjs).toEqual([]);
  console.log(`TC-R1-153-44: ${String(documents())} links, ${String(bytes)} bytes of the store`);
  // The HTML of the server has no signed link.
  const html = await (await page.request.get(`/drives/${MANY}/apply?section=uploads`)).text();
  expect(html).not.toMatch(/X-Amz|Signature=/);
  // The logs of the portal and of the API have no signed link after the 10 previews.
  const logs = await readLogs();
  expect(logs.join('')).toContain('/link');
  for (const log of logs) expect(log).not.toMatch(/X-Amz|Signature=/);
});

for (const [name, size] of [
  ['390 px', V390],
  ['1280 px', V1280],
] as const) {
  test(`TC-R1-153-45 -46 the larger view of a PDF with the keyboard, at ${name}`, async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    page.setDefaultTimeout(10_000);
    await page.setViewportSize(size);
    await manyDraft(page, drives, apply, upload, [PDF_3, JPEG]);
    const traffic = trafficOf(page);
    await upload.uploadStep(page, MANY);
    await rowOf(page, SLOTS[0] ?? '').scrollIntoViewIfNeeded();
    await expect(pictures(page).first()).toBeVisible();
    expect(await page.evaluate(findReflowProblems, size.width)).toEqual([]);
    expect(traffic.pdfjs.length).toBeGreaterThan(0);
    const opener = openOf(page, SLOTS[0] ?? '');
    await opener.focus();
    const before = traffic.links.length;
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    const canvas = dialog.locator('canvas[data-ready]');
    await expect(canvas).toBeVisible();
    await expect(dialog).toContainText('Page 1 of 3');
    const width = async () => (await canvas.boundingBox())?.width ?? 0;
    const first = await width();
    expect(await axeViolations(page)).toEqual([]);
    expect(await page.evaluate(findReflowProblems, size.width)).toEqual([]);
    await dialog.getByRole('button', { name: 'Zoom in' }).press('Enter');
    await expect.poll(width).toBeGreaterThan(first * 1.3);
    await dialog.getByRole('button', { name: 'Zoom out' }).press('Enter');
    await expect.poll(width).toBeLessThan(first * 1.1);
    await dialog.getByRole('button', { name: 'Next page' }).press('Enter');
    await dialog.getByRole('button', { name: 'Next page' }).press('Enter');
    await expect(dialog).toContainText('Page 3 of 3');
    const download = page.waitForEvent('download');
    await dialog.getByRole('link', { name: /^Download/ }).press('Enter');
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
    // The focus stays in the window.
    for (let n = 0; n < 12; n += 1) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(traffic.links.length).toBe(before);
  });
}

test('TC-R1-153-47 -49 files that a preview must not trust; the submit works', async ({
  page,
  drives,
  apply,
  upload,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(10_000);
  await page.setViewportSize(V1280);
  const files = [PDF_SCRIPT, PDF_BROKEN, PDF_JPEG_2000, JPEG_100_MP, PDF_3];
  await manyDraft(page, drives, apply, upload, [
    ...files,
    ...(Array(5).fill(JPEG) as Uint8Array[]),
  ]);
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  const refused: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) refused.push(message.text());
  });
  await upload.uploadStep(page, MANY);
  await scrollToAll(page);
  await expect(pictures(page)).toHaveCount(8);
  for (const n of [1, 3]) {
    await expect(rowOf(page, SLOTS[n] ?? '')).toContainText('There is no preview of this file.');
  }
  const red = await middleOf(rowOf(page, SLOTS[2] ?? '').locator('canvas'));
  expect(red[0]).toBeGreaterThan(150);
  expect(red[1]).toBeLessThan(80);
  expect(await page.evaluate(() => 'prbScriptRan' in globalThis)).toBe(false);
  expect(dialogs).toEqual([]);
  expect(refused).toEqual([]);
  await expect(main(page).getByRole('button', { name: /^Download/ })).toHaveCount(10);
  await main(page).getByRole('button', { name: 'Save and continue' }).click();
  await expect(submitButton(page)).toBeVisible();
  // The preview check has the same pictures, from the memory of the page.
  await scrollToAll(page);
  await expect(pictures(page)).toHaveCount(8);
  await openOf(page, SLOTS[4] ?? '').click();
  await expect(page.getByRole('dialog')).toContainText('Page 1 of 3');
  await page.keyboard.press('Escape');
  for (const box of await main(page).locator('input[type="checkbox"]').all()) await box.check();
  await main(page).getByRole('textbox', { name: 'Place' }).fill('Kolkata');
  expect(await submitAndWait(page, 'Submit application', MANY)).toBe(200);
  await page.goto(`/drives/${MANY}/apply`);
  await rowOf(page, SLOTS[4] ?? '').scrollIntoViewIfNeeded();
  await openOf(page, SLOTS[4] ?? '').click();
  await expect(page.getByRole('dialog')).toContainText('Page 1 of 3');
});

test('TC-R1-153-48 10 documents on a slow phone', async ({ page, drives, apply, upload }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(10_000);
  await page.setViewportSize(V390);
  await manyDraft(page, drives, apply, upload, [
    ...(Array(5).fill(JPEG) as Uint8Array[]),
    ...(Array(5).fill(PDF_3) as Uint8Array[]),
  ]);
  await page.addInitScript(() => {
    const blocks: number[] = [];
    Object.assign(globalThis, { prbBlocks: blocks });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) blocks.push(entry.duration);
    }).observe({ type: 'longtask', buffered: true });
  });
  await slowPhone(page, 6);
  await upload.uploadStep(page, MANY);
  await page.evaluate(() => {
    (globalThis as unknown as { prbBlocks: number[] }).prbBlocks.length = 0;
  });
  const start = Date.now();
  await scrollToAll(page);
  await expect(pictures(page)).toHaveCount(10, { timeout: 60_000 });
  const time = Date.now() - start;
  const longest = await page.evaluate(() =>
    Math.max(0, ...(globalThis as unknown as { prbBlocks: number[] }).prbBlocks),
  );
  console.log(
    `TC-R1-153-48: 10 pictures in ${String(time)} ms, longest block ${longest.toFixed(0)} ms (CPU / 6)`,
  );
  expect(longest).toBeLessThan(1000);
});
