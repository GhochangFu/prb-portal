// The pair Category of the start page strip (R1-67, revamp §6.2 item 2, owner answer OQ4 of #80):
// 4 pairs Advt. no. | Category | Fee | Last date in English and Bengali, and the start page and
// step 1 show the same category.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V1280, V390 } from '../../helpers';
import { ORIGIN } from '../world';
import { P1, T1, expect, test } from './apply-world';
import { W, cutTexts } from './layout-world';

/** The 4 pairs of the strip of the start page for P1 (UR). */
const STRIP4: [string, string][] = [
  ['Advt. no.', 'CONLADYCON24'],
  ['Category', 'General'],
  ['Fee', '₹170'],
  ['Last date', '5 April 2024, 11:59 pm'],
];

function main(page: Page): Locator {
  return page.getByRole('main');
}

async function stripPairs(page: Page): Promise<[string, string][]> {
  return main(page)
    .locator('dl.rb-strip > div')
    .evaluateAll((pairs) =>
      pairs.map((pair): [string, string] => [
        (pair.querySelector('dt')?.textContent ?? '').trim(),
        (pair.querySelector('.rb-strip-value')?.textContent ?? '').trim(),
      ]),
    );
}

/** The strip values have no option code alone, are not cut and the page has no reflow problem. */
async function expectWholeStrip(page: Page, width: number): Promise<void> {
  await expect(main(page).locator('.rb-strip-value', { hasText: /^G$/ })).toHaveCount(0);
  expect(await cutTexts(page, '.rb-strip-value')).toEqual([]);
  expect(await page.evaluate(findReflowProblems, width)).toEqual([]);
}

test.describe('the pair Category of the start page strip', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-67-09 start page strip with 4 pairs, English and Bengali', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    // (a) 1280 px, English.
    await page.setViewportSize(V1280);
    await page.goto(W);
    await expect(main(page).locator('dl.rb-strip > div')).toHaveCount(4);
    expect(await stripPairs(page)).toEqual(STRIP4);
    const warnings = main(page).locator('dl.rb-strip > div.rb-strip-warning');
    await expect(warnings).toHaveCount(1);
    await expect(main(page).locator('dl.rb-strip > div').nth(3)).toHaveClass(
      /\brb-strip-warning\b/,
    );
    await expectWholeStrip(page, 1280);

    // (b) 390 px, Bengali.
    await page.setViewportSize(V390);
    await page.goto(`/bn${W}`);
    await expect(main(page).locator('dl.rb-strip dt')).toHaveText([
      t('bn', 'frame.advtNo'),
      'শ্রেণি',
      t('bn', 'frame.fee'),
      t('bn', 'strip.lastDate'),
    ]);
    const values = main(page).locator('dl.rb-strip .rb-strip-value');
    await expect(values.nth(1)).toHaveText('সাধারণ');
    await expect(main(page).locator('dl.rb-strip .rb-id')).toHaveText('CONLADYCON24');
    await expect(values.nth(2)).not.toHaveText(/[0-9]/);
    await expect(values.nth(3)).not.toHaveText(/[0-9]/);
    await expect(values.nth(2)).toHaveText(/[০-৯]/);
    await expect(values.nth(3)).toHaveText(/[০-৯]/);
    await expectWholeStrip(page, 390);
    // The start page reads the drive list and writes no draft.
    expect((await apply.draftCounts()).drafts).toBe(0);
  });

  test('TC-R1-67-06 (e2e) the start page and step 1 show the same category', async ({
    page,
    drives,
    apply,
  }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, { ...P1, category: 'SC' });
    await page.goto(W);
    await expect(main(page).locator('dl.rb-strip > div')).toHaveCount(4);
    expect(await stripPairs(page)).toContainEqual(['Category', 'SC']);
    const button = main(page).getByRole('button', { name: t('en', 'apply.start.button') });
    await expect(button).toBeEnabled();
    const answer = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith('/application'),
    );
    await button.click();
    expect((await answer).status()).toBe(201);
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);
    await expect(
      main(page).getByRole('heading', { level: 2, name: 'Personal details' }),
    ).toBeVisible();
    expect(await stripPairs(page)).toContainEqual(['Category', 'SC']);
    expect((await apply.draftCounts()).drafts).toBe(1);
  });
});
