// The accessibility of the upload step (R1-15, TC-R1-15-67, Accessibility.md): axe (WCAG 2.1 AA)
// in the states empty, crop dialog (photo and signature), uploading (the PUT to the file store is
// held by page.route), done, error (a browser check, and a cut upload with "Try again"), and the
// files of a closed drive (ReadOnlyFiles); at 1280 px, at 320 px and with the text size A+ and the
// zoom of 200 % (a viewport of half the width). In each state: no horizontal scroll and each
// button is 44 x 44 CSS px or more on a phone (a viewport under 768 px) and 24 x 24 CSS px or more on
// a desktop (R1-60: the step is in the compact step card, revamp §6.3).
import { GIF } from '@prb/files/test-support';
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, V320 } from '../../helpers';
import { ORIGIN } from '../world';
import {
  DBW,
  DOCS,
  FILES_ORIGIN,
  P1,
  P7,
  T1,
  T_DOCS,
  expect,
  notPdfFile,
  pdfFile,
  pngFile,
  test,
} from './upload-world';

const STEP = '/drives/wbp_cons_2024/apply?section=uploads';
/** The card title of the signature (R1-60 P9, revamp §8.2). */
const SIGNATURE = 'Full signature in longhand';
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

/** The smallest button of a viewport (revamp §6.3): 44 px on a phone, 24 px on a desktop. */
function minTarget(width: number): number {
  return width < 768 ? 44 : 24;
}

// Each visible button of the main part and of an open dialog that is smaller than min x min CSS px.
function smallButtons(page: Page, min: number): Promise<string[]> {
  return page.evaluate((least) => {
    const roots = [document.querySelector('main'), document.querySelector('dialog[open]')];
    const small: string[] = [];
    for (const root of roots) {
      if (root === null) continue;
      for (const button of Array.from(root.querySelectorAll('button, label.rb-btn, a.rb-btn'))) {
        const box = button.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) continue;
        if (box.width < least || box.height < least) {
          const name = button.textContent.trim();
          small.push(
            `${name}: ${String(Math.round(box.width))} x ${String(Math.round(box.height))}`,
          );
        }
      }
    }
    return small;
  }, min);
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
  const min = minTarget(size.viewport.width);
  expect
    .soft(await smallButtons(page, min), `${label}: buttons of ${String(min)} x ${String(min)}`)
    .toStrictEqual([]);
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
      const signature = field(page, SIGNATURE);

      // Empty.
      await expect(photo).toHaveAttribute('data-state', 'empty');
      await checkState(page, size, 'empty');

      // The missing files: the error summary and the error at each field.
      await main(page).getByRole('button', { name: 'Save and continue', exact: true }).click();
      await expect(main(page).locator('.rb-errsum')).toBeFocused();
      await expect(photo).toHaveAttribute('data-state', 'error');
      await checkState(page, size, 'missing files');

      // The crop dialog of the photo and of the signature; Cancel closes each.
      for (const [title, file] of [
        ['Photograph', pngFile(1000, 1000)],
        [SIGNATURE, pngFile(1400, 400)],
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
      await cropDialog(page, SIGNATURE).getByRole('button', { name: 'Use this signature' }).click();
      const retry = signature.getByRole('button', {
        name: `Try again: ${SIGNATURE}`,
        exact: true,
      });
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

// The dark theme with the Bengali texts (a11y gate N8): the states that have their own colours or
// texts, at 320 px with A+.
test.describe('the accessibility of the upload step in the dark theme and in Bengali', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-15-67 the upload step in the dark theme and in Bengali has no axe violation', async ({
    page,
    context,
    drives,
    upload,
  }) => {
    test.setTimeout(180_000);
    const size: Size = { name: 'dark, Bengali, 320 px with A+', viewport: V320, textSize: '120' };
    await setDisplayCookies(context, { theme: 'dark', size: '120' }, ORIGIN);
    await page.setViewportSize(size.viewport);
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page, DBW, 'bn');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const photo = field(page, 'ছবি');
    const signature = field(page, 'স্বাক্ষর');
    await expect(photo).toHaveAttribute('data-state', 'empty');
    await checkState(page, size, 'empty');

    await main(page)
      .getByRole('button', { name: t('bn', 'apply.saveContinue'), exact: true })
      .click();
    await expect(main(page).locator('.rb-errsum')).toBeFocused();
    await checkState(page, size, 'missing files');

    await photo.locator('input[type="file"]').setInputFiles(pngFile(1000, 1000));
    const dialog = page.getByRole('dialog', { name: t('bn', 'upload.crop.title'), exact: true });
    await expect(dialog).toBeVisible();
    await checkState(page, size, 'crop dialog');
    await dialog
      .getByRole('button', { name: t('bn', 'upload.crop.usePhoto'), exact: true })
      .click();
    await expect(photo).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
    await checkState(page, size, 'done');

    await signature.locator('input[type="file"]').setInputFiles({
      name: 'signature.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from(GIF(350, 90, 20480)),
    });
    await expect(signature.locator('.rb-error-msg')).toHaveText(
      t('bn', 'upload.error.source_type'),
    );
    await checkState(page, size, 'error of the browser check');
  });
});

// The document fields of t_docs_2024 (a11y gate N8): axe in the states missing, uploading, done
// and error, and the focus during and after the upload of a document (gate D2).
test.describe('the accessibility of the document fields', () => {
  test.beforeEach(async ({ drives, upload }) => {
    await upload.docsDrive();
    await drives.setClock(T_DOCS);
  });

  test('TC-R1-15-67 the document fields have no axe violation and keep the focus', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(180_000);
    const size: Size = { name: '320 px', viewport: V320 };
    await setDisplayCookies(context, { theme: 'light' }, ORIGIN);
    await page.setViewportSize(size.viewport);
    await drives.cand(page, P7);
    expect((await apply.draft(page, DOCS)).status()).toBe(201);
    await upload.uploadStep(page, DOCS);
    // A document is a row of the document table (R1-60, revamp §8.6).
    const admit = main(page)
      .locator('table.rb-doctable tbody tr')
      .filter({ has: page.getByRole('rowheader', { name: 'Madhyamik admit card', exact: true }) });
    const chooser = admit.locator('input[type="file"]');
    await checkState(page, size, 'empty');

    await main(page).getByRole('button', { name: 'Save and continue', exact: true }).click();
    await expect(admit.locator('.rb-error-msg')).toHaveText('Add: Madhyamik admit card');
    await checkState(page, size, 'missing files');

    // Uploading: the PUT waits until the checks are done.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let puts = 0;
    await page.route(`${FILES_ORIGIN}/**`, async (route) => {
      if (route.request().method() === 'PUT') {
        puts += 1;
        if (puts === 1) await held;
      }
      await route.continue();
    });
    await chooser.focus();
    await chooser.setInputFiles(pdfFile(204800));
    await expect(
      admit.getByRole('progressbar', { name: 'Uploading Madhyamik admit card', exact: true }),
    ).toBeVisible();
    await expect.poll(() => puts).toBe(1);
    // No chooser while the file goes up: the field keeps the focus.
    await expect(page.locator('[id="rb-upload-document.madhyamik_admit"]')).toBeFocused();
    await checkState(page, size, 'uploading');
    release();
    await expect(admit.getByText('Uploaded', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(chooser).toBeFocused();
    await expect(page.locator('#rb-apply-live')).toHaveText(/^Madhyamik admit card is saved, /);
    await checkState(page, size, 'done');

    // The check of the server refuses a file: the error, "Try again" and the focus.
    await chooser.setInputFiles(notPdfFile(204800, 'b.pdf'));
    await expect(admit.locator('.rb-error-msg')).toHaveText('This file is not a PDF.', {
      timeout: 30_000,
    });
    await expect(chooser).toBeFocused();
    await checkState(page, size, 'error of the server check');
  });
});
