// The page "My applications" in the browser (R1-23): the page from the menu at 1280 px, the page at
// 390 px, the Bengali page, the empty state, the page after a real submit and the summary copy, a
// real draft through the draft feed (owner decision of 2026-12-15), and no candidate value in the
// browser log or in a request URL. The action of a complete application downloads the application
// PDF (R1-17, lead request of 2026-12-16, TC-R1-17-64): the rows of the page have no PDF, so a
// click shows the text "not ready" and the page stays.
import { readFile } from 'node:fs/promises';
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import { mergeTests, type Locator, type Page } from '@playwright/test';
import { V1280, V390 } from '../../helpers';
import { ORIGIN } from '../world';
import { driveFile } from '../drives/drives-world';
import { submitByRequest } from '../drives/submit-world';
import { T_NOFEE, Z0, Z_NAME, Z_NUMBER, test as zeroBase } from '../drives/zero-fee-world';
import {
  NAMES,
  NOW,
  P1,
  PAGE,
  card,
  clickUntil,
  expect,
  test,
  withRows,
} from './applications-world';

const zeroTest = mergeTests(test, zeroBase);

const SI_APPLY = `${ORIGIN}/drives/wbp_si_2024/apply`;
const CONS_PDF = '/candidate/v1/drives/wbp_cons_2024/application/pdf';

function continueLink(page: Page): Locator {
  return card(page, NAMES.wbp_si_2024).getByRole('link', { name: /Continue the application/ });
}

function downloadLink(page: Page): Locator {
  return card(page, NAMES.wbp_cons_2024).getByRole('link', { name: /^Download the application/ });
}

/** Clicks the PDF link of a card (after hydration) and waits for the text "not ready" of the card;
 * the page stays. */
async function clickNotReady(page: Page, link: Locator, lang: 'en' | 'bn' = 'en'): Promise<void> {
  await expect(link).toHaveAttribute('data-ready', 'true');
  const noteId = (await link.getAttribute('aria-describedby')) ?? '';
  expect(noteId).not.toBe('');
  const note = page.locator(`[id="${noteId}"]`);
  await expect(note).toHaveAttribute('role', 'status');
  await link.click();
  await expect(note).toHaveText(t(lang, 'pdf.notReady'));
  await expect(link).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/applications$`));
}

function payButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Pay the fee', exact: true });
}

async function bnName(code: string): Promise<string> {
  const config = JSON.parse(await readFile(driveFile(code), 'utf8')) as {
    names: { bn: string };
  };
  return config.names.bn;
}

test.describe('the page My applications', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(NOW);
  });

  test('TC-R1-23-31 the page at 1280 px from the menu', async ({ page, drives, apps }) => {
    await page.setViewportSize(V1280);
    await withRows(page, drives, apps, P1);
    await page.goto('/dashboard');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await clickUntil(
      page,
      nav.getByRole('link', { name: 'My applications', exact: true }),
      ORIGIN + PAGE,
    );

    await expect(nav.getByRole('link', { name: 'My applications', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const banner = page.locator('header.rb-banner');
    await expect(banner.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Admit cards', exact: true })).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('My applications');
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(3);
    await expect(cards.locator('h2')).toHaveText([
      NAMES.wbp_si_2024,
      NAMES.kp_cons_2024,
      NAMES.wbp_cons_2024,
    ]);
    // Layout A of R1-58: the compact header and cards of 1320 px or less.
    await expect(banner.locator('.rb-bar')).toBeVisible();
    for (const article of await cards.all()) {
      const box = await article.boundingBox();
      expect(box?.width ?? Infinity).toBeLessThanOrEqual(1320);
    }
    const cons = card(page, NAMES.wbp_cons_2024);
    await expect(cons.locator('.rb-id')).toHaveText('WC000001');
    await expect(cons.getByText('Submitted – complete', { exact: true })).toBeVisible();
    const si = card(page, NAMES.wbp_si_2024);
    await expect(si.getByText('Draft – not submitted', { exact: true })).toBeVisible();
    await expect(si).not.toContainText('Not submitted yet');
    await expect(si).not.toContainText('WS-DRAFT-0001');

    await clickUntil(page, continueLink(page), SI_APPLY);
    await page.goto(PAGE);
    await expect(downloadLink(page)).toHaveAttribute('href', CONS_PDF);
    await clickNotReady(page, downloadLink(page));
  });

  test('TC-R1-23-32 the page at 390 px', async ({ page, drives, apps }) => {
    await page.setViewportSize(V390);
    await withRows(page, drives, apps, P1);
    await page.goto(PAGE);
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(3);
    for (const article of await cards.all()) await expect(article).toBeVisible();
    // 1 column: the same left side, and each card below the one before.
    const boxes = await cards.evaluateAll((list) =>
      list.map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top };
      }),
    );
    const first = boxes[0];
    if (first === undefined) throw new Error('no card');
    for (const [index, box] of boxes.entries()) {
      expect(Math.abs(box.left - first.left), `card ${String(index)}`).toBeLessThanOrEqual(1);
      if (index > 0) expect(box.top).toBeGreaterThan(boxes[index - 1]?.top ?? Infinity);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    expect(await page.evaluate(findReflowProblems, 390)).toStrictEqual([]);

    // The menu links are behind the button Menu (it shows after hydration).
    const banner = page.locator('header.rb-banner');
    const menu = banner.getByRole('button', { name: 'Menu', exact: true });
    await expect(async () => {
      if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
    }).toPass();
    for (const name of ['Dashboard', 'My applications', 'Admit cards']) {
      await expect(banner.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');

    // Each action has a target of 44 x 44 px or more.
    const targets = page.locator('main a, main button');
    expect(await targets.count()).toBeGreaterThan(0);
    for (const target of await targets.all()) {
      const box = await target.boundingBox();
      const text = (await target.textContent()) ?? '';
      expect(box?.width ?? 0, text).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0, text).toBeGreaterThanOrEqual(44);
    }
  });

  test('TC-R1-23-35 the Bengali page', async ({ page, drives, apps }) => {
    await page.setViewportSize(V1280);
    await withRows(page, drives, apps, P1);
    await page.goto('/bn/applications');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.locator('h1')).toHaveText('আমার আবেদন');
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(3);
    await expect(cards.locator('h2')).toHaveText([
      await bnName('wbp_si_2024'),
      await bnName('kp_cons_2024'),
      await bnName('wbp_cons_2024'),
    ]);
    const main = page.getByRole('main');
    const go = main.getByRole('link', {
      name: new RegExp(t('bn', 'applications.action.continue')),
    });
    const download = main.getByRole('link', {
      name: new RegExp(`^${t('bn', 'applications.action.download')}`),
    });
    await expect(go).toBeVisible();
    await expect(download).toBeVisible();
    await expect(go).toHaveAttribute('href', '/bn/drives/wbp_si_2024/apply');
    // The PDF route of the API has no language part (R1-17, TC-R1-17-64).
    await expect(download).toHaveAttribute('href', CONS_PDF);
    await clickNotReady(page, download, 'bn');
    const pay = main.getByRole('button', { name: t('bn', 'submitted.pay'), exact: true });
    await expect(pay).toBeVisible();
    await expect(pay).toHaveAccessibleDescription(t('bn', 'submitted.payNote'));

    await page.setViewportSize(V390);
    await expect(cards).toHaveCount(3);
    expect(await page.evaluate(findReflowProblems, 390)).toStrictEqual([]);
  });

  test('TC-R1-23-36 the empty state', async ({ page, drives, apps }) => {
    const input = await drives.cand(page, P1);
    // No summary row: the fixture apps removed each row before the test.
    const id = await apps.accountId(input.mobile);
    expect(await apps.paymentState(id, 'wbp_cons_2024')).toBeUndefined();
    await page.goto(PAGE);
    await expect(page.getByText('You have no applications yet.', { exact: true })).toBeVisible();
    await expect(page.locator('main article')).toHaveCount(0);
    await clickUntil(
      page,
      page.getByRole('main').getByRole('link', { name: 'See the advertisements' }),
      `${ORIGIN}/drives`,
    );
  });

  // The drive of fee 0 of R1-69 (t_nofee_2024): wbp_cons_2024 has a fee for the category of P1,
  // so its submit writes pending. The zero-fee submit writes not_required (owner decision of
  // 2026-12-15; lead note of 2026-12-16: keep only the not_required branch).
  zeroTest(
    'TC-R1-23-37 the page after a real submit and the summary copy',
    async ({ page, drives, zero, apps }) => {
      await zero.drive();
      await drives.setClock(T_NOFEE);
      await page.setViewportSize(V1280);
      const input = await zero.draft(page);
      await submitByRequest(page, Z0);
      await apps.copy();
      const id = await apps.accountId(input.mobile);
      expect(await apps.paymentState(id, Z0)).toBe('not_required');

      await page.goto(PAGE);
      const nofee = card(page, Z_NAME);
      await expect(nofee).toBeVisible();
      await expect(page.locator('main article')).toHaveCount(1);
      await expect(nofee.locator('.rb-id')).toHaveText(Z_NUMBER);
      await expect(nofee.getByText('Submitted – complete', { exact: true })).toBeVisible();
      const pdf = nofee.getByRole('link', { name: /^Download the application/ });
      await expect(pdf).toHaveAttribute('href', `/candidate/v1/drives/${Z0}/application/pdf`);
      // The PDF jobs did not run: the text "not ready", and the page stays.
      await clickNotReady(page, pdf);
      await expect(payButton(page)).toHaveCount(0);
    },
  );

  test('TC-R1-23-48 a real draft reaches the page through the summary copy', async ({
    page,
    drives,
    apply,
    apps,
  }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);
    expect((await apply.draft(page, 'wbp_si_2024')).status()).toBe(201);
    await apps.copy();

    await page.goto(PAGE);
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(1);
    const si = card(page, NAMES.wbp_si_2024);
    await expect(si.getByText('Draft – not submitted', { exact: true })).toBeVisible();
    await expect(si).not.toContainText('Not submitted yet');
    await expect(continueLink(page)).toBeVisible();
    await clickUntil(page, continueLink(page), SI_APPLY);
  });

  test('TC-R1-23-39 no candidate value in the browser log or in a request URL', async ({
    page,
    drives,
    apps,
  }) => {
    const logs: string[] = [];
    const urls: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`${error.name} ${error.message}`));
    page.on('request', (request) => urls.push(request.url()));

    const { input, id } = await withRows(page, drives, apps, P1);
    await page.goto(PAGE);
    await clickUntil(page, continueLink(page), SI_APPLY);
    await page.goto(PAGE);
    await clickNotReady(page, downloadLink(page));
    await page.goto(PAGE);
    const pay = payButton(page);
    await expect(pay).toBeVisible();
    // The button is aria-disabled (inactive): Playwright waits for an enabled element, so the
    // click is forced, as a person can still press it.
    await pay.click({ force: true });
    await expect(page).toHaveURL(ORIGIN + PAGE);

    for (const word of ['WC000001', 'KC000007', 'ANANYA MONDAL', input.mobile]) {
      expect(
        logs.filter((text) => text.includes(word)),
        word,
      ).toEqual([]);
    }
    for (const url of urls) {
      for (const word of [id, 'WC000001', 'KC000007', 'WS-DRAFT-0001']) {
        expect(url, word).not.toContain(word);
      }
      if (url.startsWith('data:') || url.startsWith('blob:')) continue;
      expect(new URL(url).origin, url).toBe(ORIGIN);
    }
  });
});
