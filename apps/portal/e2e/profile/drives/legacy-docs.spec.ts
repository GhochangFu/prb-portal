// R1-60 in the browser: the document table of the upload step (revamp §8.6, W9, W10): all
// documents of the drive with "Needed because", "Not needed" with the reason, the status after a
// change of an answer, the file name of this page and the generated name after a reload, "Download"
// with a new short signed link at each click (an attachment: the page stays), the photo and the
// signature outside the table, and a clear text when a download fails. Group H of the test-case
// file, and the download part of TC-R1-60-56 (a closed drive).
import { readFile } from 'node:fs/promises';
import { J } from '@prb/files/test-support';
import type { Locator, Page } from '@playwright/test';
import { APP } from './apply-world';
import { UD, card, docsDraft, jpegFile, rowsWith } from './legacy-world';
import {
  DOCS,
  FILES_ORIGIN,
  P1,
  P7,
  SVC_H,
  T_DOCS,
  expect,
  pdfFile,
  test,
  type TestFile,
} from './upload-world';
import { V1280 } from '../../helpers';

/** 1 day after closesAt of t_docs_2024 (2022-04-05T23:59:59+05:30), before its edit window. */
const DOCS_CLOSED = '2022-04-06T06:30:00.000Z';
const SVC_N = { service_group: 'N', nco: false, msp: false };
const SVC_E = { ...SVC_H(5, 0, 0), service_group: 'E' };
const PDF200 = (): TestFile => pdfFile(204800, 'caste.pdf');

function table(page: Page): Locator {
  return page.getByRole('main').locator('table.rb-doctable');
}

/** The row of a document, by its row head. */
function row(page: Page, label: string): Locator {
  return table(page)
    .locator('tbody tr')
    .filter({ has: page.getByRole('rowheader', { name: label, exact: true }) });
}

/** The cells of a row: needed because, file rules, status, action. */
function cells(page: Page, label: string): Locator {
  return row(page, label).locator('td');
}

async function openDocs(page: Page): Promise<void> {
  await page.goto(UD);
  await expect(table(page)).toBeVisible();
}

/** Chooses a file in the row and waits for "Uploaded". */
async function uploadIn(page: Page, label: string, file: TestFile): Promise<void> {
  await row(page, label).locator('input[type="file"]').setInputFiles(file);
  await expect(cells(page, label).nth(2)).toContainText('Uploaded', { timeout: 30_000 });
}

async function versionOf(page: Page): Promise<number> {
  const draft = await page.request.get(APP(DOCS));
  return ((await draft.json()) as { version: number }).version;
}

function linkAnswer(page: Page) {
  return page.waitForResponse(/files\/document\.caste_cert\/link$/);
}

test.describe('R1-60 the document table', () => {
  test.beforeEach(async ({ drives, page }) => {
    await drives.setClock(T_DOCS);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-60-37 all documents show; "Not needed" with the reason', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await docsDraft(page, drives, apply, upload, P1, SVC_N);
    await openDocs(page);
    await expect(page.locator('main .rb-stepcard table')).toHaveCount(1);
    await expect(table(page).locator('caption')).toHaveText('Documents');
    await expect(table(page).locator('thead th[scope="col"]')).toHaveText([
      'Document',
      'Needed because',
      'File rules',
      'Status',
      'Action',
    ]);
    await expect(table(page).locator('tbody th[scope="row"]')).toHaveText([
      'Madhyamik admit card',
      'Caste certificate',
      'MSP certificate',
      'Ex-serviceman discharge certificate',
    ]);
    await expect(cells(page, 'Madhyamik admit card')).toHaveText([
      'Needed for every applicant',
      'PDF, 100 KB to 300 KB The PDF must open without a password.',
      'Not uploaded',
      'Choose file',
    ]);
    await expect(
      row(page, 'Madhyamik admit card').locator('label.rb-btn', { hasText: 'Choose file' }),
    ).toBeVisible();
    await expect(cells(page, 'Caste certificate')).toHaveText([
      'Category is OBC, SC or ST',
      'PDF, 100 KB to 300 KB',
      'Not needed',
      '',
    ]);
    await expect(cells(page, 'MSP certificate')).toHaveText([
      'Military service is Yes',
      'PDF, 100 KB to 300 KB',
      'Not needed',
      '',
    ]);
    await expect(cells(page, 'Ex-serviceman discharge certificate')).toHaveText([
      'Service group is Ex-serviceman',
      'PDF or JPEG, 50 KB to 500 KB',
      'Not needed',
      '',
    ]);
    for (const label of [
      'Caste certificate',
      'MSP certificate',
      'Ex-serviceman discharge certificate',
    ]) {
      await expect(row(page, label).locator('button, input, a'), label).toHaveCount(0);
    }
  });

  test('TC-R1-60-38 the status changes when an answer changes', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    const EXSM = 'Ex-serviceman discharge certificate';
    // (1) Service group Ex-serviceman.
    await docsDraft(page, drives, apply, upload, P1, SVC_E);
    await openDocs(page);
    await expect(cells(page, EXSM).nth(2)).toHaveText('Not uploaded');
    await expect(row(page, EXSM).locator('label.rb-btn')).toHaveText('Choose file');
    // (2) Upload PDF200.
    await uploadIn(page, EXSM, PDF200());
    await expect(cells(page, EXSM).nth(2)).toContainText('Uploaded');
    // (3) Service group None again.
    expect((await apply.save(page, 'service', await versionOf(page), SVC_N, DOCS)).status()).toBe(
      200,
    );
    await openDocs(page);
    await expect(cells(page, EXSM).nth(2)).toHaveText('Not needed');
    await expect(row(page, EXSM).getByRole('button')).toHaveCount(0);
    await expect(row(page, EXSM).getByText('Download')).toHaveCount(0);
  });

  test('TC-R1-60-39 an uploaded document: file name and size', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    await docsDraft(page, drives, apply, upload, P7, SVC_E);
    await openDocs(page);
    await uploadIn(page, 'Caste certificate', PDF200());
    await expect(cells(page, 'Caste certificate').nth(2)).toContainText('caste.pdf, 200 KB');
    await expect(cells(page, 'Caste certificate').nth(2)).toContainText('Uploaded');
    await uploadIn(page, 'Ex-serviceman discharge certificate', jpegFile(61440));
    await page.reload();
    await expect(cells(page, 'Caste certificate').nth(2)).toContainText(
      'Caste certificate.pdf, 200 KB',
    );
    await expect(cells(page, 'Caste certificate').nth(2)).not.toContainText('caste.pdf');
    await expect(cells(page, 'Ex-serviceman discharge certificate').nth(2)).toContainText(
      'Ex-serviceman discharge certificate.jpg, 60 KB',
    );
    // The browser name is in no row of the drive database.
    expect(await rowsWith(DOCS, 'caste.pdf')).toEqual({
      application_file: 0,
      application_draft: 0,
      audit_event: 0,
      audit_change: 0,
    });
  });

  test('TC-R1-60-40 "Download" gets the file with a short signed link', async ({
    page,
    context,
    drives,
    apply,
    upload,
    world,
  }) => {
    test.setTimeout(90_000);
    const input = await docsDraft(page, drives, apply, upload, P7, SVC_N);
    await openDocs(page);
    await uploadIn(page, 'Caste certificate', PDF200());
    await page.reload();
    await expect(cells(page, 'Caste certificate').nth(2)).toContainText('Uploaded');
    const html = await page.content();
    for (const word of ['X-Amz-', 'files/', FILES_ORIGIN]) expect(html, word).not.toContain(word);

    // R1-153: the preview of the row asks for a link of its own. It is ready before the count.
    const thumb = row(page, 'Caste certificate').locator('.rb-docthumb');
    await thumb.scrollIntoViewIfNeeded();
    await expect(thumb.locator('[data-ready], .rb-docthumb-none')).toBeVisible();
    const links: string[] = [];
    page.on('request', (request) => {
      if (/files\/document\.caste_cert\/link$/.test(request.url())) links.push(request.url());
    });
    const before = page.url();
    const button = row(page, 'Caste certificate').getByRole('button', {
      name: 'Download Caste certificate',
      exact: true,
    });
    await expect(button).toBeVisible();
    expect(links).toEqual([]);
    const [download, answer] = await Promise.all([
      page.waitForEvent('download'),
      linkAnswer(page),
      button.click(),
    ]);
    expect(answer.status()).toBe(200);
    const { url } = (await answer.json()) as { url: string };
    expect(url).toContain('response-content-disposition=attachment');
    expect(url).toContain('X-Amz-Expires=60');
    const path = await download.path();
    expect(Buffer.compare(await readFile(path), PDF200().buffer)).toBe(0);
    expect(page.url()).toBe(before);
    expect(context.pages()).toHaveLength(1);
    expect(links).toHaveLength(1);

    // A second click asks for a new link.
    await Promise.all([page.waitForEvent('download'), linkAnswer(page), button.click()]);
    expect(links).toHaveLength(2);

    // TC-R1-60-56: after the close of the drive, "Download" still gives the file.
    await drives.setClock(DOCS_CLOSED);
    await world.logIn(page, input);
    await page.goto(UD);
    const closed = row(page, 'Caste certificate').getByRole('button', {
      name: 'Download Caste certificate',
      exact: true,
    });
    await expect(closed).toBeVisible();
    await expect(page.getByRole('main').locator('input')).toHaveCount(0);
    const [late] = await Promise.all([page.waitForEvent('download'), closed.click()]);
    expect(Buffer.compare(await readFile(await late.path()), PDF200().buffer)).toBe(0);
  });

  test('TC-R1-60-41 the photo and the signature are not in the document table', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    await docsDraft(page, drives, apply, upload, P7, SVC_N);
    expect((await upload.apiUpload(page, 'photo', J(138, 177, 20480), DOCS)).status()).toBe(200);
    expect((await upload.apiUpload(page, 'signature', J(350, 90, 15360), DOCS)).status()).toBe(200);
    await openDocs(page);
    await uploadIn(page, 'Caste certificate', PDF200());
    await expect(table(page).locator('tbody th[scope="row"]')).toHaveCount(4);
    await expect(table(page)).not.toContainText('Photograph');
    await expect(table(page)).not.toContainText('Full signature in longhand');
    for (const kind of ['photo', 'signature'] as const) {
      await expect(card(page, kind).getByText('Download')).toHaveCount(0);
      const preview = card(page, kind).locator('img.rb-file-preview');
      await expect(preview).toHaveAttribute('src', new RegExp(`^${FILES_ORIGIN}`));
    }
    await expect(page.locator(`a[href^="${FILES_ORIGIN}"]`)).toHaveCount(0);
  });

  test('TC-R1-60-42 a failed download shows a clear text', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    await docsDraft(page, drives, apply, upload, P7, SVC_N);
    await openDocs(page);
    await uploadIn(page, 'Caste certificate', PDF200());
    let downloads = 0;
    page.on('download', () => {
      downloads += 1;
    });
    const button = row(page, 'Caste certificate').getByRole('button', {
      name: 'Download Caste certificate',
    });
    const answers = [
      { name: '(a) 404', status: 404, body: { code: 'file_not_found' } },
      { name: '(b) 503', status: 503, body: { code: 'storage_unavailable' } },
      { name: '(c) cut', status: 0, body: {} },
    ];
    for (const { name, status, body } of answers) {
      await page.route(/files\/document\.caste_cert\/link$/, async (route) => {
        if (status === 0) await route.abort();
        else await route.fulfill({ status, json: body });
      });
      const asked = page.waitForRequest(/files\/document\.caste_cert\/link$/);
      await button.click();
      await asked;
      const alert = page.getByRole('main').getByRole('alert');
      await expect(alert, name).toHaveCount(1);
      await expect(alert, name).toHaveText('We could not get the file. Try again.');
      // The notice is just above the table.
      await expect(
        page.locator('[role="alert"] + .rb-doctable-wrap, [role="alert"] ~ .rb-doctable-wrap'),
        name,
      ).toHaveCount(1);
      await expect(button, name).toBeEnabled();
      const text = await page.getByRole('main').innerText();
      for (const word of ['404', '503', 'file_not_found', 'storage_unavailable', 'X-Amz-']) {
        expect(text, `${name} ${word}`).not.toContain(word);
      }
      await page.unroute(/files\/document\.caste_cert\/link$/);
    }
    expect(downloads).toBe(0);
  });
});
