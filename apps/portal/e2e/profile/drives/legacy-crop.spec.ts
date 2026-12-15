// R1-60 in the browser: the additions of the crop window (revamp §8.5, lead decision L8): the turn
// by 90° with its exact output, Reset, the keys [ ] and 0 beside the R1-15 keys, the guide (an oval
// for the photo, a base line for the signature) that is not in the JPEG, the live preview at the
// real print size, and the applicant name, the caution and a help text for each kind. Group G of
// the test-case file.
import { createHash } from 'node:crypto';
import { t } from '@prb/ui';
import { contrastRatio } from '@prb/ui/testing';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { THEMES, V1280, V320, V390, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { boxOf, cutTexts, draftD3 } from './layout-world';
import { QUARTERS, U, card, quartersPng } from './legacy-world';
import { P1, T1, expect, test, type Upload } from './upload-world';

type Lang = 'en' | 'bn';
type Kind = 'photo' | 'signature';

/** The print sizes of the test-case file (96 CSS px for each inch). */
const PRINT = {
  photo: { width: 132.28, height: 170.08 },
  signature: { width: 347.72, height: 90.71 },
} as const;

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

/** The crop dialog of a kind, by its name. */
function cropDialog(page: Page, kind: Kind, lang: Lang = 'en'): Locator {
  const key = kind === 'photo' ? 'upload.crop.title' : 'upload.crop.titleSignature';
  return page.getByRole('dialog', { name: t(lang, key), exact: true });
}

/** Opens U and waits for the 2 cards. */
async function openStep(page: Page, lang: Lang = 'en'): Promise<void> {
  await page.goto(`${prefix(lang)}${U}`);
  await expect(card(page, 'photo', lang)).toBeVisible();
  await expect(card(page, 'signature', lang)).toBeVisible();
}

/** Chooses PNG1000 in the card of the kind and waits for the crop dialog. */
async function openCrop(page: Page, kind: Kind, lang: Lang = 'en'): Promise<Locator> {
  await card(page, kind, lang).locator('input[type="file"]').setInputFiles(quartersPng());
  const dialog = cropDialog(page, kind, lang);
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('canvas.rb-crop-canvas')).toBeFocused();
  return dialog;
}

/** Closes the crop dialog with Cancel. */
async function cancelCrop(page: Page, kind: Kind, lang: Lang = 'en'): Promise<void> {
  const dialog = cropDialog(page, kind, lang);
  await dialog.getByRole('button', { name: t(lang, 'upload.crop.cancel'), exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The pixels of a canvas as a data URL. */
function pixelsOf(canvas: Locator): Promise<string> {
  return canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The bytes of the newest checked photo of the drive. */
async function newestPhoto(upload: Upload): Promise<Uint8Array> {
  const checked = (await upload.fileRows()).filter(
    (row) => row.state === 'checked' && row.slot === 'photo',
  );
  const last = checked.at(-1);
  if (last === undefined) throw new Error('no checked photo');
  const stored = await upload.object(String(last.object_key));
  if (stored === undefined) throw new Error('no stored object');
  return stored;
}

/** "Use this photo" and the answer of the confirm. */
async function usePhoto(page: Page): Promise<number> {
  const dialog = cropDialog(page, 'photo');
  const confirm = page.waitForResponse(
    (res) => res.request().method() === 'POST' && /\/files\/[^/]+\/confirm$/.test(res.url()),
    { timeout: 30_000 },
  );
  await dialog.getByRole('button', { name: 'Use this photo', exact: true }).click();
  await expect(dialog).toBeHidden();
  return (await confirm).status();
}

/** A new account in the same context: the cookies of the session go. */
async function newAccount(context: BrowserContext): Promise<void> {
  await context.clearCookies();
}

test.describe('R1-60 the crop window additions', () => {
  test.beforeEach(async ({ drives, page }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-60-29 the rotated output has the exact size and the right pixels', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    await openStep(page);
    const dialog = await openCrop(page, 'photo');
    await dialog.getByRole('button', { name: 'Rotate right', exact: true }).click();
    expect(await usePhoto(page)).toBe(200);

    const checked = (await upload.fileRows()).filter((row) => row.state === 'checked');
    expect(checked).toHaveLength(1);
    const size = Number(checked[0]?.size_bytes);
    expect(size).toBeGreaterThanOrEqual(10240);
    expect(size).toBeLessThanOrEqual(51200);
    const stored = await newestPhoto(upload);
    expect(stored.length).toBe(size);

    // Decode the JPEG in the page: its size and the mean colours of 2 areas of 20 x 20 px.
    const decoded = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no context');
      context.drawImage(bitmap, 0, 0);
      const mean = (x: number, y: number): number[] => {
        const data = context.getImageData(x, y, 20, 20).data;
        let red = 0;
        let green = 0;
        let blue = 0;
        for (let index = 0; index < data.length; index += 4) {
          red += data[index] ?? 0;
          green += data[index + 1] ?? 0;
          blue += data[index + 2] ?? 0;
        }
        const sum = [red, green, blue];
        return sum.map((value) => value / 400);
      };
      return {
        width: bitmap.width,
        height: bitmap.height,
        topLeft: mean(10, 10),
        topRight: mean(108, 10),
      };
    }, Buffer.from(stored).toString('base64'));
    expect([decoded.width, decoded.height]).toEqual([138, 177]);
    // After a turn of 90° to the right: the bottom-left quarter (blue) is at the top left, the
    // top-left quarter (red) is at the top right.
    const [, , blue] = QUARTERS;
    const [red] = QUARTERS;
    for (const [index, value] of decoded.topLeft.entries()) {
      expect(
        Math.abs(value - (blue?.[index] ?? 0)),
        `top left ${String(index)}`,
      ).toBeLessThanOrEqual(40);
    }
    for (const [index, value] of decoded.topRight.entries()) {
      expect(
        Math.abs(value - (red?.[index] ?? 0)),
        `top right ${String(index)}`,
      ).toBeLessThanOrEqual(40);
    }
  });

  test('TC-R1-60-30 Reset gives the start state', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    const dialog = await openCrop(page, 'photo');
    const canvas = dialog.locator('canvas.rb-crop-canvas');
    const start = await pixelsOf(canvas);
    await page.keyboard.press('[');
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    for (let index = 0; index < 10; index += 1) await page.keyboard.press('ArrowLeft');
    await expect.poll(() => pixelsOf(canvas)).not.toBe(start);
    const reset = dialog.getByRole('button', { name: 'Reset', exact: true });
    await reset.click();
    await expect.poll(() => pixelsOf(canvas)).toBe(start);
    await expect(reset).toBeFocused();
    await expect(page.locator('#rb-apply-live')).toHaveText('');
    await expect(dialog.locator('[aria-live], [role="status"], [role="alert"]')).toHaveCount(0);
  });

  test('TC-R1-60-31 the rotate keys; the R1-15 keys stay', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    let dialog = await openCrop(page, 'photo');
    const canvas = dialog.locator('canvas.rb-crop-canvas');
    const start = await pixelsOf(canvas);
    await expect(dialog).toContainText(t('en', 'upload.crop.keysAll'));

    await page.keyboard.press(']');
    await expect.poll(() => pixelsOf(canvas), ']').not.toBe(start);
    const right = await pixelsOf(canvas);
    await page.keyboard.press('[');
    await expect.poll(() => pixelsOf(canvas), '[ after ]').toBe(start);
    await page.keyboard.press('[');
    await expect.poll(() => pixelsOf(canvas), '[').not.toBe(start);
    expect(await pixelsOf(canvas), '[ is not ]').not.toBe(right);
    await page.keyboard.press('0');
    await expect.poll(() => pixelsOf(canvas), '0').toBe(start);

    // The R1-15 keys.
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => pixelsOf(canvas), 'ArrowLeft').not.toBe(start);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => pixelsOf(canvas), 'ArrowRight').toBe(start);
    await page.keyboard.press('+');
    await expect.poll(() => pixelsOf(canvas), '+').not.toBe(start);
    const zoomed = await pixelsOf(canvas);
    await page.keyboard.press('-');
    await expect.poll(() => pixelsOf(canvas), '-').not.toBe(zoomed);
    await page.keyboard.press('0');
    await expect.poll(() => pixelsOf(canvas), '0 again').toBe(start);

    // The 3 buttons: a visible text, 24 x 24 px or more (44 x 44 px on a phone).
    for (const [viewport, least] of [
      [V1280, 24],
      [V390, 44],
    ] as const) {
      await page.setViewportSize(viewport);
      for (const name of ['Rotate left', 'Rotate right', 'Reset']) {
        const button = dialog.getByRole('button', { name, exact: true });
        await expect(button).toBeVisible();
        await expect(button).toHaveText(name);
        const box = await boxOf(button);
        expect(box.width, `${name} ${String(viewport.width)}`).toBeGreaterThanOrEqual(least);
        expect(box.height, `${name} ${String(viewport.width)}`).toBeGreaterThanOrEqual(least);
      }
    }
    await page.setViewportSize(V1280);
    await cancelCrop(page, 'photo');
    dialog = await openCrop(page, 'signature');
    await expect(dialog).toContainText(t('en', 'upload.crop.keysAll'));
  });

  test('TC-R1-60-32 the oval and the base line', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await draftD3(page, drives, apply);
    await openStep(page);

    // Photo: an oval on the horizontal centre of the frame, inside the frame.
    let dialog = await openCrop(page, 'photo');
    let canvas = dialog.locator('canvas.rb-crop-canvas');
    let guide = dialog.locator('svg.rb-crop-guide');
    await expect(guide).toHaveCount(1);
    await expect(guide).toHaveAttribute('aria-hidden', 'true');
    const frame = await boxOf(canvas);
    const oval = await boxOf(guide.locator('ellipse'));
    expect(
      Math.abs((oval.left + oval.right) / 2 - (frame.left + frame.right) / 2),
    ).toBeLessThanOrEqual(1);
    expect(oval.width).toBeGreaterThan(frame.width / 2);
    expect(oval.left).toBeGreaterThanOrEqual(frame.left - 0.5);
    expect(oval.right).toBeLessThanOrEqual(frame.right + 0.5);
    expect(oval.top).toBeGreaterThanOrEqual(frame.top - 0.5);
    expect(oval.bottom).toBeLessThanOrEqual(frame.bottom + 0.5);
    await cancelCrop(page, 'photo');

    // Signature: a line at 75 % of the frame height.
    dialog = await openCrop(page, 'signature');
    canvas = dialog.locator('canvas.rb-crop-canvas');
    guide = dialog.locator('svg.rb-crop-guide');
    await expect(guide).toHaveAttribute('aria-hidden', 'true');
    const signFrame = await boxOf(canvas);
    const line = await boxOf(guide.locator('line'));
    expect(Math.abs(line.top - (signFrame.top + signFrame.height * 0.75))).toBeLessThanOrEqual(1);
    expect(line.width).toBeGreaterThan(signFrame.width / 2);
    await cancelCrop(page, 'signature');

    // 3:1 or more on the white ground of the frame in each theme (WCAG 1.4.11).
    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      await openStep(page);
      for (const kind of ['photo', 'signature'] as const) {
        dialog = await openCrop(page, kind);
        const mark = dialog.locator(`svg.rb-crop-guide ${kind === 'photo' ? 'ellipse' : 'line'}`);
        const stroke = await mark.evaluate((element) => getComputedStyle(element).stroke);
        expect
          .soft(contrastRatio(stroke, '#ffffff'), `${theme} ${kind} ${stroke}`)
          .toBeGreaterThanOrEqual(3);
        expect
          .soft(
            await mark.evaluate((element) => getComputedStyle(element).fill),
            `${theme} ${kind} fill`,
          )
          .toBe('none');
        await cancelCrop(page, kind);
      }
    }
    await setDisplayCookies(context, { theme: 'light' }, ORIGIN);

    // The guide is not in the pixels: the canvas is the same with the guide removed.
    await openStep(page);
    dialog = await openCrop(page, 'photo');
    canvas = dialog.locator('canvas.rb-crop-canvas');
    const withGuide = await pixelsOf(canvas);
    await dialog.locator('svg.rb-crop-guide').evaluate((element) => {
      element.remove();
    });
    expect(await pixelsOf(canvas)).toBe(withGuide);
    await cancelCrop(page, 'photo');

    // The JPEG with the guide and the JPEG of a second account with the guide removed.
    await openCrop(page, 'photo');
    expect(await usePhoto(page)).toBe(200);
    const first = sha256(await newestPhoto(upload));
    await newAccount(context);
    await draftD3(page, drives, apply, P1);
    await openStep(page);
    dialog = await openCrop(page, 'photo');
    await dialog.locator('svg.rb-crop-guide').evaluate((element) => {
      element.remove();
    });
    expect(await usePhoto(page)).toBe(200);
    expect(sha256(await newestPhoto(upload))).toBe(first);
  });

  test('TC-R1-60-33 the live preview at the real print size', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(context, { size }, ORIGIN);
      await openStep(page);
      for (const kind of ['photo', 'signature'] as const) {
        const label = `${kind} ${size}`;
        const dialog = await openCrop(page, kind);
        const preview = dialog.getByRole('img', { name: 'Print size preview', exact: true });
        await expect(preview, label).toHaveClass(/\brb-crop-print\b/);
        await expect(dialog.locator('figcaption'), label).toHaveText('Print size preview');
        const box = await boxOf(preview);
        expect(
          Math.abs(box.width - PRINT[kind].width),
          `${label} width ${String(box.width)}`,
        ).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(box.height - PRINT[kind].height),
          `${label} height ${String(box.height)}`,
        ).toBeLessThanOrEqual(0.5);
        await expect(dialog.getByText('Shown smaller than the print size'), label).toBeHidden();
        const before = await pixelsOf(preview);
        await page.keyboard.press(kind === 'photo' ? 'ArrowLeft' : '+');
        await expect.poll(() => pixelsOf(preview), label).not.toBe(before);
        await cancelCrop(page, kind);
      }
    }
  });

  test('TC-R1-60-34 the name, the caution and a help text for each kind', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    for (const lang of ['en', 'bn'] as const) {
      await openStep(page, lang);
      for (const kind of ['photo', 'signature'] as const) {
        const label = `${lang} ${kind}`;
        const dialog = await openCrop(page, kind, lang);
        await expect(dialog.locator('.rb-crop-name'), label).toHaveText(
          t(lang, 'upload.applicantName', { name: 'ANANYA MONDAL' }),
        );
        const cardCaution = await page.locator(`#rb-upload-${kind}-caution`).innerText();
        // The crop window says "frame": it has no white box (lead review).
        const box = { en: ['white box', 'frame'], bn: ['সাদা বাক্সের', 'ফ্রেমের'] } as const;
        await expect(dialog.locator('.rb-crop-caution'), label).toHaveText(
          cardCaution.replace(box[lang][0], box[lang][1]),
        );
        const help = t(
          lang,
          kind === 'photo' ? 'upload.crop.helpPhoto' : 'upload.crop.helpSignature',
        );
        await expect(dialog.getByText(help, { exact: true }), label).toBeVisible();
        await expect(dialog, label).not.toContainText('face or signature');
        await cancelCrop(page, kind, lang);
      }
    }

    // 320 px with A+: no horizontal scroll, the signature preview fits, no button is cut.
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    await page.setViewportSize(V320);
    await openStep(page);
    const dialog = await openCrop(page, 'signature');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const body = await boxOf(dialog.locator('.rb-modal-body'));
    const preview = await boxOf(dialog.locator('canvas.rb-crop-print'));
    expect(preview.width).toBeLessThanOrEqual(body.width);
    expect(preview.right).toBeLessThanOrEqual(320);
    const ratio = preview.width / preview.height;
    expect(
      Math.abs(ratio / (PRINT.signature.width / PRINT.signature.height) - 1),
    ).toBeLessThanOrEqual(0.01);
    await expect(
      dialog.getByText('Shown smaller than the print size', { exact: true }),
    ).toBeVisible();
    expect(await cutTexts(page, 'dialog[open] button')).toEqual([]);
    const outside = await dialog.evaluate(
      (element) =>
        Array.from(element.querySelectorAll('button')).filter((button) => {
          const box = button.getBoundingClientRect();
          return box.left < 0 || box.right > window.innerWidth;
        }).length,
    );
    expect(outside, 'buttons outside the screen').toBe(0);
  });
});
