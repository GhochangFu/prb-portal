// The accessibility of the upload step (R1-15, TC-R1-15-67, Accessibility.md): axe (WCAG 2.1 AA)
// in the states empty, crop dialog (photo and signature), uploading (the PUT to the file store is
// held by page.route), done, error (a browser check, and a cut upload with "Try again"), and the
// files of a closed drive (ReadOnlyFiles); at 1280 px, at 320 px and with the text size A+ and the
// zoom of 200 % (a viewport of half the width). In each state: no horizontal scroll and each
// button is 48 x 48 CSS px or more.
import { GIF } from '@prb/files/test-support';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, V320 } from '../../helpers';
import { ORIGIN } from '../world';
import { FILES_ORIGIN, P1, T1, expect, pngFile, test } from './upload-world';

const STEP = '/drives/wbp_cons_2024/apply?section=uploads';
/** 1 second after closesAt of wbp_cons_2024 (2024-04-05T23:59:59+05:30). */
const CLOSED = '2024-04-05T18:30:00.000Z';

interface Size {
  name: string;
  viewport: { width: number; height: number };
  /** The text size cookie (A+ is 120). */
  textSize?: '120';
}

const SIZES: readonly Size[] = [
  { name: '1280 px', viewport: { width: 1280, height: 900 } },
  { name: '320 px', viewport: V320 },
  // 1280 x 900 CSS px at 200 % is 640 x 450.
  { name: '200 % with A+', viewport: { width: 640, height: 450 }, textSize: '120' },
];

function main(page: Page): Locator {
  return page.getByRole('main');
}

/** The FileUpload of a slot, by its title. */
function field(page: Page, title: string): Locator {
  return main(page)
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
}

function cropDialog(page: Page, title: string): Locator {
  const name = title === 'Photograph' ? 'Crop the photo' : 'Crop the signature';
  return page.getByRole('dialog', { name, exact: true });
}

// Each visible button of the main part and of an open dialog that is smaller than 48 x 48 CSS px.
function smallButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const roots = [document.querySelector('main'), document.querySelector('dialog[open]')];
    const small: string[] = [];
    for (const root of roots) {
      if (root === null) continue;
      for (const button of Array.from(root.querySelectorAll('button, label.rb-btn, a.rb-btn'))) {
        const box = button.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) continue;
        if (box.width < 48 || box.height < 48) {
          const name = button.textContent.trim();
          small.push(
            `${name}: ${String(Math.round(box.width))} x ${String(Math.round(box.height))}`,
          );
        }
      }
    }
    return small;
  });
}

// axe, the horizontal scroll and the size of the buttons, in 1 state.
async function checkState(page: Page, size: Size, state: string): Promise<void> {
  const label = `${size.name}, ${state}`;
  expect.soft(await axeViolations(page), label).toStrictEqual([]);
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect.soft(widths.scroll, `${label}: horizontal scroll`).toBeLessThanOrEqual(widths.client);
  expect
    .soft(await page.evaluate(findReflowProblems, size.viewport.width), `${label}: reflow`)
    .toStrictEqual([]);
  expect.soft(await smallButtons(page), `${label}: buttons of 48 x 48`).toStrictEqual([]);
}

test.describe('the accessibility of the upload step', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  for (const size of SIZES) {
    test(`TC-R1-15-67 the upload step has no axe violation and fits 320 px (${size.name})`, async ({
      page,
      context,
      world,
      drives,
      upload,
    }) => {
      test.setTimeout(240_000);
      await setDisplayCookies(
        context,
        { theme: 'light', ...(size.textSize === undefined ? {} : { size: size.textSize }) },
        ORIGIN,
      );
      await page.setViewportSize(size.viewport);
      const input = await drives.cand(page, P1);
      await upload.fullDraft(page);
      await upload.uploadStep(page);
      if (size.textSize !== undefined) {
        await expect(page.locator('html')).toHaveAttribute('data-text-size', size.textSize);
      }
      const photo = field(page, 'Photograph');
      const signature = field(page, 'Signature');

      // Empty.
      await expect(photo).toHaveAttribute('data-state', 'empty');
      await checkState(page, size, 'empty');

      // The crop dialog of the photo and of the signature; Cancel closes each.
      for (const [title, file] of [
        ['Photograph', pngFile(1000, 1000)],
        ['Signature', pngFile(1400, 400)],
      ] as const) {
        await field(page, title).locator('input[type="file"]').setInputFiles(file);
        const dialog = cropDialog(page, title);
        await expect(dialog).toBeVisible();
        await checkState(page, size, `crop dialog, ${title}`);
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(dialog).toBeHidden();
      }

      // Uploading: the PUT of the photo waits until the check of the state is done. Then the
      // first PUT of the signature is cut.
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let puts = 0;
      await page.route(`${FILES_ORIGIN}/**`, async (route) => {
        if (route.request().method() === 'PUT') {
          puts += 1;
          if (puts === 1) await held;
          if (puts === 2) {
            await route.abort('connectionreset');
            return;
          }
        }
        await route.continue();
      });
      await photo.locator('input[type="file"]').setInputFiles(pngFile(1000, 1000));
      await cropDialog(page, 'Photograph').getByRole('button', { name: 'Use this photo' }).click();
      await expect(photo).toHaveAttribute('data-state', 'uploading');
      await expect.poll(() => puts).toBe(1);
      await checkState(page, size, 'uploading');
      release();

      // Done.
      await expect(photo).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
      await expect(photo.locator('img')).toBeVisible();
      await checkState(page, size, 'done');

      // Error of the browser check: a GIF for the signature.
      await signature.locator('input[type="file"]').setInputFiles({
        name: 'signature.gif',
        mimeType: 'image/gif',
        buffer: Buffer.from(GIF(350, 90, 20480)),
      });
      await expect(
        signature.getByText('Choose a JPEG or PNG image.', { exact: true }),
      ).toBeVisible();
      await expect(signature).toHaveAttribute('data-state', 'error');
      await checkState(page, size, 'error of the browser check');

      // Error of a cut upload, with "Try again".
      await signature.locator('input[type="file"]').setInputFiles(pngFile(1400, 400));
      await cropDialog(page, 'Signature')
        .getByRole('button', { name: 'Use this signature' })
        .click();
      const retry = signature.getByRole('button', { name: 'Try again', exact: true });
      await expect(retry).toBeVisible({ timeout: 30_000 });
      await expect(signature).toHaveAttribute('data-state', 'error');
      await checkState(page, size, 'error with Try again');
      await retry.click();
      await expect(signature).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
      await checkState(page, size, 'done, 2 files');

      // The files of a closed drive (ReadOnlyFiles): a new session at the new time.
      await page.unrouteAll({ behavior: 'wait' });
      await drives.setClock(CLOSED);
      await world.logIn(page, input);
      await page.goto(STEP);
      const files = main(page).locator('.rb-files');
      await expect(files.locator('img')).toHaveCount(2);
      await expect
        .poll(() =>
          files
            .locator('img')
            .evaluateAll((images) =>
              images.map((image) => (image as HTMLImageElement).naturalWidth > 0),
            ),
        )
        .toEqual([true, true]);
      await checkState(page, size, 'files of a closed drive');
    });
  }
});
