// The crop of the photo in the browser (R1-15, design §12.1): the crop dialog with the pointer
// and with the keyboard only, the JPEG of the browser at the pixel size of the drive, and the
// stored object.
import { readJpegSize } from '@prb/files';
import type { Locator, Page } from '@playwright/test';
import { P1, T1, expect, pngFile, test } from './upload-world';

const PHOTO_TITLE = 'Photograph';

/** The FileUpload of a slot, by its title. */
function field(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
}

function cropDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Crop the photo' });
}

// The focus is in the open crop dialog.
function focusInDialog(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.closest('dialog[open]') != null);
}

// The focus is on the file input (the choose button) of the field with the title.
function focusOnChooser(page: Page, title: string): Promise<boolean> {
  return page.evaluate((name) => {
    const active = document.activeElement;
    if (active === null || !active.matches('input[type="file"]')) return false;
    const box = active.closest('.rb-upload');
    return box?.querySelector('.rb-upload-title')?.textContent.startsWith(name) === true;
  }, title);
}

test.describe('the crop of the photo', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-15-60 crops a photo in the browser and uploads it', async ({
    page,
    drives,
    upload,
  }) => {
    test.setTimeout(90_000);
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page);
    const photo = field(page, PHOTO_TITLE);
    await expect(photo).toHaveAttribute('data-state', 'empty');
    await photo.locator('input[type="file"]').setInputFiles(pngFile(1000, 1000));

    const dialog = cropDialog(page);
    await expect(dialog).toBeVisible();
    // Move the picture with the pointer, then zoom.
    // R1-60 (revamp §8.5): the dialog has a print size preview canvas too; this is the crop area.
    const canvas = dialog.getByRole('application', { name: 'Crop area' });
    const box = await canvas.boundingBox();
    if (box === null) throw new Error('no canvas box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 20, { steps: 5 });
    await page.mouse.up();
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await dialog.getByRole('button', { name: 'Use this photo' }).click();
    await expect(dialog).toBeHidden();

    await expect(photo).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
    await expect(photo.locator('.rb-upload-file')).toHaveText(/^Photograph, \d+ KB$/);
    const preview = photo.locator('img');
    await expect
      .poll(() =>
        preview.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]),
      )
      .toEqual([138, 177]);
    expect(await preview.getAttribute('src')).toMatch(/^blob:/);

    const checked = (await upload.fileRows()).filter((row) => row.state === 'checked');
    expect(checked.map((row) => [row.slot, row.content_type])).toEqual([['photo', 'image/jpeg']]);
    const stored = await upload.object(String(checked[0]?.object_key));
    if (stored === undefined) throw new Error('no stored object');
    expect(readJpegSize(stored)).toEqual({ ok: true, widthPx: 138, heightPx: 177 });
    expect(stored.length).toBeGreaterThanOrEqual(10240);
    expect(stored.length).toBeLessThanOrEqual(51200);
    expect(checked[0]?.size_bytes).toBe(stored.length);
  });

  test('TC-R1-15-61 the crop works with the keyboard only', async ({ page, drives, upload }) => {
    test.setTimeout(90_000);
    const keyboard = page.keyboard;

    // Tab until the focus is on the file input of the photo.
    async function tabToChooser(): Promise<void> {
      for (let index = 0; index < 60; index += 1) {
        await keyboard.press('Tab');
        if (await focusOnChooser(page, PHOTO_TITLE)) return;
      }
      throw new Error('the focus did not reach the chooser of the photo');
    }

    // Enter on the chooser, then the file of the file chooser.
    async function chooseWithEnter(): Promise<void> {
      const chooser = page.waitForEvent('filechooser');
      await keyboard.press('Enter');
      await (await chooser).setFiles(pngFile(1000, 1000));
    }

    // A listener from the start: the browser gives each file chooser to the test, also one that
    // opens before the wait below starts.
    page.on('filechooser', () => undefined);
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page);
    const photo = field(page, PHOTO_TITLE);
    const dialog = cropDialog(page);

    await tabToChooser();
    await chooseWithEnter();
    await expect(dialog).toBeVisible();
    expect(await focusInDialog(page)).toBe(true);
    for (const key of ['ArrowLeft', 'ArrowUp', 'Shift+ArrowRight', '+', '+', '-', 'ArrowDown']) {
      await keyboard.press(key);
      expect(await focusInDialog(page), key).toBe(true);
    }
    await keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(photo).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
    // After the confirm, the focus is on the choose button ("Replace" now).
    await expect.poll(() => focusOnChooser(page, PHOTO_TITLE)).toBe(true);

    // Open the crop again with "Replace" and close it with Escape.
    await chooseWithEnter();
    await expect(dialog).toBeVisible();
    expect(await focusInDialog(page)).toBe(true);
    await keyboard.press('Tab');
    expect(await focusInDialog(page)).toBe(true);
    await keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await focusOnChooser(page, PHOTO_TITLE)).toBe(true);
    // The file stays: 1 checked photo.
    await expect(photo).toHaveAttribute('data-state', 'done');
    const checked = (await upload.fileRows()).filter((row) => row.state === 'checked');
    expect(checked).toHaveLength(1);
  });
});
