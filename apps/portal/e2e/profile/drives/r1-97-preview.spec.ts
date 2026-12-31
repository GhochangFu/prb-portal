// The condensed preview step (R1-97 Task C5): the answers and the confirmation in 2 columns from
// 1024 px and in 1 column below, the errors, the lock text of a drive with and without an edit
// window (owner answer Q10), and a double press of the submit. The accounts, the drives and the
// pictures are synthetic.
import { t } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V1024, V320, V375, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { SVC_H, type Apply } from './apply-world';
import type { Drives } from './drives-world';
import { DE, DE2, E_SUBMIT, expect, test, type Edit } from './edit-world';
import { EDUCATION, boxOf, cutTexts, visibleCount } from './layout-world';
import {
  CONF,
  PREVIEW,
  S,
  V2_PERSONAL,
  applicationRows,
  bothFiles,
  checkboxes,
  draftD4,
  fillPreview,
  openPreview,
  submitButton,
} from './submit-world';
import { P1, T1, type Upload } from './upload-world';

const V1366 = { width: 1366, height: 768 };
const LOCK = '.rb-preview-lock';
const PERIOD = 'only in this period: 8 April 2020, 12:00 am to 14 April 2020, 11:59 pm.';
const TEXTS =
  'h2, h3, .rb-legend, .rb-choice span, .rb-preview-list :is(dt, dd), .rb-declare-list li, .rb-preview-lock p, .rb-btn';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function pathOf(code: string, lang: 'en' | 'bn' = 'en'): string {
  return `${lang === 'bn' ? '/bn' : ''}/drives/${code}/apply?section=preview`;
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(checkboxes(page).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/** The lock text with plain spaces. */
async function lockText(page: Page): Promise<string> {
  const parts = await main(page).locator(`${LOCK} p`).allTextContents();
  return parts.map((part) => part.replaceAll('\u00a0', ' ').trim()).join(' ');
}

/** A complete draft of P1 on a drive with an edit window. */
async function editDraft(
  page: Page,
  world: { drives: Drives; apply: Apply; upload: Upload; edit: Edit },
  code: typeof DE | typeof DE2,
): Promise<void> {
  const { drives, apply, upload, edit } = world;
  await edit.drive(code);
  // The profile is saved at the real time: its education years are after the window of the drive.
  await drives.setClock('');
  const person = await drives.cand(page, P1);
  await edit.moveTo(page, person, E_SUBMIT);
  expect((await apply.draft(page, code)).status()).toBe(201);
  for (const [index, [section, values]] of (
    [
      ['personal', V2_PERSONAL],
      ['service', SVC_H(3, 0, 0)],
      ['education', EDUCATION],
    ] as const
  ).entries()) {
    const saved = await apply.save(page, section, index + 1, values, code);
    expect(saved.status(), `${section}: ${await saved.text()}`).toBe(200);
  }
  await bothFiles(page, upload, code);
}

test.describe('the condensed preview step', () => {
  test.beforeEach(async ({ page, drives }) => {
    test.setTimeout(120_000);
    await drives.setClock(T1);
    await page.setViewportSize(V1366);
  });

  test('TC-R1-97-71 all answers, the checklist and the declaration, 2 columns from 1024 px', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await open(page, PREVIEW);
    const answers = main(page).locator('.rb-preview-answers');
    const confirm = main(page).locator('.rb-preview-confirm');
    await expect(answers.locator('h3')).toHaveText([
      'Personal details',
      'Service',
      'Education',
      'Photo, signature and documents',
      'From your profile',
    ]);
    await expect(answers.getByRole('link', { name: /^Edit / })).toHaveCount(4);
    await expect(confirm.getByRole('checkbox')).toHaveCount(8);
    await expect(main(page).locator('input:checked')).toHaveCount(0);
    await expect(confirm.locator('ol.rb-declare-list > li')).toHaveText(
      (['a', 'b', 'c', 'd', 'e'] as const).map((id) => t('en', `declaration.constable2024.${id}`)),
    );
    await expect(confirm.getByRole('textbox', { name: 'Place' })).toHaveValue('');
    expect(await lockText(page)).toBe('After you submit, you cannot change this application.');

    for (const size of [V1366, { width: 1200, height: 768 }, V1024]) {
      await page.setViewportSize(size);
      const [left, right] = [await boxOf(answers), await boxOf(confirm)];
      expect(right.left, `${size.width} px`).toBeGreaterThan(left.right);
      expect(Math.abs(right.top - left.top), `${size.width} px`).toBeLessThan(2);
      expect(await cutTexts(page, TEXTS), `${size.width} px`).toEqual([]);
    }
    await page.setViewportSize(V375);
    const [first, second] = [await boxOf(answers), await boxOf(confirm)];
    expect(second.top).toBeGreaterThanOrEqual(first.bottom);
    // Short values are in 2 columns on a phone.
    const rows = answers.locator('.rb-preview-list').nth(1).locator(':scope > div');
    expect((await boxOf(rows.nth(1))).left).toBeGreaterThan((await boxOf(rows.nth(0))).right - 1);
    expect(await cutTexts(page, TEXTS)).toEqual([]);
  });

  test('TC-R1-97-71 nothing ticked: the 3 errors, and the focus on the summary', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    for (const size of [V1366, V375]) {
      await page.setViewportSize(size);
      await open(page, PREVIEW);
      await submitButton(page).click();
      const summary = main(page).locator('.rb-errsum');
      await expect(summary).toBeFocused();
      await expect(summary.getByRole('link')).toHaveText([
        'Tick each box of the checklist.',
        'Tick the declaration.',
        'Enter the place.',
      ]);
      // The summary is above the 2 columns.
      const cols = await boxOf(main(page).locator('.rb-preview-cols'));
      expect((await boxOf(summary)).bottom).toBeLessThanOrEqual(cols.top);
      await summary.getByRole('link').first().click();
      await expect(checkboxes(page).first()).toBeFocused();
      expect(await cutTexts(page, TEXTS)).toEqual([]);
    }
    expect(await applicationRows()).toHaveLength(0);
  });

  test('TC-R1-97-71 (edit window) the lock text has the period, the limit and the fields', async ({
    page,
    context,
    drives,
    apply,
    upload,
    edit,
  }) => {
    test.setTimeout(240_000);
    await editDraft(page, { drives, apply, upload, edit }, DE);
    await open(page, pathOf(DE));
    expect(await lockText(page)).toBe(
      `After you submit, you can change some answers 1 time, ${PERIOD} ` +
        'Answers that you can change: Category, Service: years, Class X: year of pass.',
    );
    await expect(main(page)).not.toContainText('you cannot change');
    // A date is not on 2 lines, in each language and width.
    for (const [lang, size] of [
      ['en', V1366],
      ['bn', V1366],
      ['en', V375],
      ['bn', V375],
    ] as const) {
      await page.setViewportSize(size);
      await open(page, pathOf(DE, lang));
      const lines = await main(page)
        .locator(`${LOCK} time`)
        .evaluateAll((times) => times.map((time) => time.getClientRects().length));
      expect(lines, `${lang} ${size.width}`).toEqual([1, 1]);
      expect(await cutTexts(page, TEXTS), `${lang} ${size.width}`).toEqual([]);
      if (lang === 'bn') {
        const text = await lockText(page);
        expect(text).toContain('১ বার');
        expect(text).toContain(': ৮ এপ্রিল ২০২০, রাত ১২:০০ থেকে ১৪ এপ্রিল ২০২০, রাত ১১:৫৯');
        expect(text).not.toMatch(/[A-Za-z0-9]/);
        expect(text).not.toContain('পারবেন না');
      }
    }
    for (const theme of ['light', 'dark', 'contrast'] as const) {
      await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
      await open(page, pathOf(DE));
      const colours = await main(page)
        .locator(`${LOCK} p`)
        .first()
        .evaluate((text) => {
          const box = text.closest('.rb-notice') ?? text;
          return [getComputedStyle(text).color, getComputedStyle(box).backgroundColor] as const;
        });
      expect(contrastRatio(...colours), theme).toBeGreaterThanOrEqual(
        theme === 'contrast' ? 7 : 4.5,
      );
      expect(await axeViolations(page), theme).toEqual([]);
    }
    await page.setViewportSize(V320);
    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(context, { theme: 'light', size }, ORIGIN);
      for (const lang of ['en', 'bn'] as const) {
        const label = `${lang} ${size}`;
        await open(page, pathOf(DE, lang));
        expect(await page.evaluate(findReflowProblems, V320.width), label).toEqual([]);
        // The text of the lock stays in its box.
        const out = await main(page)
          .locator(`${LOCK} .rb-notice`)
          .evaluate((box) => {
            const range = document.createRange();
            range.selectNodeContents(box);
            const right = Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
            return right - box.getBoundingClientRect().right;
          });
        expect(out, label).toBeLessThanOrEqual(0);
      }
    }
  });

  test('TC-R1-97-71 (edit window) the limit is the number of the drive', async ({
    page,
    drives,
    apply,
    upload,
    edit,
  }) => {
    await editDraft(page, { drives, apply, upload, edit }, DE2);
    await open(page, pathOf(DE2));
    expect(await lockText(page)).toContain(`you can change some answers up to 2 times, ${PERIOD}`);
    await open(page, pathOf(DE2, 'bn'));
    expect(await lockText(page)).toContain('২ বার');
  });

  test('TC-R1-97-72 2 fast presses of Submit: 1 application, 1 number, 1 audit row', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    const events = (await apply.driveEvents('application.submitted')).length;
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    const answer = page.waitForResponse(
      (response) => new URL(response.url()).pathname === S && response.status() === 200,
    );
    await submitButton(page).dblclick();
    await answer;
    await expect(page).toHaveURL(ORIGIN + CONF);
    await expect(
      main(page).getByRole('heading', { level: 2, name: 'Application submitted', exact: true }),
    ).toBeFocused();
    expect(await visibleCount(page, 'WC240000001')).toBe(1);
    // The page of the submitted application does not state that no change is possible.
    await expect(main(page)).not.toContainText('cannot change');
    const rows = await applicationRows();
    expect(rows.map((row) => row.application_no)).toEqual(['WC240000001']);
    expect((await apply.driveEvents('application.submitted')).length).toBe(events + 1);
  });
});
