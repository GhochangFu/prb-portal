// The application form in Bengali (R1-14, TC-R1-14-59): <html lang="bn">, the Bengali texts of
// the drive file, the Bengali name of the account, the Bengali font of the portal, no text cut, a
// Bengali error with Bengali digits, and the language switch with the same stored values.
import { t } from '@prb/ui';
import type { Page, Response } from '@playwright/test';
import { ORIGIN } from '../world';
import { P1, SVC_H, T1, expect, test } from './apply-world';

const PAGE = '/drives/wbp_cons_2024/apply';
const NAME = 'রাহুল মণ্ডল';

async function switchTo(page: Page, name: string): Promise<void> {
  const group = page.getByRole('group', { name: /^(Language|ভাষা)$/ });
  await group.getByRole('link', { name, exact: true }).click();
}

test.describe('the application form in Bengali', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-14-59 the Bengali page, its error and the language switch', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, { ...P1, name: NAME });
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
    const fonts: Response[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'font') fonts.push(response);
    });

    await page.goto(`/bn${PAGE}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    const steps = page.getByRole('navigation', { name: t('bn', 'frame.stepsLabel'), exact: true });
    await expect(steps.locator('.rb-hstep-name')).toHaveText([
      'ব্যক্তিগত তথ্য',
      'পরিষেবা',
      'শিক্ষা',
      'ছবি, স্বাক্ষর ও নথি',
      t('bn', 'apply.step.preview'),
    ]);
    await expect(page.getByRole('banner')).toContainText(NAME);
    await steps.getByRole('link', { name: 'পরিষেবা' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/bn${PAGE}?section=service`);
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 2, name: 'পরিষেবা', exact: true }),
    ).toBeVisible();
    const group = main.getByRole('group', { name: 'পরিষেবা গোষ্ঠী', exact: true });
    await expect(group.getByRole('radio', { name: 'হোম গার্ড' })).toBeChecked();
    await expect(group.getByRole('radio', { name: 'কোনোটিই নয়' })).not.toBeChecked();
    const years = main.getByRole('textbox', { name: 'পরিষেবা: বছর', exact: true });
    await expect(years).toHaveValue('3');

    await years.fill('41');
    await main.getByRole('button', { name: 'সংরক্ষণ করে এগিয়ে যান' }).click();
    const summary = main.locator('.rb-errsum');
    await expect(summary).toBeFocused();
    const error = await summary.getByRole('link').first().innerText();
    expect(error).toContain('৪০');
    expect(error).toContain('পরিষেবা: বছর');
    expect(error).not.toMatch(/[0-9]/);
    await expect(main.locator('[id="service_years-error"]')).toHaveText(error);
    // The title of a page with an error has the Bengali prefix (item gate).
    await expect(page).toHaveTitle(/^ত্রুটি: পরিষেবা – /);

    // The Bengali font of the portal.
    const label = main.locator('label[for="service_years"]');
    const font = await label.evaluate((node) => getComputedStyle(node).fontFamily);
    expect(font).toMatch(/^"?Noto Sans Bengali/);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const bengaliFonts = fonts.filter((response) => response.url().includes('bengali'));
    expect(bengaliFonts.length).toBeGreaterThan(0);
    for (const response of fonts) expect(response.url().startsWith(`${ORIGIN}/`)).toBe(true);
    // No text is cut and no character is lost.
    const cut = await main
      .locator('h1, h2, label, legend, .rb-choice span, .rb-error-msg, .rb-errsum a, dt, dd')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent),
      );
    expect(cut).toStrictEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => window.innerWidth),
    );
    expect(await page.locator('body').innerText()).not.toContain('�');

    await switchTo(page, 'English');
    await expect(page).toHaveURL(new RegExp(`^${ORIGIN}${PAGE}(\\?section=service)?$`));
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.goto(`${PAGE}?section=service`);
    const english = page.getByRole('main');
    await expect(
      english.getByRole('group', { name: 'Service group', exact: true }).getByRole('radio', {
        name: 'Home Guard',
      }),
    ).toBeChecked();
    await expect(english.getByRole('textbox', { name: 'Service: years', exact: true })).toHaveValue(
      '3',
    );
    await expect(
      english.getByRole('textbox', { name: 'Service: months', exact: true }),
    ).toHaveValue('0');
    await expect(english.getByRole('textbox', { name: 'Service: days', exact: true })).toHaveValue(
      '0',
    );
    const [row] = await apply.draftRows();
    expect(row?.version).toBe(3);
  });
});
