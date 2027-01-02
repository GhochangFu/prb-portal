// The documents of an earlier application in the browser (R1-172): a candidate sends an application
// of the drive CERT, then uses its documents in a draft of another drive. The switch of the API is
// on only for REUSE (services.ts). Each person and each file is invented.
import { join } from 'node:path';
import { mergeTests, type Locator, type Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { V390, axeViolations } from '../../helpers';
import { test as appsTest, type Apps } from '../applications/applications-world';
import type { Apply } from './apply-world';
import { CERT, DOCUMENT, certDraft, certDrive } from './cert-world';
import type { Drives } from './drives-world';
import { bothFiles, submitAndWait, submitByRequest, submitButton } from './submit-world';
import { P7, expect, test as uploadTest, type Upload } from './upload-world';

/** `apps` makes the copy of the summary: it names the earlier drives. */
const test = mergeTests(uploadTest, appsTest);

/** The drive with the switch on. */
const REUSE = 't_reuse_2022';
const SHOTS = process.env.R1_172_SCREENS;
const V1440 = { width: 1440, height: 900 };

const OLD = {
  obc_no: 'TESTNO/1',
  obc_date: '2021-12-31',
  obc_authority: 'Test Office',
  obc_renewed_no: 'TESTNO/2',
  obc_renewed_date: '2022-01-01',
  obc_renewed_authority: 'Test Office 2',
};

const main = (page: Page): Locator => page.getByRole('main');
const rowOf = (page: Page, id: string): Locator =>
  main(page).locator('tr', { has: page.locator(`[id="rb-upload-document.${id}"]`) });
const detailsOf = (page: Page, id: string): Locator =>
  main(page).locator(`[data-details="document.${id}"]`);
const useOf = (page: Page, id: string): Locator =>
  rowOf(page, id).getByRole('button', { name: /^Use the earlier one/ });
const LINE = 'You uploaded this document for application';

/** A submitted application of CERT with the OBC and the renewed certificate, and a draft of `code`. */
async function second(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  apps: Apps,
  code: string,
): Promise<void> {
  await certDraft(page, drives, apply, upload, P7);
  const saved = await apply.save(page, 'certificates', await versionOf(page, CERT), OLD, CERT);
  expect(saved.status(), await saved.text()).toBe(200);
  for (const id of ['obc_certificate', 'obc_renewed_certificate']) {
    expect((await upload.apiUpload(page, `document.${id}`, DOCUMENT, CERT)).status()).toBe(200);
  }
  await submitByRequest(page, CERT);
  await apps.copy();
  expect((await apply.draft(page, code)).status()).toBe(201);
  const personal = await apply.save(page, 'personal', 1, { driving_licence: false }, code);
  expect(personal.status(), await personal.text()).toBe(200);
  await bothFiles(page, upload, code);
}

async function versionOf(page: Page, code: string): Promise<number> {
  const res = await page.request.get(`/candidate/v1/drives/${code}/application`);
  return ((await res.json()) as { version: number }).version;
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  await main(page)
    .locator('.rb-doctable-wrap')
    .screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function clean(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await page.evaluate(findReflowProblems, page.viewportSize()?.width ?? 0)).toEqual([]);
}

test.describe('R1-172 the documents of an earlier application', () => {
  test.beforeEach(({ page }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
  });

  test('TC-R1-172-34, 37 view, use, change 1 detail and submit', async ({
    page,
    drives,
    apply,
    upload,
    apps,
  }) => {
    await certDrive(REUSE);
    await second(page, drives, apply, upload, apps, REUSE);
    await upload.uploadStep(page, REUSE);
    const obc = rowOf(page, 'obc_certificate');
    await expect(obc).toContainText(LINE);
    await expect(obc).toContainText('No. TESTNO/1 | 31-12-2021 | Test Office');
    await expect(rowOf(page, 'madhyamik')).toContainText(LINE);
    // View: the picture of the earlier file, and the focus comes back.
    await obc.getByRole('button', { name: /^View/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[data-ready]')).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(obc.getByRole('button', { name: /^View/ })).toBeFocused();
    // Use with the keyboard: the details, and the renewed certificate without a reload.
    await useOf(page, 'obc_certificate').press('Enter');
    await expect(obc.locator('.rb-docstate')).toHaveText('Uploaded');
    await expect(detailsOf(page, 'obc_certificate').locator('#obc_no')).toHaveValue('TESTNO/1');
    await expect(page.locator('#rb-apply-live')).toHaveText(
      'The earlier document is added. Check the details.',
    );
    await expect(useOf(page, 'obc_renewed_certificate')).toBeVisible();
    await useOf(page, 'obc_renewed_certificate').click();
    await expect(rowOf(page, 'obc_renewed_certificate').locator('.rb-docstate')).toBeVisible();
    // TC-R1-172-35 "Upload a new one" works as before.
    const card = rowOf(page, 'madhyamik');
    await expect(card).toContainText('Upload a new one');
    await card
      .locator('input[type="file"]')
      .setInputFiles({ name: 'new.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(DOCUMENT) });
    await expect(card.locator('.rb-docstate')).toHaveText('Uploaded', { timeout: 20_000 });
    await expect(main(page).getByText(LINE)).toHaveCount(0);
    await clean(page);
    await detailsOf(page, 'obc_certificate').locator('#obc_authority').fill('Changed Office');
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(submitButton(page)).toBeVisible();
    await expect(detailsOf(page, 'obc_certificate')).toContainText('Changed Office');
    await expect(detailsOf(page, 'obc_renewed_certificate')).toContainText('TESTNO/2');
    for (const box of await main(page).locator('input[type="checkbox"]').all()) await box.check();
    await main(page).getByRole('textbox', { name: 'Place' }).fill('Kolkata');
    expect(await submitAndWait(page, 'Submit application', REUSE)).toBe(200);
    // The earlier application has its own value.
    await page.goto(`/drives/${CERT}/apply?section=uploads`);
    await expect(detailsOf(page, 'obc_certificate')).toContainText('Test Office');
    await expect(main(page)).not.toContainText('Changed Office');
  });

  test('TC-R1-172-46 the answer is lost, then a second press: the page shows the file', async ({
    page,
    drives,
    apply,
    upload,
    apps,
  }) => {
    await certDrive(REUSE);
    await second(page, drives, apply, upload, apps, REUSE);
    await upload.uploadStep(page, REUSE);
    await page.route(
      '**/earlier-documents/*/use',
      async (route) => {
        // The server does the copy, and the page gets no answer.
        const sent = route.request();
        const answer = await page.request.post(sent.url(), {
          headers: { origin: new URL(page.url()).origin },
          data: sent.postDataJSON() as Record<string, unknown>,
        });
        expect(answer.status()).toBe(200);
        await route.abort();
      },
      { times: 1 },
    );
    await useOf(page, 'obc_certificate').click();
    const obc = rowOf(page, 'obc_certificate');
    await expect(obc.locator('.rb-error-msg')).toBeVisible();
    await useOf(page, 'obc_certificate').click();
    await expect(obc.locator('.rb-docstate')).toHaveText('Uploaded');
    await expect(obc.locator('.rb-error-msg')).toHaveCount(0);
    // The button went away with the focus: the row keeps it.
    await expect(obc.locator(':focus')).toHaveCount(1);
    await expect(detailsOf(page, 'obc_certificate').locator('#obc_no')).toHaveValue('TESTNO/1');
  });

  for (const lang of ['en', 'bn'] as const) {
    test(`TC-R1-172-38 the box at 390 and 1440 px, ${lang}`, async ({
      page,
      drives,
      apply,
      upload,
      apps,
    }) => {
      await certDrive(REUSE);
      await second(page, drives, apply, upload, apps, REUSE);
      for (const size of [V390, V1440]) {
        await page.setViewportSize(size);
        await upload.uploadStep(page, REUSE, lang);
        await expect(main(page).locator('tr[data-earlier]')).toHaveCount(2);
        await clean(page);
        const buttons = main(page).locator('tr[data-earlier] .rb-btn');
        await expect(buttons).toHaveCount(6);
        for (const button of await buttons.all()) {
          expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
        }
        await shot(page, `${lang}-${String(size.width)}`);
      }
    });
  }

  test('TC-R1-172-33 the switch is off: no box', async ({ page, drives, apply, upload, apps }) => {
    const OFF = 't_norep_2022';
    await certDrive(OFF);
    await second(page, drives, apply, upload, apps, OFF);
    const answer = page.waitForResponse(/\/earlier-documents$/);
    await upload.uploadStep(page, OFF);
    expect(await (await answer).json()).toEqual({ documents: [] });
    await expect(rowOf(page, 'obc_certificate')).toContainText('Choose file');
    await expect(main(page)).not.toContainText('earlier');
  });
});
