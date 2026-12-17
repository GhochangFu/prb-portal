// The focus and the live region after a save, an upload or a declaration tick refused with 409
// drive_not_open (WCAG 2.4.3 and 4.1.3, as TC-R1-16-57 for the submit). The clock moves past the
// last date while the step is open. After the refusal the page shows the answers with no control:
// the notice of the closed drive takes the focus and the live region of the page reads its text.
import { formatDateTime, t } from '@prb/ui';
import type { Locator, Page, Response } from '@playwright/test';
import { V1280 } from '../../helpers';
import { W, draftD2 } from './layout-world';
import { U, declarationBox, draftD3F, tickByApi } from './legacy-world';
import { DOCS, P7, T1, expect, pdfFile, test } from './upload-world';

type Lang = 'en' | 'bn';
// 2 minutes before and 1 minute after the last date of wbp_cons_2024 (5 April 2024, 11:59 pm IST).
const CONS_CLOSES = '2024-04-05T23:59:59+05:30';
const CONS_BEFORE = '2024-04-05T18:28:00.000Z';
const CONS_AFTER = '2024-04-05T18:31:00.000Z';
// The same for t_docs_2024 (5 April 2022, 11:59 pm IST).
const DOCS_CLOSES = '2022-04-05T23:59:59+05:30';
const DOCS_BEFORE = '2022-04-05T18:28:00.000Z';
const DOCS_AFTER = '2022-04-05T18:31:00.000Z';
const SECTIONS = `/candidate/v1/drives/wbp_cons_2024/application/sections/`;
const FILES = `/candidate/v1/drives/${DOCS}/application/files`;

function main(page: Page): Locator {
  return page.getByRole('main');
}

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

/** The notice has the focus, its text is in the live region, and no form is left. */
async function expectClosedSettle(page: Page, lang: Lang, closesAt: string): Promise<void> {
  const closed = t(lang, 'apply.closed', { date: formatDateTime(closesAt, lang) });
  const notice = main(page).locator('div#rb-apply-closed');
  await expect(notice).toBeFocused();
  await expect(notice).toHaveAttribute('tabindex', '-1');
  await expect(notice).toContainText(closed);
  await expect(page.locator('#rb-apply-live')).toHaveText(closed);
  await expect(main(page).locator('form')).toHaveCount(0);
}

test.describe('the focus and the message after a refusal drive_not_open', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  for (const lang of ['en', 'bn'] as const) {
    test(`TC-R1-14-67 (a11y) a save refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async ({
      page,
      world,
      drives,
      apply,
    }) => {
      const input = await draftD2(page, drives, apply);
      // A new session just before the last moment, then the clock moves past the last date while
      // the step is open.
      await drives.setClock(CONS_BEFORE);
      await world.logIn(page, input);
      await page.goto(`${prefix(lang)}${W}?section=service`);
      const save = main(page).getByRole('button', { name: t(lang, 'apply.saveContinue') });
      await expect(save).toBeVisible();
      await drives.setClock(CONS_AFTER);
      const answer = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.startsWith(SECTIONS) &&
          response.request().method() === 'PUT',
      );
      await save.click();
      const refused = await answer;
      expect(refused.status()).toBe(409);
      expect(((await refused.json()) as { error: string }).error).toBe('drive_not_open');
      await expectClosedSettle(page, lang, CONS_CLOSES);
    });

    test(`TC-R1-15-71 (a11y) an upload refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async ({
      page,
      drives,
      apply,
      upload,
    }) => {
      await upload.docsDrive();
      await drives.setClock(DOCS_BEFORE);
      await drives.cand(page, P7);
      expect((await apply.draft(page, DOCS)).status()).toBe(201);
      await upload.uploadStep(page, DOCS, lang);
      await drives.setClock(DOCS_AFTER);
      const answer = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.startsWith(FILES) &&
          response.request().method() === 'POST',
      );
      const admit = main(page).locator('[id="rb-upload-document.madhyamik_admit"]');
      await admit.locator('input[type="file"]').setInputFiles(pdfFile(200 * 1024));
      expect((await answer).status()).toBe(409);
      await expectClosedSettle(page, lang, DOCS_CLOSES);
    });

    test(`TC-R1-60-71 (a11y) a declaration tick refused for a closed drive: focus on the notice, its text in the live region (${lang})`, async ({
      page,
      world,
      drives,
      apply,
      upload,
    }) => {
      const input = await draftD3F(page, drives, apply, upload);
      expect((await tickByApi(page, 'photo')).status()).toBe(200);
      // A new session just before the last moment, then the clock moves past the last date while
      // the upload step is open.
      await drives.setClock(CONS_BEFORE);
      await world.logIn(page, input);
      await page.goto(`${prefix(lang)}${U}`);
      const box = declarationBox(page, 'photo');
      await expect(box).toBeChecked();
      await expect(box).toBeEnabled();
      await drives.setClock(CONS_AFTER);
      // The box is enabled in the server HTML, so a click before hydration sends no PUT: click
      // again until the PUT comes (the pattern of TC-R1-58-43 and downloadOf of R1-17).
      let refused: Response | undefined;
      await expect(async () => {
        const answer = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' && response.url().includes('/declarations/photo'),
          { timeout: 3000 },
        );
        await box.click();
        refused = await answer;
      }).toPass();
      if (refused === undefined) throw new Error('no PUT of the declaration');
      expect(refused.status()).toBe(409);
      expect(((await refused.json()) as { error: string }).error).toBe('drive_not_open');
      await expectClosedSettle(page, lang, CONS_CLOSES);
    });
  }
});
