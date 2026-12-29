// A drive that has an application of the candidate, on the pages of the advertisements in the
// browser (R1-143): the state and the link of the application, and no "Start application".
import AxeBuilder from '@axe-core/playwright';
import { V390, allowAxeTime } from '../../helpers';
import { NAMES, NOW, P1, card, expect, test, withRows } from './applications-world';

test.describe('an advertisement with an application of the candidate', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(NOW);
  });

  test('TC-R1-143-12 the advertisement list shows the state of each application', async ({
    page,
    drives,
    apps,
  }) => {
    await withRows(page, drives, apps, P1);
    await page.goto('/drives');
    await expect(page.locator('main article')).toHaveCount(3);
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(0);

    const sent = card(page, NAMES.wbp_cons_2024);
    await expect(sent.getByText('Submitted – complete', { exact: true })).toBeVisible();
    await expect(sent.getByText('WC000001', { exact: true })).toBeVisible();
    await expect(sent.locator('.rb-checks')).toHaveCount(0);
    await expect(sent.getByRole('link', { name: /^View the application/ })).toHaveAttribute(
      'href',
      '/drives/wbp_cons_2024/apply?section=submitted',
    );
    const draft = card(page, NAMES.wbp_si_2024);
    await expect(draft.getByText('Draft – not submitted', { exact: true })).toBeVisible();
    await expect(draft.getByRole('link', { name: /^Continue the application/ })).toHaveAttribute(
      'href',
      '/drives/wbp_si_2024/apply',
    );

    allowAxeTime();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toStrictEqual([]);
    await page.setViewportSize(V390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });

  test('TC-R1-143-13 the page of 1 advertisement shows the application', async ({
    page,
    drives,
    apps,
  }) => {
    await withRows(page, drives, apps, P1);
    await page.goto('/drives/wbp_cons_2024');
    const banner = page.locator('.rb-home-hero');
    await expect(banner.getByText('Submitted – complete', { exact: true })).toBeVisible();
    await expect(banner.getByText('WC000001', { exact: true })).toBeVisible();
    await expect(
      banner.getByRole('link', { name: 'View the application', exact: true }),
    ).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Start application' })).toHaveCount(0);

    allowAxeTime();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toStrictEqual([]);
  });
});
