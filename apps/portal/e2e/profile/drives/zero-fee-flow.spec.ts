// The zero-fee application in the browser (R1-69): the final submit on the synthetic drive
// t_nofee_2024 at 1280 px and on a phone (the confirmation says that the application is complete
// and shows no "Pay the fee"), the strip and the drive card with no fee text (R1-151), the fee drive
// wbp_cons_2024 as before, the fixture that does not show at the clock of the other tests, and no
// candidate value in the browser log. The test data is synthetic.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V1280, V390 } from '../../helpers';
import { ORIGIN } from '../world';
import { CONF, draftD4, fillPreview, openPreview, submitAndWait } from './submit-world';
import { NAME, cutTexts, stepper } from './layout-world';
import { P1, T1 } from './upload-world';
import {
  T_NOFEE,
  ZW,
  Z_CONF,
  Z_NAME,
  Z_NUMBER,
  Z0,
  expect,
  feePair,
  noZeroRupee,
  test,
} from './zero-fee-world';

const COMPLETE = t('en', 'submitted.complete');
const PAY = 'Pay the fee';
const PAY_NOTE = 'Payment is not open yet.';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function panel(page: Page, lang: 'en' | 'bn' = 'en'): Locator {
  return main(page).getByRole('region', { name: t(lang, 'submitted.title'), exact: true });
}

function conf(page: Page): Locator {
  return main(page).getByRole('heading', { level: 2, name: 'Application submitted', exact: true });
}

/** The card of the drive list whose h2 is the name. */
function driveCard(page: Page, name: string): Locator {
  return main(page)
    .locator('article')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
}

/** The card of wbp_cons_2024: its name and a date of 2024. The synthetic drive t_docs_2024 of
 *  upload-world.ts has the same name with the dates of 2022, and at T_NOFEE it is upcoming too. */
function consCard(page: Page): Locator {
  return driveCard(page, NAME).filter({ has: page.locator('.rb-deadline', { hasText: '2024' }) });
}

/** The 5 steps of the stepper are each Completed (at 390 px the list opens first). */
async function allCompleted(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    const button = stepper(page).getByRole('button', { name: 'All steps' });
    // A click before hydration does nothing: click again until the list is open, as openPanels
    // of TC-R1-58-43.
    await expect(async () => {
      if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
    }).toPass();
  }
  const items = stepper(page).locator('ol > li');
  await expect(items).toHaveCount(5);
  for (const index of [0, 1, 2, 3, 4]) {
    await expect(items.nth(index).locator('.rb-hstep-state'), String(index)).toHaveText(
      'Completed',
    );
  }
}

/** The checks of the zero-fee confirmation (TC-R1-69-28, TC-R1-69-29). */
async function completePanel(page: Page, label: string): Promise<void> {
  const box = panel(page);
  await expect(box.locator('.rb-id'), label).toHaveText(Z_NUMBER);
  await expect(box.getByText(COMPLETE, { exact: true }), label).toBeVisible();
  await expect(main(page).getByRole('button', { name: PAY }), label).toHaveCount(0);
  await expect(page.getByText(PAY_NOTE), label).toHaveCount(0);
  // R1-151: no Fee pair in the strip when no fee applies.
  await expect(feePair(page), label).toHaveCount(0);
  await noZeroRupee(page, label);
}

/** The flow of TC-R1-69-28 on Z0 from the preview to the confirmation. */
async function zeroFlow(page: Page): Promise<void> {
  await openPreview(page, 'en', Z0);
  await fillPreview(page, 'Kolkata');
  expect(await submitAndWait(page, 'Submit application', Z0)).toBe(200);
  await expect(page).toHaveURL(ORIGIN + Z_CONF);
  await expect(conf(page)).toBeFocused();
}

test.describe('the zero-fee application', () => {
  test.beforeEach(async ({ page, drives, zero }) => {
    await zero.drive();
    await drives.setClock(T_NOFEE);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-69-28 zero-fee flow at 1280 px', async ({ page, zero }) => {
    await zero.draft(page);
    await zeroFlow(page);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(Z_NAME);
    await expect(
      panel(page).getByText('Submitted on 10 March 2021, 12:00 pm', { exact: true }),
    ).toBeVisible();
    await completePanel(page, 'confirmation');
    await allCompleted(page, false);
  });

  test('TC-R1-69-29 zero-fee flow at 390 px; reload', async ({ page, zero }) => {
    await zero.draft(page);
    await page.setViewportSize(V390);
    await zeroFlow(page);
    const pages: [string, () => Promise<unknown>][] = [
      ['after the submit', () => Promise.resolve()],
      ['after the reload', () => page.reload()],
      ['the page of the drive', () => page.goto(ZW)],
    ];
    for (const [label, open] of pages) {
      await open();
      await completePanel(page, label);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(390);
      expect(await page.evaluate(findReflowProblems, 390), label).toEqual([]);
      expect(await cutTexts(page, '.rb-strip-value'), label).toEqual([]);
    }
  });

  for (const viewport of [V1280, V390]) {
    const width = String(viewport.width);

    test(`TC-R1-69-31 strip during the steps (${width} px)`, async ({ page, zero }) => {
      await zero.draft(page);
      await page.setViewportSize(viewport);
      for (const section of ['personal', 'uploads']) {
        const label = `${section} ${width}`;
        await page.goto(`${ZW}?section=${section}`);
        await expect(main(page).locator('#rb-apply-section-title'), label).toBeVisible();
        await expect(feePair(page), label).toHaveCount(0);
        await noZeroRupee(page, label);
      }
    });

    test(`TC-R1-69-32 drive list cards (${width} px)`, async ({ page, drives }) => {
      await page.setViewportSize(viewport);
      await drives.cand(page, P1);
      await page.goto('/drives');
      const zeroCard = driveCard(page, Z_NAME);
      await expect(zeroCard).toHaveCount(1);
      // R1-151: no fee text and no "pay" on the card of a drive with no fee.
      await expect(zeroCard).not.toContainText(/No fee|\bpay\b/i);
      await expect(zeroCard.locator('.rb-drive-fact')).toHaveCount(1);
      await expect(zeroCard).not.toContainText('₹');
      await expect(
        consCard(page).getByText('Fee for your category: ₹170', { exact: true }),
      ).toBeVisible();
      if (viewport === V390) {
        expect(await page.evaluate(findReflowProblems, 390)).toEqual([]);
      }
      await drives.setClock(T1);
      await drives.cand(page, P1);
      await page.goto('/drives');
      await expect(
        consCard(page).getByText('Fee for your category: ₹170', { exact: true }),
      ).toBeVisible();
    });
  }

  test('TC-R1-69-38 the fixture does not leak into other tests', async ({ page, drives }) => {
    await drives.setClock(T1);
    await drives.cand(page, P1);
    await page.goto('/drives');
    await expect(main(page).locator('article')).toHaveCount(3);
    await expect(main(page).getByRole('heading', { level: 2, name: Z_NAME })).toHaveCount(0);
    await expect(main(page).locator(`a[href*="${Z0}"]`)).toHaveCount(0);
    await expect(page.locator(`a[href*="${Z0}"]`)).toHaveCount(0);
  });

  test('TC-R1-69-36 no candidate value in the browser log', async ({ page, zero }) => {
    const logs: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`${error.name} ${error.message}`));

    // The flow of TC-R1-69-28.
    await zero.draft(page);
    await zeroFlow(page);
    await expect(panel(page).locator('.rb-id')).toHaveText(Z_NUMBER);

    // The Bengali pages of TC-R1-69-33.
    await page.goto(`/bn${Z_CONF}`);
    await expect(panel(page, 'bn').getByText(t('bn', 'submitted.complete'))).toBeVisible();
    await page.goto(`/bn${ZW}?section=personal`);
    await expect(main(page).locator('#rb-apply-section-title')).toBeVisible();
    await page.goto('/bn/drives');
    await expect(main(page).locator('article').first()).toBeVisible();

    for (const word of ['ANANYA', '15 June 1995', '1995-06-15', 'Kolkata', Z_NUMBER]) {
      expect(
        logs.filter((text) => text.includes(word)),
        word,
      ).toEqual([]);
    }
  });
});

test.describe('the fee drive after R1-69', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  for (const viewport of [V1280, V390]) {
    test(`TC-R1-69-30 fee drive flow does not change (${String(viewport.width)} px)`, async ({
      page,
      drives,
      apply,
      upload,
    }) => {
      await page.setViewportSize(V1280);
      await draftD4(page, drives, apply, upload);
      await page.setViewportSize(viewport);
      await openPreview(page);
      await fillPreview(page, 'Kolkata');
      expect(await submitAndWait(page)).toBe(200);
      await expect(page).toHaveURL(ORIGIN + CONF);
      await expect(conf(page)).toBeFocused();
      const box = panel(page);
      await expect(box.locator('.rb-id')).toHaveText('WC240000001');
      const pay = box.getByRole('button', { name: PAY, exact: true });
      await expect(pay).toHaveAttribute('aria-disabled', 'true');
      await expect(pay).toHaveAccessibleDescription(PAY_NOTE);
      await expect(feePair(page)).toHaveText('₹170');
      await expect(page.getByText(COMPLETE)).toHaveCount(0);
    });
  }
});
