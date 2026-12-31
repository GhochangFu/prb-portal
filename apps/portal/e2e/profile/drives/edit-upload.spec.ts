// The edit window in the browser after R1-84 and R1-85: "My applications" shows the edit link only
// for an application with an edit left, and a change that makes a document necessary gets its
// upload on the edit page. The flow uses only the keyboard. Each state is examined with axe and for
// a sideways scroll at 1366 px and 375 px. The test writes the PNG files only when R1_84_SCREENS is
// 1, so a normal run changes no file. The drives are synthetic, with the dates of 2020. The test
// data is synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDF } from '@prb/files/test-support';
import { t, type Lang } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V375, axeViolations } from '../../helpers';
import {
  CASTE_CERT,
  DD,
  DE,
  DE2,
  E1,
  EDIT_API,
  MA,
  NAMES,
  answerOf,
  editNotice,
  expect,
  main,
  openEdit,
  otpBoxes,
  postsTo,
  saveButton,
  sendButton,
  test,
} from './edit-world';

const WRITE = process.env.R1_84_SCREENS === '1';
const OUT = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-84/', import.meta.url));
const V1366 = { width: 1366, height: 768 };
const LANGS: readonly Lang[] = ['en', 'bn'];

/** The state at 1366 px and at 375 px: axe, no sideways scroll, and the picture. */
async function examine(page: Page, name: string): Promise<void> {
  for (const viewport of [V375, V1366]) {
    const label = `${name} ${String(viewport.width)}`;
    await page.setViewportSize(viewport);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect.soft(await axeViolations(page), label).toStrictEqual([]);
    expect.soft(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
    expect
      .soft(await page.evaluate(() => document.documentElement.scrollWidth), label)
      .toBeLessThanOrEqual(viewport.width);
    if (WRITE) {
      await page.screenshot({
        path: join(OUT, `${name}-${String(viewport.width)}.png`),
        fullPage: true,
      });
    }
  }
}

/** Tab until the target has the focus (at most 80 stops). */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let count = 0; count < 80; count += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('the target never got the focus');
}

test.describe('the edit window: the link and the upload', () => {
  test.use({ deviceScaleFactor: 2 });

  test.beforeEach(async ({ page }) => {
    if (WRITE) await mkdir(OUT, { recursive: true });
    await page.setViewportSize(V1366);
  });

  test('TC-R1-84-13 the edit link shows only for an application with an edit left', async ({
    page,
    edit,
    apps,
  }) => {
    test.setTimeout(150_000);
    // DE has 1 edit and the candidate used it; DE2 has 2 edits and the candidate used 1.
    await edit.drive(DE);
    await edit.drive(DE2);
    await edit.submitted(page, E1, DE);
    await edit.editByRequest(page, E1, { service_years: 5 }, DE);
    await edit.copy();
    await apps.seedRow(await apps.accountId(E1.mobile), {
      drive: DE2,
      applicationId: 1,
      applicationNo: 'TE200000001',
      state: 'submitted',
      paymentState: 'not_required',
      editCount: 1,
      configVersion: 1,
    });
    for (const lang of LANGS) {
      await page.goto(`${lang === 'bn' ? '/bn' : ''}${MA}`);
      await expect(main(page).locator('article')).toHaveCount(2);
      const cardOf = (code: typeof DE | typeof DE2): Locator =>
        main(page)
          .locator('article')
          .filter({
            has: page.getByRole('heading', { level: 2, name: NAMES[code][lang], exact: true }),
          });
      const links = main(page).locator('a[href*="section=edit"]');
      await expect(links).toHaveCount(1);
      await expect(cardOf(DE2).locator('a[href*="section=edit"]')).toContainText(
        t(lang, 'applications.action.edit'),
      );
      await expect(cardOf(DE)).toHaveCount(1);
      await expect(cardOf(DE).locator('a[href*="section=edit"]')).toHaveCount(0);
      await examine(page, `applications-${lang}`);
    }
  });

  for (const lang of LANGS) {
    test(`TC-R1-85-25 change, upload, 2 OTPs and save with the keyboard (${lang})`, async ({
      page,
      edit,
      upload,
    }) => {
      test.setTimeout(150_000);
      await edit.drive(DD);
      await edit.submitted(page, E1, DD);
      const posts = postsTo(page);
      await openEdit(page, lang, DD);
      const table = main(page).locator('#rb-edit-form table.rb-doctable');
      await expect(table).toHaveCount(0);

      // General to OBC: the change needs the caste certificate.
      const category = main(page).locator('[name="category"]').first();
      const isSelect = await category.evaluate((element) => element.tagName === 'SELECT');
      const chosen = main(page).locator('input[name="category"]:checked');
      await tabTo(page, isSelect ? category : chosen);
      await page.keyboard.press('ArrowDown');
      const title = CASTE_CERT.label[lang];
      await expect(table.locator('tbody th')).toHaveText([title]);
      await expect(main(page).getByText(t(lang, 'edit.error.document'))).toBeVisible();
      await examine(page, `edit-upload-needed-${lang}`);

      // With no file, "Send OTP" sends nothing and the link goes to the chooser.
      await tabTo(page, sendButton(page, lang));
      await page.keyboard.press('Enter');
      const summary = main(page).locator('.rb-errsum');
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link')).toHaveText(t(lang, 'upload.missing', { title }));
      expect(posts).toEqual([]);
      await examine(page, `edit-upload-missing-${lang}`);
      await tabTo(page, summary.getByRole('link'));
      await page.keyboard.press('Enter');
      const chooser = main(page).locator(`input[type="file"][name="document.${CASTE_CERT.id}"]`);
      await expect(chooser).toBeFocused();

      const dialog = page.waitForEvent('filechooser');
      await page.keyboard.press('Space');
      await (
        await dialog
      ).setFiles({
        name: 'certificate.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(PDF(204_800)),
      });
      await expect(table).toContainText(t(lang, 'upload.docs.uploaded'));
      await expect(summary).toHaveCount(0);
      // TC-R1-153-49: the picture of the new file comes from the browser; the edit has no read route.
      await expect(table.locator('.rb-docthumb canvas[data-ready]')).toBeVisible();
      await expect(table).not.toContainText(t(lang, 'upload.docs.download'));
      expect(posts).toHaveLength(2);
      expect(posts.every((path) => path.startsWith(`${EDIT_API(DD)}/files`))).toBe(true);
      await examine(page, `edit-upload-done-${lang}`);

      // A reload keeps the file: the row shows it after the same change.
      await openEdit(page, lang, DD);
      await tabTo(page, isSelect ? category : chosen);
      await page.keyboard.press('ArrowDown');
      await expect(table).toContainText(t(lang, 'upload.docs.uploaded'));

      await tabTo(page, sendButton(page, lang));
      await page.keyboard.press('Enter');
      await expect(otpBoxes(page).first()).toBeFocused();
      const codes = await edit.codes(E1);
      await page.keyboard.type(codes.sms);
      await tabTo(page, otpBoxes(page, 'email').first());
      await page.keyboard.type(codes.email);
      await tabTo(page, saveButton(page, lang));
      await page.keyboard.press('Enter');
      await expect(editNotice(page)).toBeFocused();
      await expect(editNotice(page)).toHaveText(t(lang, 'edit.saved'));
      if (lang === 'en') await expect(answerOf(page, 'Category')).toHaveText(/OBC/);
      await expect(table).toHaveCount(0);
      await examine(page, `edit-upload-saved-${lang}`);

      // The file is a file of the application, and the edit is 1 record.
      const files = await upload.fileRows(DD);
      expect(files.filter((row) => row.slot === `document.${CASTE_CERT.id}`)).toHaveLength(1);
      expect(await edit.editRows(DD)).toHaveLength(1);
    });
  }
});
