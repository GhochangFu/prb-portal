// The drive list page in the browser (R1-13): the list from the navigation, a drive that the
// candidate cannot apply to, a profile that is not complete, and the cache header.
import AxeBuilder from '@axe-core/playwright';
import { allowAxeTime } from '../../helpers';
import { P1, P2, T1, expect, test } from './drives-world';

// The 3 open drives of T1, in the order of TC-R1-13-01.
const NAMES_T1 = [
  'KP Constable / Lady Constable 2024',
  'WBP Constable / Lady Constable 2024',
  'WBP SI / LSI 2024',
];
const NUMBERS_T1 = ['KPCONSLADYCONS24', 'CONLADYCON24', 'SUBINSP2024'];

test.describe('the drive list page', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-13-34 the drive list from the navigation', async ({ page, drives }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await drives.cand(page, P1);
    await page.goto('/dashboard');
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Advertisements', exact: true })
      .click();
    await expect(page).toHaveURL(/\/drives$/);

    const cards = page.locator('main article');
    await expect(cards).toHaveCount(3);
    await expect(cards.locator('h2')).toHaveText(NAMES_T1);
    for (const [index, number] of NUMBERS_T1.entries()) {
      const card = cards.nth(index);
      await expect(card.getByText(number, { exact: true })).toBeVisible();
      await expect(card.getByRole('link', { name: /Start application/ })).toHaveCount(1);
      const results = card.locator('.rb-checks dd > span:first-child');
      expect(await results.count()).toBeGreaterThan(0);
      for (const result of await results.all()) {
        await expect(result).toHaveText('Meets the rule');
        await expect(result).toHaveClass('rb-rule-ok');
        await expect(result.locator('svg')).toHaveCount(1);
      }
      await expect(card.getByText('You are 28 years 6 months 17 days')).toBeVisible();
    }
    await expect(cards.first().locator('.rb-deadline')).toHaveText(
      'Last date to apply and pay: 29 March 2024, 11:59 pm',
    );
    await expect(page.locator('h1')).toHaveCount(1);
    allowAxeTime();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations).toStrictEqual([]);
  });

  test('TC-R1-13-24 (d) the page is not kept in a cache', async ({ page, drives }) => {
    await drives.cand(page, P1);
    const res = await page.request.get('/drives');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
  });

  test('TC-R1-13-35 a drive that the candidate cannot apply to', async ({ page, drives }) => {
    await drives.cand(page, P2);
    await page.goto('/drives');
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) {
      await expect(card.getByText('You cannot apply to this advertisement.')).toBeVisible();
      const row = card
        .locator('.rb-checks > div')
        .filter({ has: page.locator('.rb-rule-no', { hasText: 'Does not meet the rule' }) });
      await expect(row.locator('dt')).toContainText('State of domicile');
      await expect(row.locator('.rb-rule-no svg')).toHaveCount(1);
      await expect(card.getByRole('link', { name: 'Edit profile' })).toHaveAttribute(
        'href',
        '/profile',
      );
    }
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(0);
    const text = await page.locator('body').innerText();
    for (const word of ['domicile_ur', '"36"', 'does_not_meet']) {
      expect(text, word).not.toContain(word);
    }
  });

  test('TC-R1-13-38, TC-R1-151-19 a profile that is not complete', async ({ page, drives }) => {
    await drives.cand(page, { ...P1, sections: ['personal'] });
    await page.goto('/drives');
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(3);
    const notice = page.locator('main .rb-notice').first();
    for (const word of ['Your profile is not complete', 'Address', 'Education', 'Language']) {
      await expect(notice).toContainText(word);
    }
    await expect(notice.getByRole('link')).toHaveAttribute('href', '/profile');
    // The notice comes before the first card.
    const before = await notice.evaluate((node) => {
      const first = document.querySelector('main article');
      return first !== null && (node.compareDocumentPosition(first) & 4) !== 0;
    });
    expect(before).toBe(true);
    await expect(cards.locator('h2')).toHaveText(NAMES_T1);
    // TC-R1-151-19: the fee is not known, so no card has the word "pay".
    await expect(cards.first().locator('.rb-deadline')).toHaveText(
      'Last date to apply: 29 March 2024, 11:59 pm',
    );
    for (const card of await cards.all()) {
      await expect(card.locator('.rb-deadline')).toContainText('Last date to apply: ');
      await expect(card).not.toContainText(/\bpay\b/i);
    }
    await expect(page.locator('.rb-checks')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Start application/ })).toHaveCount(0);
    const text = await page.locator('main').innerText();
    expect(text).not.toContain('Meets the rule');
    expect(text).not.toContain('Does not meet the rule');
  });
});
