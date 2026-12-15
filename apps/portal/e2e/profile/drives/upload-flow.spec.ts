// The upload step in the browser (R1-15): the progress on a slow line and 1 upload for 2 presses,
// "Try again" after a cut upload, the check of "Save and continue", the files after a new log-in,
// no key and no link in the HTML, the CSP, and the files of a closed drive.
import { J } from '@prb/files/test-support';
import type { Locator, Page, Request } from '@playwright/test';
import { ORIGIN } from '../world';
import { tickByApi } from './legacy-world';
import { FILES_ORIGIN, P1, T1, expect, pngFile, test, type Upload } from './upload-world';

const STEP = '/drives/wbp_cons_2024/apply?section=uploads';
// The card title of the signature (R1-60 P9, revamp §8.2).
const SIGNATURE = 'Full signature in longhand';

function main(page: Page): Locator {
  return page.getByRole('main');
}

/** The FileUpload of a slot, by its title. */
function field(page: Page, title: string): Locator {
  return main(page)
    .locator('.rb-upload')
    .filter({ has: page.locator('.rb-upload-title', { hasText: title }) });
}

// Chooses a picture for the field and presses the confirm button of the crop dialog.
async function cropAndUse(page: Page, title: string, file: ReturnType<typeof pngFile>) {
  await field(page, title).locator('input[type="file"]').setInputFiles(file);
  const photo = title === 'Photograph';
  const dialog = page.getByRole('dialog', {
    name: photo ? 'Crop the photo' : 'Crop the signature',
  });
  await expect(dialog).toBeVisible();
  const use = photo ? 'Use this photo' : 'Use this signature';
  await dialog.getByRole('button', { name: use }).click();
  await expect(dialog).toBeHidden();
}

// The requests of the page to the files routes of the API and to the file store.
function fileRequests(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/application/files') || request.url().startsWith(FILES_ORIGIN)) {
      list.push(request);
    }
  });
  return list;
}

// The photo and the signature through the API (no browser step).
async function bothFiles(page: Page, upload: Upload): Promise<void> {
  expect((await upload.apiUpload(page, 'photo', J(138, 177, 20480))).status()).toBe(200);
  expect((await upload.apiUpload(page, 'signature', J(350, 90, 15360))).status()).toBe(200);
}

// The natural size of each preview of the main part.
function previewSizes(page: Page): Promise<number[][]> {
  return main(page)
    .locator('.rb-upload-thumb img, .rb-files img')
    .evaluateAll((images) =>
      images.map((image) => {
        const img = image as HTMLImageElement;
        return [img.naturalWidth, img.naturalHeight];
      }),
    );
}

test.describe('the upload step', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-15-62 shows the progress and sends 1 upload for 2 presses', async ({
    page,
    drives,
    upload,
  }) => {
    test.setTimeout(120_000);
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page);
    const requests = fileRequests(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 100,
      downloadThroughput: (400 * 1024) / 8,
      uploadThroughput: (400 * 1024) / 8,
    });
    // Each value of each progress element, in order (a read at each frame).
    await page.evaluate(() => {
      const seen: number[] = [];
      (window as unknown as { progressValues: number[] }).progressValues = seen;
      const read = (): void => {
        const bar = document.querySelector('progress.rb-upload-progress');
        if (bar instanceof HTMLProgressElement && seen[seen.length - 1] !== bar.value) {
          seen.push(bar.value);
        }
        requestAnimationFrame(read);
      };
      read();
    });

    const signature = field(page, SIGNATURE);
    await signature.locator('input[type="file"]').setInputFiles(pngFile(1400, 400));
    const dialog = page.getByRole('dialog', { name: 'Crop the signature' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Use this signature' }).dblclick();
    await expect(
      signature.getByRole('progressbar', { name: `Uploading ${SIGNATURE}`, exact: true }),
    ).toBeVisible();
    await expect(signature).toHaveAttribute('data-state', 'done', { timeout: 60_000 });

    const values = await page.evaluate(
      () => (window as unknown as { progressValues: number[] }).progressValues,
    );
    expect(values.length, values.join(' ')).toBeGreaterThanOrEqual(2);
    for (let index = 1; index < values.length; index += 1) {
      expect(values[index], values.join(' ')).toBeGreaterThan(values[index - 1] ?? 0);
    }
    const posts = requests.filter(
      (request) => request.method() === 'POST' && /\/application\/files$/.test(request.url()),
    );
    const puts = requests.filter((request) => request.method() === 'PUT');
    expect(posts).toHaveLength(1);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url().startsWith(`${FILES_ORIGIN}/`)).toBe(true);
  });

  test('TC-R1-15-63 a cut upload can be tried again', async ({ page, drives, upload }) => {
    test.setTimeout(90_000);
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page);
    let cut = false;
    await page.route(`${FILES_ORIGIN}/**`, async (route) => {
      if (route.request().method() === 'PUT' && !cut) {
        cut = true;
        await route.abort('connectionreset');
        return;
      }
      await route.continue();
    });
    const photo = field(page, 'Photograph');
    await cropAndUse(page, 'Photograph', pngFile(1000, 1000));
    await expect(
      photo.getByText('The upload stopped. Check your connection and try again.', { exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(photo).toHaveAttribute('data-state', 'error');
    // Gate D3: the error is announced in the live region of the page.
    const live = page.locator('#rb-apply-live');
    await expect(live).toHaveText('The upload stopped. Check your connection and try again.');
    await photo.getByRole('button', { name: 'Try again: Photograph', exact: true }).click();
    await expect(photo).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
    expect(cut).toBe(true);
    // Gate D2: after the retry the focus is on the chooser of the field again.
    await expect(photo.locator('input[type="file"]')).toBeFocused();
    await expect(live).toHaveText(/^Photograph is saved, /);
    const checked = (await upload.fileRows()).filter((row) => row.state === 'checked');
    expect(checked.map((row) => row.slot)).toEqual(['photo']);
  });

  test('TC-R1-15-68 TC-R1-16-60 the step needs each required file and keeps the files', async ({
    page,
    world,
    drives,
    upload,
  }) => {
    test.setTimeout(120_000);
    const input = await drives.cand(page, P1);
    await upload.fullDraft(page);
    await upload.uploadStep(page);
    const save = main(page).getByRole('button', { name: 'Save and continue', exact: true });
    await save.click();
    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toBeFocused();
    // R1-60 (revamp §8.1, P19): the declaration of each card is checked after its file.
    await expect(summary.locator('li')).toHaveText([
      'Add: Photograph',
      'Open the photo rules and samples, then tick the declaration.',
      `Add: ${SIGNATURE}`,
      'Open the signature rules and samples, then tick the declaration.',
    ]);
    // Gate D1: each field shows its error too, tied to its chooser.
    for (const title of ['Photograph', SIGNATURE]) {
      const message = field(page, title).locator('.rb-error-msg');
      await expect(message).toHaveText(`Add: ${title}`);
      const chooser = field(page, title).locator('input[type="file"]');
      await expect(chooser).toHaveAttribute('aria-invalid', 'true');
      const id = await message.getAttribute('id');
      expect((await chooser.getAttribute('aria-describedby'))?.split(' ')).toContain(id);
    }
    // A link of the summary puts the focus on the chooser of its field.
    await summary.getByRole('link', { name: `Add: ${SIGNATURE}`, exact: true }).click();
    await expect(field(page, SIGNATURE).locator('input[type="file"]')).toBeFocused();

    await cropAndUse(page, 'Photograph', pngFile(1000, 1000));
    await expect(field(page, 'Photograph')).toHaveAttribute('data-state', 'done', {
      timeout: 30_000,
    });
    await cropAndUse(page, SIGNATURE, pngFile(1400, 400));
    await expect(field(page, SIGNATURE)).toHaveAttribute('data-state', 'done', {
      timeout: 30_000,
    });
    // R1-60 (revamp §8.1, P19): the step is complete only with the 2 declarations ticked. They are
    // ticked through the API; the page reads them again.
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    expect((await tickByApi(page, 'signature')).status()).toBe(200);
    await upload.uploadStep(page);
    await save.click();
    // R1-16 (Task 9, R1-15 P17): the step goes to the preview, and its heading has the focus.
    await expect(page).toHaveURL(`${ORIGIN}/drives/wbp_cons_2024/apply?section=preview`);
    await expect(
      main(page).getByRole('heading', { level: 2, name: 'Preview and submit', exact: true }),
    ).toBeFocused();
    await expect(summary).toHaveCount(0);

    // Log out and log in: both files are there.
    await page.request.delete('/candidate/v1/session', { headers: { origin: ORIGIN } });
    await page.context().clearCookies();
    await world.logIn(page, input);
    const reads: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(FILES_ORIGIN)) reads.push(request.url());
    });
    await upload.uploadStep(page);
    for (const [title, replace] of [
      ['Photograph', 'Replace photo'],
      [SIGNATURE, 'Replace signature'],
    ] as const) {
      const box = field(page, title);
      await expect(box).toHaveAttribute('data-state', 'done');
      await expect(box.getByText(replace, { exact: true })).toBeVisible();
      await expect(box.getByRole('button', { name: 'Remove' })).toHaveCount(0);
    }
    await expect
      .poll(() => previewSizes(page))
      .toEqual([
        [138, 177],
        [350, 90],
      ]);
    expect(reads).toHaveLength(2);
    for (const url of reads) {
      expect(url.startsWith(`${FILES_ORIGIN}/`)).toBe(true);
      expect(new URL(url).searchParams.has('X-Amz-Signature')).toBe(true);
    }
  });

  test('TC-R1-15-69 the page has no key and no link, and the CSP allows only the storage', async ({
    page,
    drives,
    upload,
  }) => {
    test.setTimeout(90_000);
    const messages: string[] = [];
    page.on('console', (message) => messages.push(message.text()));
    await drives.cand(page, P1);
    await upload.fullDraft(page);
    await bothFiles(page, upload);

    const res = await page.goto(STEP);
    if (res === null) throw new Error('no answer');
    const html = await res.text();
    expect(html).not.toContain('files/');
    expect(html).not.toContain('X-Amz-');
    const csp = res.headers()['content-security-policy'] ?? '';
    const directive = (name: string) =>
      csp
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name} `));
    expect(directive('img-src')).toBe(`img-src 'self' blob: data: ${FILES_ORIGIN}`);
    expect(directive('connect-src')).toBe(`connect-src 'self' ${FILES_ORIGIN}`);
    expect(directive('default-src')).toBe("default-src 'self'");
    await expect
      .poll(() => previewSizes(page))
      .toEqual([
        [138, 177],
        [350, 90],
      ]);
    // A new photo through the browser: the PUT to the store is allowed.
    await cropAndUse(page, 'Photograph', pngFile(1000, 1000));
    await expect(field(page, 'Photograph')).toHaveAttribute('data-state', 'done', {
      timeout: 30_000,
    });
    expect(messages.filter((text) => text.includes('Content Security Policy'))).toEqual([]);
  });

  test('TC-R1-15-70 a closed drive shows the files read-only', async ({
    page,
    world,
    drives,
    upload,
  }) => {
    test.setTimeout(90_000);
    const input = await drives.cand(page, P1);
    await upload.fullDraft(page);
    await bothFiles(page, upload);
    // 1 second after closesAt (2024-04-05T23:59:59+05:30); a new session at the new time.
    await drives.setClock('2024-04-05T18:30:00.000Z');
    await world.logIn(page, input);
    await page.goto(STEP);
    await expect(
      main(page).getByText('Applications for this drive closed on 5 April 2024, 11:59 pm.'),
    ).toBeVisible();
    await expect
      .poll(() => previewSizes(page))
      .toEqual([
        [138, 177],
        [350, 90],
      ]);
    await expect(main(page).locator('input[type="file"]')).toHaveCount(0);
    await expect(main(page).getByText('Choose', { exact: false })).toHaveCount(0);
    await expect(main(page).getByText('Replace', { exact: false })).toHaveCount(0);
    // R1-60 (revamp §8.4, §8.7, lead decision): only the 2 buttons "See the rules and samples",
    // which open the rules window; no declaration checkbox.
    await expect(main(page).getByRole('button')).toHaveText([
      'See the rules and samples',
      'See the rules and samples',
    ]);
    await expect(main(page).getByRole('checkbox')).toHaveCount(0);
  });
});
