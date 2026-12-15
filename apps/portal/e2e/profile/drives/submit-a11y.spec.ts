// Accessibility of the preview and the confirmation (R1-16): axe in the 3 themes, the Bengali
// flow, and the keyboard order with the focus after an error and after the submit.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { THEMES, V1280, V390, axeViolations, setDisplayCookies } from '../../helpers';
import type { AccountInput } from '../world';
import { ORIGIN } from '../world';
import { W, cutTexts } from './layout-world';
import {
  CONF,
  S,
  applicationRows,
  checkboxes,
  draftD4,
  fillPreview,
  openPreview,
  removeAddress,
  submitButton,
  submitByRequest,
  submitted,
} from './submit-world';
import { T1, expect, test } from './upload-world';

type Lang = 'en' | 'bn';
// 2 minutes before and 1 minute after the last date of wbp_cons_2024 (5 April 2024, 11:59 pm IST).
const BEFORE_CLOSE = '2024-04-05T18:28:00.000Z';
const JUST_AFTER_CLOSE = '2024-04-05T18:31:00.000Z';
type PageName = 'PREVIEW' | 'ERRORS' | 'NOTICE' | 'CONF' | 'READONLY';
const PAGES: readonly PageName[] = ['PREVIEW', 'ERRORS', 'NOTICE', 'CONF', 'READONLY'];

function main(page: Page): Locator {
  return page.getByRole('main');
}

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

/** Waits until no CSS transition or animation of the page runs (axe reads the colours). */
async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** The headings of main, in the order of the page, whose level skips a level. */
async function headingSkips(page: Page): Promise<string[]> {
  return main(page).evaluate((root) => {
    const skips: string[] = [];
    let last = 0;
    for (const heading of Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
      const level = Number(heading.tagName.slice(1));
      if (level > last + 1) skips.push(`${heading.tagName} ${heading.textContent}`);
      last = level;
    }
    return skips;
  });
}

/** Clicks "Submit application" and gives the status of the answer of S. */
async function submitAndWait(page: Page, name: string): Promise<number> {
  const answer = page.waitForResponse(
    (response) => new URL(response.url()).pathname === S && response.request().method() === 'POST',
  );
  await submitButton(page, name).click();
  return (await answer).status();
}

/** Opens the page in the language: the errors of TC-R1-16-17 or the notice of TC-R1-16-51. */
async function open(page: Page, name: PageName, lang: Lang, input: AccountInput): Promise<void> {
  const submit = t(lang, 'preview.submit');
  switch (name) {
    case 'PREVIEW':
      await openPreview(page, lang);
      return;
    case 'ERRORS':
      await openPreview(page, lang);
      await submitButton(page, submit).click();
      await expect(main(page).locator('.rb-errsum')).toBeFocused();
      return;
    case 'NOTICE': {
      await openPreview(page, lang);
      await fillPreview(page, 'Kolkata');
      const restore = await removeAddress(input.mobile);
      try {
        expect(await submitAndWait(page, submit)).toBe(409);
      } finally {
        await restore();
      }
      await expect(main(page).locator('div#rb-submit-notice')).toBeFocused();
      return;
    }
    case 'CONF':
      await page.goto(`${prefix(lang)}${CONF}`);
      await expect(main(page).locator('#rb-apply-section-title')).toHaveText(
        t(lang, 'submitted.title'),
      );
      return;
    case 'READONLY':
      await page.goto(`${prefix(lang)}${W}?section=service`);
      await expect(main(page).locator('#rb-apply-section-title')).toHaveText(
        t(lang, 'submitted.title'),
      );
      return;
  }
}

/** The outline width of the focused element, in px. */
function focusOutline(page: Page): Promise<number> {
  return page.evaluate(() => {
    const element = document.activeElement;
    return element === null ? 0 : parseFloat(getComputedStyle(element).outlineWidth);
  });
}

/** A short name of the focused element: the tag, then the id or the text. */
function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null) return 'none';
    const tag = element.tagName.toLowerCase();
    if (tag === 'a') return `a:${element.getAttribute('aria-label') ?? element.textContent}`;
    if (tag === 'button') return `button:${element.textContent.trim()}`;
    return `${tag}:${element.id}`;
  });
}

test.describe('accessibility of the preview and the confirmation', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  for (const name of PAGES) {
    test(`TC-R1-16-55 axe in Standard, Dark and High contrast (${name})`, async ({
      page,
      context,
      drives,
      apply,
      upload,
    }) => {
      test.setTimeout(90_000);
      const done = name === 'CONF' || name === 'READONLY';
      const input = done
        ? await submitted(page, drives, apply, upload)
        : await draftD4(page, drives, apply, upload);
      for (const theme of THEMES) {
        await setDisplayCookies(context, { theme }, ORIGIN);
        for (const lang of ['en', 'bn'] as const) {
          for (const viewport of [V1280, V390]) {
            const label = `${name} ${theme} ${lang} ${String(viewport.width)}`;
            await page.setViewportSize(viewport);
            await open(page, name, lang, input);
            if (theme === 'light') {
              await expect(page.locator('html'), label).not.toHaveAttribute('data-theme');
            } else {
              await expect(page.locator('html'), label).toHaveAttribute('data-theme', theme);
            }
            await settled(page);
            expect.soft(await axeViolations(page), label).toStrictEqual([]);
            await expect.soft(page.locator('h1'), label).toHaveCount(1);
            await expect.soft(page.locator('main#main'), label).toHaveCount(1);
            expect.soft(await headingSkips(page), label).toStrictEqual([]);
            if (viewport === V390 && (name === 'ERRORS' || name === 'NOTICE')) {
              // The error summary and the notice fit the phone width (a11y review nit 11).
              expect
                .soft(await page.evaluate(findReflowProblems, viewport.width), label)
                .toEqual([]);
            }
            if (done) {
              const pay = main(page).getByRole('button', { name: t(lang, 'submitted.pay') });
              await expect
                .soft(pay, label)
                .toHaveAccessibleDescription(t(lang, 'submitted.payNote'));
              await expect
                .soft(main(page).getByText(t(lang, 'submitted.payNote'), { exact: true }), label)
                .toBeVisible();
            }
          }
        }
      }
    });
  }

  for (const viewport of [V1280, V390]) {
    test(`TC-R1-16-56 Bengali flow (${String(viewport.width)} px)`, async ({
      page,
      drives,
      apply,
      upload,
    }) => {
      await draftD4(page, drives, apply, upload);
      await page.setViewportSize(viewport);
      await openPreview(page, 'bn');
      const m = main(page);
      await expect(m.locator('#preview-checklist-lead')).toHaveText(
        t('bn', 'preview.checklist.lead'),
      );
      await expect(checkboxes(page)).toHaveCount(7);
      await expect(
        m.getByRole('checkbox', {
          name: t('bn', 'preview.check.name', { value: 'ANANYA MONDAL' }),
          exact: true,
        }),
      ).toBeVisible();
      await expect(m.getByRole('checkbox', { name: /১৫ জুন ১৯৯৫/ })).toBeVisible();
      await expect(
        m.getByRole('checkbox', { name: t('bn', 'preview.check.photo'), exact: true }),
      ).toBeVisible();
      await expect(m.locator('ol.rb-declare-list > li')).toHaveText(
        (['a', 'b', 'c', 'd', 'e'] as const).map((id) =>
          t('bn', `declaration.constable2024.${id}`),
        ),
      );
      await expect(
        m.getByRole('checkbox', { name: t('bn', 'preview.declaration.agree'), exact: true }),
      ).toBeVisible();
      await expect(submitButton(page, t('bn', 'preview.submit'))).toBeVisible();
      expect(await cutTexts(page, 'label, li, legend')).toEqual([]);
      expect(await page.evaluate(findReflowProblems, viewport.width)).toEqual([]);

      await fillPreview(page, 'কলকাতা');
      expect(await submitAndWait(page, t('bn', 'preview.submit'))).toBe(200);
      await expect(page).toHaveURL(`${ORIGIN}/bn${CONF}`);
      const title = m.getByRole('heading', { level: 2, name: t('bn', 'submitted.title') });
      await expect(title).toBeFocused();
      await expect(
        m.getByRole('region', { name: t('bn', 'submitted.title') }).locator('.rb-id'),
      ).toHaveText('WC24000001');
      const on = m.getByText(/^জমা দেওয়ার তারিখ: /);
      await expect(on).toContainText('১২:০০');
      await expect(on).not.toHaveText(/[0-9]/);
      const rows = await applicationRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.place).toBe('কলকাতা');
      expect(await cutTexts(page, 'label, li, legend')).toEqual([]);
      expect(await page.evaluate(findReflowProblems, viewport.width)).toEqual([]);
    });
  }

  test('TC-R1-16-57 keyboard only, and focus after error and after submit', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    const heading = main(page).locator('#rb-apply-section-title');
    await heading.focus();
    await expect(heading).toBeFocused();
    const stops: string[] = [];
    for (let index = 0; index < 20; index += 1) {
      await page.keyboard.press('Tab');
      const stop = await focused(page);
      stops.push(stop);
      expect(await focusOutline(page), stop).toBeCloseTo(3, 0);
      if (stop === 'button:Submit application') break;
    }
    expect(stops).toEqual([
      'a:Edit Personal details',
      'a:Edit Service',
      'a:Edit Education',
      'a:Edit Photo, signature and documents',
      'input:preview-check-name',
      'input:preview-check-birth_date',
      'input:preview-check-gender',
      'input:preview-check-category',
      'input:preview-check-domicile_state',
      'input:preview-check-photo',
      'input:preview-check-signature',
      'input:preview-declaration',
      'input:preview-place',
      'button:Submit application',
    ]);

    // From the heading again: Space on 6 boxes (not the box of the gender) and the declaration.
    await heading.focus();
    for (let index = 0; index < 4; index += 1) await page.keyboard.press('Tab');
    for (let index = 0; index < 7; index += 1) {
      await page.keyboard.press('Tab');
      if (index !== 2) await page.keyboard.press('Space');
    }
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Kolkata');
    await page.keyboard.press('Tab');
    await expect(submitButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveText(['Tick each box of the checklist.']);
    await page.keyboard.press('Tab');
    await expect(summary.getByRole('link')).toBeFocused();
    await page.keyboard.press('Enter');
    const gender = main(page).locator('#preview-check-gender');
    await expect(gender).toBeFocused();
    await expect(gender).not.toBeChecked();
    await page.keyboard.press('Space');
    await expect(gender).toBeChecked();
    // Tab to "Submit application": 4 boxes, the declaration, the place.
    for (let index = 0; index < 7; index += 1) await page.keyboard.press('Tab');
    await expect(submitButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(ORIGIN + CONF);
    await expect(
      main(page).getByRole('heading', { level: 2, name: 'Application submitted', exact: true }),
    ).toBeFocused();
  });
  test('TC-R1-16-57 (a11y) drive_not_open during the submit: focus on the notice, message in the live region', async ({
    page,
    world,
    drives,
    apply,
    upload,
  }) => {
    const input = await draftD4(page, drives, apply, upload);
    // A new session just before the last moment (the session of T1 ends long before), then the
    // clock moves past the last date while the preview is open.
    await drives.setClock(BEFORE_CLOSE);
    await world.logIn(page, input);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    await drives.setClock(JUST_AFTER_CLOSE);
    expect(await submitAndWait(page, 'Submit application')).toBe(409);
    const closed = 'Applications for this drive closed on 5 April 2024, 11:59 pm.';
    const notice = main(page).locator('#rb-apply-closed');
    await expect(notice).toBeFocused();
    await expect(notice).toHaveAttribute('tabindex', '-1');
    await expect(notice).toContainText(closed);
    await expect(page.locator('#rb-apply-live')).toHaveText(closed);
    await expect(main(page).locator('form')).toHaveCount(0);
    expect(await focusOutline(page)).toBeCloseTo(3, 0);
  });

  test('TC-R1-16-57 (a11y) a save after the submit in another window: focus on the confirmation, the lock in the live region', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await page.goto(`${W}?section=service`);
    const save = main(page).getByRole('button', { name: 'Save and continue', exact: true });
    await expect(save).toBeVisible();
    await submitByRequest(page);
    const answer = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith('/application/sections/service') &&
        response.request().method() === 'PUT',
    );
    await save.click();
    expect((await answer).status()).toBe(409);
    const heading = main(page).getByRole('heading', {
      level: 2,
      name: 'Application submitted',
      exact: true,
    });
    await expect(heading).toBeFocused();
    await expect(page.locator('#rb-apply-live')).toHaveText(
      'You submitted this application. You cannot change it.',
    );
    await expect(
      main(page).getByRole('region', { name: 'Application submitted' }).locator('.rb-id'),
    ).toHaveText('WC24000001');
  });
});
