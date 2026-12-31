// The condensed submitted page (R1-97 Task C6): the navy band with the number, the time, the payment
// or the completion text and the PDF link in its states, then the read-only answers. The accounts,
// the drives and the pictures are synthetic.
import { t } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { THEMES, V320, V375, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { boxOf, cutTexts } from './layout-world';
import { DL, makePdf } from './pdf-world';
import {
  CONF,
  draftD4,
  fillPreview,
  openPreview,
  submitAndWait,
  submitByRequest,
} from './submit-world';
import { T1 } from './upload-world';
import { T_NOFEE, Z0, Z_CONF, Z_NUMBER, expect, test } from './zero-fee-world';

const V1366 = { width: 1366, height: 768 };
const TEXTS = 'h1, h2, dt, dd, p, li, .rb-id, .rb-btn';
const PDF_NAME = t('en', 'pdf.download');

function main(page: Page): Locator {
  return page.getByRole('main');
}

function band(page: Page): Locator {
  return main(page).locator('section.rb-submitted');
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(main(page).locator('#rb-apply-section-title')).toBeVisible();
  await expect(band(page).locator('a[data-ready="true"]')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test.describe('the submitted page', () => {
  test.beforeEach(async ({ page, drives }) => {
    test.setTimeout(180_000);
    await drives.setClock(T1);
    await page.setViewportSize(V1366);
  });

  test('TC-R1-97-73 fee due: the band after the submit, and the read-only answers', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await openPreview(page);
    await fillPreview(page, 'Kolkata');
    expect(await submitAndWait(page)).toBe(200);
    await expect(page).toHaveURL(ORIGIN + CONF);
    const title = main(page).getByRole('heading', { level: 2, name: 'Application submitted' });
    await expect(title).toBeFocused();

    for (const size of [V1366, V375]) {
      const label = String(size.width);
      await page.setViewportSize(size);
      await open(page, CONF);
      await expect(band(page).locator('.rb-id'), label).toHaveText('WC240000001');
      await expect(band(page).getByText('ANANYA MONDAL', { exact: true }), label).toBeVisible();
      await expect(
        band(page).getByText('Submitted on 10 March 2024, 12:00 pm', { exact: true }),
        label,
      ).toBeVisible();
      const pay = band(page).getByRole('button', { name: 'Pay the fee', exact: true });
      await expect(pay, label).toHaveAttribute('aria-disabled', 'true');
      await expect(pay, label).toHaveAccessibleDescription('Payment is not open yet.');
      await expect(band(page).getByRole('link', { name: PDF_NAME, exact: true })).toBeVisible();
      await expect(band(page).locator('img')).toHaveCount(0);
      expect(await cutTexts(page, TEXTS), label).toEqual([]);
      expect(await page.evaluate(findReflowProblems, size.width), label).toEqual([]);
      // The number is the largest text of the band.
      const sizes = await band(page).evaluate((root) => {
        const px = (element: Element | null): number =>
          element === null ? 0 : parseFloat(getComputedStyle(element).fontSize);
        return [px(root.querySelector('.rb-id')), px(root.querySelector('h2'))];
      });
      expect(sizes[0] ?? 0, label).toBeGreaterThan(sizes[1] ?? Infinity);
      // The answers stay below the band, with no control and no Edit link.
      await expect(main(page).locator('h2')).toHaveText([
        'Application submitted',
        'Personal details',
        'Service',
        'Education',
        'Photo, signature and documents',
        'Declaration',
        'Help',
      ]);
      await expect(main(page).locator('input, select, textarea')).toHaveCount(0);
      await expect(main(page).getByRole('link', { name: /^Edit/ })).toHaveCount(0);
      await expect(main(page).locator('ol.rb-declare-list > li')).toHaveCount(5);
      await expect(main(page).getByText('Kolkata', { exact: true })).toBeVisible();
    }

    // At 1366 px short values are side by side, and the band with its actions is low.
    await page.setViewportSize(V1366);
    await open(page, CONF);
    const rows = main(page).locator('.rb-review').first().locator('.rb-review-row');
    const [first, second] = [await boxOf(rows.nth(0)), await boxOf(rows.nth(1))];
    expect(second.left).toBeGreaterThanOrEqual(first.right);
    expect(Math.abs(second.top - first.top)).toBeLessThan(2);
    const box = await boxOf(band(page));
    expect(box.bottom - box.top).toBeLessThanOrEqual(300);
    // R1-147 (owner decision of 2026-12-29): 1 notice with the date of the details. It has its own
    // limit; the limit of the other parts of the page stays.
    const notice = await boxOf(main(page).locator('.rb-submitted-page > .rb-notice'));
    const noticeHeight = notice.bottom - notice.top;
    expect(noticeHeight).toBeLessThanOrEqual(60);
    const gap = 12;
    expect(
      (await main(page).evaluate((m) => m.scrollHeight)) - noticeHeight - gap,
    ).toBeLessThanOrEqual(1600);
  });

  test('TC-R1-97-73 no fee: the completion text and no payment', async ({ page, drives, zero }) => {
    await zero.drive();
    await drives.setClock(T_NOFEE);
    await zero.draft(page);
    await submitByRequest(page, Z0);
    for (const size of [V1366, V375]) {
      await page.setViewportSize(size);
      for (const lang of ['en', 'bn'] as const) {
        const label = `${lang} ${String(size.width)}`;
        await open(page, `${lang === 'bn' ? '/bn' : ''}${Z_CONF}`);
        await expect(band(page).locator('.rb-id'), label).toHaveText(Z_NUMBER);
        await expect(
          band(page).getByText(t(lang, 'submitted.complete'), { exact: true }),
          label,
        ).toBeVisible();
        await expect(band(page).getByRole('button'), label).toHaveCount(0);
        expect(await cutTexts(page, TEXTS), label).toEqual([]);
      }
    }
  });

  test('TC-R1-97-73 the PDF: not ready, an error, and ready', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    const input = await draftD4(page, drives, apply, upload);
    await submitByRequest(page);
    await open(page, CONF);
    const link = band(page).getByRole('link', { name: PDF_NAME, exact: true });
    const note = band(page).getByRole('status');
    await expect(note).toHaveText(t('en', 'pdf.note'));
    await link.click();
    await expect(note).toHaveText(t('en', 'pdf.notReady'));
    await expect(link).toBeFocused();
    await page.route(`**${DL()}`, (route) => route.fulfill({ status: 503, body: '' }));
    await link.click();
    await expect(note).toHaveText(t('en', 'pdf.unavailable'));
    await expect(page).toHaveURL(ORIGIN + CONF);
    await page.unroute(`**${DL()}`);
    await makePdf(input.mobile);
    const wait = page.waitForEvent('download');
    await link.click();
    expect((await wait).suggestedFilename()).toBe('WC240000001.pdf');
  });

  test('TC-R1-97-73 the 3 themes, the focus rings on the band, 320 px and A+', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    await draftD4(page, drives, apply, upload);
    await submitByRequest(page);
    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
      await open(page, CONF);
      expect(await axeViolations(page), theme).toEqual([]);
      const colours = await band(page).evaluate((root) => {
        const deep = getComputedStyle(root).backgroundColor;
        const texts = Array.from(
          root.querySelectorAll('h2, dt, dd, .rb-dateline, #rb-pay-note, #rb-pdf-note'),
        );
        return texts.map((text) => [getComputedStyle(text).color, deep] as const);
      });
      expect(colours).toHaveLength(8);
      for (const pair of colours) {
        expect(contrastRatio(...pair), theme).toBeGreaterThanOrEqual(
          theme === 'contrast' ? 7 : 4.5,
        );
      }
      await band(page).locator('a').focus();
      await page.keyboard.press('Shift+Tab');
      const ring = await band(page).evaluate((root) => {
        const focused = document.activeElement;
        return focused === null || !root.contains(focused)
          ? null
          : ([
              getComputedStyle(focused).outlineColor,
              getComputedStyle(root).backgroundColor,
            ] as const);
      });
      if (ring === null) throw new Error('no focus in the band');
      expect(contrastRatio(...ring), theme).toBeGreaterThanOrEqual(3);
    }
    for (const size of ['100', '120'] as const) {
      await setDisplayCookies(context, { theme: 'light', size }, ORIGIN);
      for (const viewport of [V375, V320]) {
        await page.setViewportSize(viewport);
        for (const lang of ['en', 'bn'] as const) {
          const label = `${lang} ${String(viewport.width)} ${size}`;
          await open(page, `${lang === 'bn' ? '/bn' : ''}${CONF}`);
          expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
          expect(await cutTexts(page, TEXTS), label).toEqual([]);
          for (const target of await band(page).locator('a, button').all()) {
            const box = await boxOf(target);
            expect(box.bottom - box.top, label).toBeGreaterThanOrEqual(44);
          }
          // The date is on 1 line, and the time is on 1 line.
          const line = await band(page)
            .locator('.rb-dateline')
            .evaluate((p) => {
              const range = document.createRange();
              range.selectNodeContents(p);
              const lines = new Set(
                Array.from(range.getClientRects()).map((r) => Math.round(r.top)),
              );
              const right = Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
              return { lines: lines.size, out: right - p.getBoundingClientRect().right };
            });
          expect(line.lines, label).toBeLessThanOrEqual(2);
          expect(line.out, label).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
