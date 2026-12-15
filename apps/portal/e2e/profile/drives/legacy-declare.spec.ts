// R1-60 in the browser: the 2 upload declarations (revamp §8.1, §8.2, §8.7, lead decisions L2,
// L5): a tick and an untick are stored with the draft and audited, a failed tick goes back with a
// plain text, a double press sends 1 request, a tick during an upload shares the queue of the
// page, "Save and continue" refuses a missing declaration, the read-only view after the close,
// and no name and no declaration in a page with no session. Group F of the test-case file.
import { t } from '@prb/ui';
import type { Page } from '@playwright/test';
import { axeViolations } from '../../helpers';
import { ORIGIN } from '../world';
import { AFTER_CLOSE, draftD3, newEvents, stepCard } from './layout-world';
import {
  DP,
  DS,
  U,
  card,
  closeRules,
  declarationBox,
  declarationPuts,
  draftD3F,
  openRules,
  quartersPng,
  tickByApi,
} from './legacy-world';
import { FILES_ORIGIN, P1, T1, expect, test } from './upload-world';

const TICKED = 'application.declaration_ticked';
const UNTICKED = 'application.declaration_unticked';

async function openStep(page: Page): Promise<void> {
  await page.goto(U);
  await expect(card(page, 'photo')).toBeVisible();
}

/** Opens the rules window from a card and closes it: the declaration of its tab is enabled. */
async function enable(page: Page, kind: 'photo' | 'signature'): Promise<void> {
  await openRules(page, kind);
  await closeRules(page);
  await expect(declarationBox(page, kind)).toBeEnabled();
}

/** Waits until n previews of the page loaded (their read links are requests of the page). */
async function previewsLoaded(page: Page, n: number): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator('main img.rb-file-preview')
        .evaluateAll(
          (images) => images.filter((image) => (image as HTMLImageElement).naturalWidth > 0).length,
        ),
    )
    .toBe(n);
}

function declarationAnswer(page: Page, kind: 'photo' | 'signature') {
  return page.waitForResponse(
    (res) => res.request().method() === 'PUT' && res.url().includes(`/declarations/${kind}`),
  );
}

test.describe('R1-60 the upload declarations', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-60-22 a tick stores the declaration', async ({ page, drives, apply, upload }) => {
    await draftD3F(page, drives, apply, upload);
    await openStep(page);
    await enable(page, 'photo');
    const puts = declarationPuts(page);
    const before = (await apply.driveEvents(TICKED)).length;
    const answer = declarationAnswer(page, 'photo');
    await declarationBox(page, 'photo').check();
    expect((await answer).status()).toBe(200);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.body).toEqual({ version: 6, textVersion: 1, lang: 'en', ticked: true });
    const rows = await apply.draftRows();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.version)).toBe(7);
    expect(rows[0]?.declarations).toEqual({
      photo: {
        textKey: 'upload.declaration.photo',
        textVersion: 1,
        lang: 'en',
        tickedAt: '2024-03-10T06:30:00.000Z',
      },
    });
    expect(await newEvents(apply, TICKED, before)).toBe(1);

    await page.reload();
    await expect(declarationBox(page, 'photo')).toBeChecked();
    await expect(declarationBox(page, 'photo')).toBeEnabled();
    await expect(declarationBox(page, 'signature')).not.toBeChecked();
    await expect(declarationBox(page, 'signature')).toBeDisabled();
  });

  test('TC-R1-60-23 an untick removes the declaration', async ({ page, drives, apply, upload }) => {
    await draftD3F(page, drives, apply, upload);
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    await openStep(page);
    const box = declarationBox(page, 'photo');
    await expect(box).toBeChecked();
    const puts = declarationPuts(page);
    const before = (await apply.driveEvents(UNTICKED)).length;
    const answer = declarationAnswer(page, 'photo');
    await box.uncheck();
    expect((await answer).status()).toBe(200);
    expect(puts.map((put) => put.body)).toEqual([
      { version: 7, textVersion: 1, lang: 'en', ticked: false },
    ]);
    const rows = await apply.draftRows();
    expect(Number(rows[0]?.version)).toBe(8);
    expect(rows[0]?.declarations).toEqual({});
    expect(await newEvents(apply, UNTICKED, before)).toBe(1);
    await expect(box).toBeEnabled();
    await expect(box).not.toBeChecked();

    await page.reload();
    await expect(box).not.toBeChecked();
    await expect(box).toBeDisabled();
  });

  test('TC-R1-60-24 a failed tick goes back; no technical text', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(90_000);
    await draftD3F(page, drives, apply, upload);
    await openStep(page);
    const cases = [
      {
        label: '(a) draft_changed',
        status: 409,
        body: { error: 'draft_changed' },
        text: t('en', 'apply.changed'),
      },
      {
        label: '(b) declaration_outdated',
        status: 409,
        body: { error: 'declaration_outdated' },
        text: t('en', 'upload.declaration.outdated'),
      },
      {
        label: '(c) drive_not_open',
        status: 409,
        body: { error: 'drive_not_open' },
        text: t('en', 'upload.error.drive_not_open'),
      },
      {
        label: '(d) 503',
        status: 503,
        body: { error: 'unavailable' },
        text: t('en', 'upload.declaration.failed'),
      },
      { label: '(e) network cut', status: 0, body: {}, text: t('en', 'upload.declaration.failed') },
    ];
    const box = declarationBox(page, 'photo');
    for (const item of cases) {
      const pattern = '**/application/declarations/photo';
      await page.route(pattern, async (route) => {
        if (item.status === 0) {
          await route.abort();
          return;
        }
        await route.fulfill({
          status: item.status,
          contentType: 'application/json',
          body: JSON.stringify(item.body),
        });
      });
      if (await box.isDisabled()) await enable(page, 'photo');
      await box.click();
      const alert = stepCard(page).locator('[role="alert"]');
      await expect(alert, item.label).toHaveCount(1);
      await expect(alert, item.label).toHaveText(item.text);
      await expect(box, item.label).not.toBeChecked();
      const text = await page.getByRole('main').innerText();
      for (const word of ['409', '503', 'draft_changed', 'declaration_outdated', 'stack']) {
        expect(text, `${item.label}: ${word}`).not.toContain(word);
      }
      await page.unroute(pattern);
    }
  });

  test('TC-R1-60-25 a double press of the checkbox', async ({ page, drives, apply, upload }) => {
    await draftD3F(page, drives, apply, upload);
    await openStep(page);
    await enable(page, 'photo');
    const puts = declarationPuts(page);
    const before = (await apply.driveEvents(TICKED)).length;
    const answers: number[] = [];
    page.on('response', (res) => {
      if (res.request().method() === 'PUT' && res.url().includes('/declarations/')) {
        answers.push(res.status());
      }
    });
    const answer = declarationAnswer(page, 'photo');
    await declarationBox(page, 'photo').evaluate((el) => {
      (el as HTMLInputElement).click();
      (el as HTMLInputElement).click();
    });
    expect((await answer).status()).toBe(200);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.body).toMatchObject({ version: 6 });
    await expect(stepCard(page).locator('[role="alert"]')).toHaveCount(0);
    const shown = await declarationBox(page, 'photo').isChecked();
    const rows = await apply.draftRows();
    const stored = (rows[0]?.declarations as Record<string, unknown>).photo !== undefined;
    expect(stored).toBe(shown);
    expect(await newEvents(apply, TICKED, before)).toBe(answers.filter((s) => s === 200).length);
  });

  test('TC-R1-60-26 a tick during an upload: 1 queue, no conflict', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await draftD3(page, drives, apply);
    await openStep(page);
    await enable(page, 'photo');
    const added = (await apply.driveEvents('application.file_added')).length;
    const ticked = (await apply.driveEvents(TICKED)).length;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 50,
      downloadThroughput: 50000,
      uploadThroughput: 50000,
    });
    const photo = card(page, 'photo');
    const stored = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().startsWith(FILES_ORIGIN),
    );
    await photo.locator('input[type="file"]').setInputFiles(quartersPng());
    const dialog = page.getByRole('dialog', { name: 'Crop the photo' });
    await dialog.getByRole('button', { name: 'Use this photo' }).click();
    await stored;
    const answer = declarationAnswer(page, 'photo');
    await declarationBox(page, 'photo').check();
    expect((await answer).status()).toBe(200);
    await expect(photo.locator('.rb-upload')).toHaveAttribute('data-state', 'done', {
      timeout: 60_000,
    });
    await expect(stepCard(page).locator('[role="alert"]', { hasText: 'changed' })).toHaveCount(0);
    const rows = await apply.draftRows();
    expect(Number(rows[0]?.version)).toBe(6);
    expect((rows[0]?.declarations as Record<string, unknown>).photo).toBeDefined();
    const files = await upload.fileRows();
    expect(files.filter((row) => row.slot === 'photo' && row.state === 'checked')).toHaveLength(1);
    expect(await newEvents(apply, 'application.file_added', added)).toBe(1);
    expect(await newEvents(apply, TICKED, ticked)).toBe(1);
  });

  test('TC-R1-60-27 "Save and continue" refuses a missing declaration', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    const save = page.getByRole('button', { name: 'Save and continue', exact: true });
    const summary = page.locator('.rb-errsum');
    const api: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/candidate/v1/')) api.push(request.url());
    });

    // (a) D3F, no declaration, the window never opened
    await draftD3F(page, drives, apply, upload);
    await openStep(page);
    await previewsLoaded(page, 2);
    api.length = 0;
    await save.click();
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('heading')).toHaveText('There are 2 problems');
    const linksA = summary.getByRole('link');
    await expect(linksA).toHaveText([
      'Open the photo rules and samples, then tick the declaration.',
      'Open the signature rules and samples, then tick the declaration.',
    ]);
    await expect(linksA.nth(0)).toHaveAttribute('href', '#rb-upload-photo-rules');
    await expect(linksA.nth(1)).toHaveAttribute('href', '#rb-upload-signature-rules');
    expect(api, '(a) no request').toEqual([]);
    await linksA.first().click();
    await expect(page.locator('#rb-upload-photo-rules')).toBeFocused();

    // (b) the photo ticked; the signature enabled and not ticked
    await context.clearCookies();
    await draftD3F(page, drives, apply, upload);
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    await openStep(page);
    await previewsLoaded(page, 2);
    await enable(page, 'signature');
    api.length = 0;
    await save.click();
    await expect(summary).toBeFocused();
    const linksB = summary.getByRole('link');
    await expect(linksB).toHaveText(['Tick the declaration: Full signature in longhand']);
    await expect(linksB).toHaveAttribute('href', '#rb-upload-signature-declaration');
    expect(api, '(b) no request').toEqual([]);
    await linksB.click();
    await expect(declarationBox(page, 'signature')).toBeFocused();

    // (c) D3, both ticked, no file
    await context.clearCookies();
    await draftD3(page, drives, apply, P1);
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    expect((await tickByApi(page, 'signature')).status()).toBe(200);
    await openStep(page);
    api.length = 0;
    await save.click();
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveText([
      'Add: Photograph',
      'Add: Full signature in longhand',
    ]);
    expect(api, '(c) no request').toEqual([]);

    // (d) D3F with both ticked
    await context.clearCookies();
    await draftD3F(page, drives, apply, upload);
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    expect((await tickByApi(page, 'signature')).status()).toBe(200);
    await openStep(page);
    await save.click();
    await expect(
      stepCard(page).locator('.rb-notice', {
        hasText: 'All photo, signature and document uploads are saved.',
      }),
    ).toBeVisible();
    await expect(summary).toHaveCount(0);
  });

  test('TC-R1-60-56 the read-only view after the close', async ({
    page,
    drives,
    apply,
    upload,
    world,
  }) => {
    test.setTimeout(120_000);
    const input = await draftD3F(page, drives, apply, upload);
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    expect((await tickByApi(page, 'signature')).status()).toBe(200);
    await drives.setClock(AFTER_CLOSE);
    await world.logIn(page, input);
    await page.goto(U);
    const main = page.getByRole('main');
    await expect(main.locator('img.rb-file-preview')).toHaveCount(2);
    for (const img of await main.locator('img.rb-file-preview').all()) {
      await expect(img).toBeVisible();
    }
    await expect(main).toContainText(`Ticked: ${DP}`);
    await expect(main).toContainText(`Ticked: ${DS}`);
    await expect(main.locator('input')).toHaveCount(0);
    for (const name of ['Choose photo', 'Replace photo', 'Choose file', 'Save and continue']) {
      await expect(main.getByRole('button', { name, exact: true }), name).toHaveCount(0);
      await expect(main.locator('label.rb-btn', { hasText: name }), name).toHaveCount(0);
    }
    await expect(
      main.getByRole('button', { name: 'See the rules and samples', exact: true }).first(),
    ).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });

  test('TC-R1-60-64 no session: no name and no declaration in the page', async ({
    browser,
    drives,
    apply,
    upload,
  }) => {
    const setup = await browser.newContext({ baseURL: ORIGIN });
    const setupPage = await setup.newPage();
    await draftD3F(setupPage, drives, apply, upload);
    expect((await tickByApi(setupPage, 'photo')).status()).toBe(200);
    expect((await tickByApi(setupPage, 'signature')).status()).toBe(200);
    await setup.close();

    const other = await browser.newContext({ baseURL: ORIGIN });
    const cases: readonly (readonly [string, string])[] = [
      [U, '/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply'],
      [`/bn${U}`, '/bn/log-in?returnTo=%2Fbn%2Fdrives%2Fwbp_cons_2024%2Fapply'],
    ];
    for (const [path, location] of cases) {
      const answer = await other.request.get(path, { maxRedirects: 0 });
      expect(answer.status(), path).toBeGreaterThanOrEqual(300);
      expect(answer.status(), path).toBeLessThan(400);
      expect(answer.headers().location, path).toBe(location);
      const body = await answer.text();
      for (const word of ['ANANYA', 'Applicant name', 'I have seen how', 'X-Amz-', 'files/']) {
        expect(body, `${path} ${word}`).not.toContain(word);
      }
    }
    await other.close();
  });
});
