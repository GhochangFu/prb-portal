// The drive list in Bengali through the language switch (R1-13, TC-R1-13-36): the Bengali names of
// the drive files, the Bengali result words, Bengali digits in the dates and the age, the Bengali
// font, no text cut, and the same results as in English.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { ORIGIN } from '../world';
import { P1, T1, driveFile, expect, test } from './drives-world';

const OPEN_T1 = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'];

function bengaliName(code: string): string {
  const file = JSON.parse(readFileSync(driveFile(code), 'utf8')) as { names: { bn: string } };
  return file.names.bn;
}

// The class of each result word, in the order of the page.
function outcomes(page: Page): Promise<string[]> {
  return page
    .locator('main .rb-checks dd > span:first-child')
    .evaluateAll((nodes: Element[]) => nodes.map((node) => node.getAttribute('class') ?? ''));
}

async function switchTo(page: Page, name: string): Promise<void> {
  const group = page.getByRole('group', { name: /^(Language|ভাষা)$/ });
  await group.getByRole('link', { name, exact: true }).click();
}

test.describe('the drive list in Bengali', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-13-36 the language switch on the drive list', async ({ page, drives }) => {
    await drives.cand(page, P1);
    await page.goto('/drives');
    const english = await outcomes(page);
    expect(english.length).toBeGreaterThan(0);

    await switchTo(page, 'বাংলা');
    await expect(page).toHaveURL(`${ORIGIN}/bn/drives`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    const names = page.locator('main article h2');
    await expect(names).toHaveText(OPEN_T1.map(bengaliName));
    expect(OPEN_T1.map(bengaliName)).toContain('পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪');

    const results = page.locator('main .rb-checks dd > span:first-child');
    for (const result of await results.all()) await expect(result).toHaveText('শর্ত পূরণ হয়েছে');
    for (const line of await page.locator('main .rb-deadline').allInnerTexts()) {
      expect(line).toMatch(/[০-৯]/);
      expect(line).not.toMatch(/[0-9]/);
    }
    // The age value of each drive (a row with no value of its own, as post_gender, has none).
    const values = (await page.locator('main .rb-checks dd .rb-small').allInnerTexts()).filter(
      (value) => value !== '',
    );
    expect(values).toHaveLength(OPEN_T1.length);
    for (const value of values) {
      expect(value).toMatch(/[০-৯]/);
      expect(value).not.toMatch(/[0-9]/);
    }
    const font = await names.first().evaluate((node) => getComputedStyle(node).fontFamily);
    expect(font).toContain('Noto Sans Bengali');
    const cut = await page
      .locator('main article h2, main article dt')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent),
      );
    expect(cut).toStrictEqual([]);
    expect(await page.locator('body').innerText()).not.toContain('�');
    expect(await outcomes(page)).toStrictEqual(english);

    await switchTo(page, 'English');
    await expect(page).toHaveURL(`${ORIGIN}/drives`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});
