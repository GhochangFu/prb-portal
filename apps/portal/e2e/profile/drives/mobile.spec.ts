// The drive list on a narrow screen (R1-13, TC-R1-13-39): no horizontal scroll, a rule that the
// application form checks, the drives before their window, and the size of each target.
import type { DriveListResponse } from '@prb/eligibility';
import { P3, T2, expect, test } from './drives-world';

test.describe('the drive list on a narrow screen', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T2);
  });

  test('TC-R1-13-39 a narrow screen, an unknown rule and a drive before its window', async ({
    page,
    drives,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await drives.cand(page, P3);
    // The text of the post_gender rule of the first drive, from the answer of the API.
    const answer = (await (
      await page.request.get('/candidate/v1/drives')
    ).json()) as DriveListResponse;
    const postGender = answer.drives[0]?.eligibility.rules.find(
      (rule) => rule.ruleId === 'post_gender',
    );
    expect(postGender?.outcome).toBe('unknown');

    await page.goto('/drives');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(4);
    const first = cards.first();
    await expect(first.locator('h2')).toHaveText('KP SI / LSI / Sergeant 2023');
    const row = first
      .locator('.rb-checks > div')
      .filter({ has: page.getByText(postGender?.text.en ?? '-', { exact: true }) });
    await expect(row.locator('.rb-rule-unknown')).toHaveText('Checked in the application form');
    await expect(row.locator('.rb-rule-unknown svg')).toHaveCount(1);
    await expect(first.getByRole('link', { name: /Start application/ })).toHaveCount(1);

    for (const card of (await cards.all()).slice(1)) {
      await expect(card.locator('.rb-deadline')).toContainText('Opens on');
      expect(await card.locator('.rb-checks > div').count()).toBeGreaterThan(0);
      await expect(card.getByRole('link', { name: /Start application/ })).toHaveCount(0);
    }
    await expect(cards.filter({ hasText: 'WBP SI / LSI 2024' }).locator('.rb-deadline')).toHaveText(
      'Opens on 9 March 2024, 6:00 am',
    );

    const targets = page.locator('main a, main button');
    expect(await targets.count()).toBeGreaterThan(0);
    for (const target of await targets.all()) {
      const box = await target.boundingBox();
      const name = await target.innerText();
      expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
    }
  });
});
