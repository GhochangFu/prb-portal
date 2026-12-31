// The download link of the application PDF on the confirmation page (R1-17 Task 11): the link and
// its note, the text "not ready" before the PDF exists, the download after the jobs made the PDF
// (with a real Chromium), the Bengali page, axe in the 3 themes, and no PDF without a session or
// for another candidate.
import { t } from '@prb/ui';
import type { Download, Locator, Page } from '@playwright/test';
import { THEMES, V1280, V390, axeViolations, setDisplayCookies } from '../../helpers';
import { pdfText } from '../../pdf/pdf-read';
import { ORIGIN } from '../world';
import { DL, downloadBytes, makePdf, submitIn } from './pdf-world';
import { CONF, draftD4, submitByRequest } from './submit-world';
import { P1, T1, expect, test } from './upload-world';

type Lang = 'en' | 'bn';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function pdfLink(page: Page, lang: Lang): Locator {
  return main(page).getByRole('link', { name: t(lang, 'pdf.download'), exact: true });
}

function pdfNote(page: Page): Locator {
  return main(page).locator('#rb-pdf-note');
}

/** Opens CONF in the language and waits for the heading of the confirmation. */
async function openConf(page: Page, lang: Lang): Promise<void> {
  await page.goto(`${lang === 'bn' ? '/bn' : ''}${CONF}`);
  await expect(main(page).locator('#rb-apply-section-title')).toHaveText(
    t(lang, 'submitted.title'),
  );
}

/** Waits until no CSS transition or animation of the page runs (axe reads the colours). */
async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** Clicks the link until the download starts (a click before hydration does nothing). */
async function downloadOf(page: Page, lang: Lang): Promise<Download> {
  let download: Download | undefined;
  await expect(async () => {
    const wait = page.waitForEvent('download', { timeout: 3000 });
    await pdfLink(page, lang).click();
    download = await wait;
  }).toPass();
  if (download === undefined) throw new Error('no download');
  return download;
}

test.describe('the download link of the application PDF', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-17-36 the candidate downloads the application PDF from the confirmation page', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(V1280);
    const input = await draftD4(page, drives, apply, upload);
    await submitByRequest(page);
    await openConf(page, 'en');
    const link = pdfLink(page, 'en');
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', DL());
    await expect(pdfNote(page)).toHaveText(t('en', 'pdf.note'));
    await expect(link).toHaveAttribute('data-ready', 'true');
    // Before the PDF exists: the text "not ready", and the page stays.
    await link.click();
    await expect(pdfNote(page)).toHaveText(t('en', 'pdf.notReady'));
    await expect(page).toHaveURL(`${ORIGIN}${CONF}`);
    // The a11y review: the focus stays on the link, the text is a status, and axe finds nothing.
    await expect(link).toBeFocused();
    await expect(pdfNote(page)).toHaveAttribute('role', 'status');
    await settled(page);
    expect(await axeViolations(page)).toStrictEqual([]);

    await makePdf(input.mobile);
    // No signed link of the PDF object on the page (the previews of the photo and the signature
    // have their own signed links of R1-15; a PDF key starts with documents/).
    expect(await page.content()).not.toContain('/documents/');
    const download = await downloadOf(page, 'en');
    expect(download.suggestedFilename()).toBe('WC240000001.pdf');
    const bytes = await downloadBytes(download);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const text = await pdfText(new Uint8Array(bytes));
    expect(text).toContain('WC240000001');
    expect(text).toContain('ANANYA MONDAL');
    expect(await page.content()).not.toContain('/documents/');
    await expect(page).toHaveURL(`${ORIGIN}${CONF}`);

    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      await openConf(page, 'en');
      if (theme === 'light') await expect(page.locator('html')).not.toHaveAttribute('data-theme');
      else await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(pdfLink(page, 'en')).toBeVisible();
      await settled(page);
      expect.soft(await axeViolations(page), theme).toStrictEqual([]);
    }
  });

  test('TC-R1-17-36 the Bengali page has the Bengali texts and a Bengali PDF', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(V390);
    const input = await draftD4(page, drives, apply, upload);
    await submitIn(page, 'bn');
    await openConf(page, 'bn');
    await expect(pdfLink(page, 'bn')).toBeVisible();
    await expect(pdfNote(page)).toHaveText(t('bn', 'pdf.note'));
    await makePdf(input.mobile);
    const download = await downloadOf(page, 'bn');
    expect(download.suggestedFilename()).toBe('WC240000001.pdf');
    const text = await pdfText(new Uint8Array(await downloadBytes(download)));
    expect(text).toContain(t('bn', 'pdf.form.title'));
    expect(text).toContain('WC240000001');
    await openConf(page, 'bn');
    await expect(pdfLink(page, 'bn')).toBeVisible();
    await settled(page);
    expect(await axeViolations(page)).toStrictEqual([]);
  });

  test('TC-R1-17-37 a browser with no session and another candidate get no PDF', async ({
    page,
    browser,
    playwright,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(V1280);
    const input = await draftD4(page, drives, apply, upload);
    await submitByRequest(page);
    await makePdf(input.mobile);
    const own = await page.request.get(DL(), { maxRedirects: 0 });
    expect(own.status()).toBe(302);

    // No session: CONF goes to the log-in page, and DL gives 401.
    const anonymous = await playwright.request.newContext({ baseURL: ORIGIN });
    try {
      const conf = await anonymous.get(CONF, { maxRedirects: 0 });
      expect(conf.status()).toBeGreaterThanOrEqual(300);
      expect(conf.status()).toBeLessThanOrEqual(399);
      const location = new URL(conf.headers().location ?? '', ORIGIN);
      expect(`${location.pathname}${location.search}`).toBe(
        '/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply',
      );
      const res = await anonymous.get(DL(), { maxRedirects: 0 });
      expect(res.status()).toBe(401);
      expect(await res.text()).not.toContain('WC240000001');
      expect(res.headers().location).toBeUndefined();
    } finally {
      await anonymous.dispose();
    }

    // A second candidate with no application.
    const other = await browser.newContext({ baseURL: ORIGIN });
    try {
      const otherPage = await other.newPage();
      await drives.cand(otherPage, P1);
      const res = await otherPage.request.get(DL(), { maxRedirects: 0 });
      expect(res.status()).toBe(404);
      const body = (await res.json()) as { error: string };
      expect(['drive_not_found', 'application_not_found']).toContain(body.error);
      expect(await res.text()).not.toContain('WC240000001');
      expect(res.headers().location).toBeUndefined();
    } finally {
      await other.close();
    }
  });
});
