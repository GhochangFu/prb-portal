// The heights of the inner pages at 1366 px with fixed data (R1-97 package C, TC-R1-97-60 and
// TC-R1-97-77): the condensed layout makes no page higher than before. The file
// baseline/r1-97-heights.json has the height of `main` on head a38c0352, in the 2 languages. With
// R1_97_RECORD=1 a test writes its heights again: use it only before a layout change. The accounts
// and the data are synthetic.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { withRows } from './applications/applications-world';
import { EDUCATION, W } from './drives/layout-world';
import { SVC_H } from './drives/apply-world';
import { DE, E_SUBMIT, expect, test } from './drives/edit-world';
import { UD, docsDraft } from './drives/legacy-world';
import {
  CONF,
  PREVIEW,
  V2_PERSONAL,
  bothFiles,
  checkboxes,
  draftD4,
  submitted,
} from './drives/submit-world';
import { P1, P7, T1, T_DOCS } from './drives/upload-world';
import { emptyA2, fullA1, langPath, loaded } from './layout-a/world-a';

const FILE = new URL('./baseline/r1-97-heights.json', import.meta.url);
const RECORD = process.env.R1_97_RECORD === '1';

function baseline(): Record<string, number> {
  return existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, number>) : {};
}

/** The page in the 2 languages is not higher than the fixed height of its name. */
async function checkHeight(page: Page, name: string, path: string): Promise<void> {
  // A low window: `main` does not grow to fill the window.
  await page.setViewportSize({ width: 1366, height: 300 });
  for (const lang of ['en', 'bn'] as const) {
    const key = `${name}-${lang}`;
    await page.goto(langPath(path, lang));
    await loaded(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    const height = await page
      .locator('main')
      .evaluate((main) => Math.ceil(main.getBoundingClientRect().height));
    if (RECORD) {
      const all = Object.entries({ ...baseline(), [key]: height });
      all.sort(([a], [b]) => (a < b ? -1 : 1));
      writeFileSync(FILE, `${JSON.stringify(Object.fromEntries(all), null, 2)}\n`);
    }
    const before = baseline()[key];
    if (before === undefined) throw new Error(`no height of ${key}`);
    expect.soft(height, `${key} height`).toBeLessThanOrEqual(before);
  }
}

test.describe('the heights of the inner pages at 1366 px', () => {
  test.beforeEach(async ({ drives }) => {
    test.setTimeout(180_000);
    await drives.seedD4();
  });

  test('TC-R1-97-60 (height) the profile is not higher than before', async ({ page, world }) => {
    await emptyA2(page, world);
    await checkHeight(page, 'profile-new', '/profile');
    await world.reset();
    await fullA1(page, world);
    await checkHeight(page, 'profile', '/profile');
    for (const form of ['personal', 'address', 'education', 'languages', 'aadhaar']) {
      await checkHeight(page, `profile-edit-${form}`, `/profile?edit=${form}`);
    }
  });

  test('TC-R1-97-77 (height) the advertisements and the start page are not higher than before', async ({
    page,
    drives,
  }) => {
    await drives.setClock(T1);
    await drives.cand(page, P1);
    await checkHeight(page, 'advertisements', '/drives');
    await checkHeight(page, 'application-start', W);
  });

  test('TC-R1-97-77 (height) My applications is not higher than before', async ({
    page,
    drives,
    apps,
  }) => {
    await drives.setClock(T1);
    await drives.cand(page, P1);
    await checkHeight(page, 'applications-empty', '/applications');
    await withRows(page, drives, apps, P1);
    await checkHeight(page, 'applications', '/applications');
  });

  test('TC-R1-97-77 (height) the steps, the preview and the submitted page are not higher than before', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await drives.setClock(T1);
    await draftD4(page, drives, apply, upload);
    for (const section of ['personal', 'service', 'education', 'uploads']) {
      await checkHeight(page, `application-${section}`, `${W}?section=${section}`);
    }
    await checkHeight(page, 'preview', PREVIEW);
    await expect(checkboxes(page).first()).toBeVisible();
    await submitted(page, drives, apply, upload);
    await checkHeight(page, 'submitted', CONF);
  });

  test('TC-R1-97-77 (height) the documents and the preview with an edit window are not higher than before', async ({
    page,
    drives,
    apply,
    upload,
    edit,
  }) => {
    await drives.setClock(T_DOCS);
    const service = { service_group: 'N', nco: false, msp: false };
    await docsDraft(page, drives, apply, upload, P7, service);
    await checkHeight(page, 'documents', UD);

    // The profile is saved at the real time: its education years are after the window of the drive.
    await edit.drive(DE);
    await drives.setClock('');
    const person = await drives.cand(page, P1);
    await edit.moveTo(page, person, E_SUBMIT);
    expect((await apply.draft(page, DE)).status()).toBe(201);
    for (const [index, [section, values]] of (
      [
        ['personal', V2_PERSONAL],
        ['service', SVC_H(3, 0, 0)],
        ['education', EDUCATION],
      ] as const
    ).entries()) {
      const saved = await apply.save(page, section, index + 1, values, DE);
      expect(saved.status(), `${section}: ${await saved.text()}`).toBe(200);
    }
    await bothFiles(page, upload, DE);
    await checkHeight(page, 'preview-edit-window', `/drives/${DE}/apply?section=preview`);
    await expect(checkboxes(page).first()).toBeVisible();
  });
});
