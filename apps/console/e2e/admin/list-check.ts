// The checks that each list page of the console must pass (R1-161, pull request 2): the table
// starts on the first screen, and the page has no sideways scroll at each width, also with large
// text. With R1_161_LISTS=<directory> the checks also save a picture of each state. The search
// pages keep their results only in the page, so the checks change the page and never load it again.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

const OUT = process.env.R1_161_LISTS ?? '';
const SCREEN = { width: 1440, height: 900 };
export const WIDTHS = [1440, 1024, 768, 390, 320] as const;

/** The page is ready for a check: hydrated, with its fonts and with no movement. */
export async function settle(page: Page): Promise<void> {
  await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function display(page: Page, theme: string, size: string): Promise<void> {
  await page.evaluate(
    ([t, s]) => {
      const set = (name: string, value: string, off: string): void => {
        if (value === off) document.documentElement.removeAttribute(name);
        else document.documentElement.setAttribute(name, value);
      };
      set('data-theme', t, 'light');
      set('data-text-size', s, '100');
    },
    [theme, size] as const,
  );
}

function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

export async function checkList(page: Page, name: string): Promise<void> {
  await settle(page);
  await page.setViewportSize(SCREEN);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  // The heading of the table and 1 row.
  const first = page.locator('main .rb-console-table tbody tr').first();
  await expect(first, `${name}: a row`).toBeVisible();
  const row = await first.boundingBox();
  expect(
    (row?.y ?? Infinity) + Math.min(row?.height ?? 0, 40),
    `${name}: the first screen`,
  ).toBeLessThan(SCREEN.height);

  await checkWidths(page, name);
}

/** No sideways scroll at each width, also with large text. Then the pictures. */
export async function checkWidths(page: Page, name: string): Promise<void> {
  const wide: string[] = [];
  for (const size of ['100', '120']) {
    await display(page, 'light', size);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const extra = await sideways(page);
      if (extra > 0) wide.push(`${String(width)} px, ${size} %: ${String(extra)} px`);
      // On a phone the rows are cards: nothing in the box is wider than the box.
      const cards = page.locator('main .rb-console-cards').first();
      if (width < 768 && (await cards.count()) > 0) {
        const cut = await cards.evaluate((box) => box.scrollWidth - box.clientWidth);
        if (cut > 0) wide.push(`${String(width)} px, ${size} %, cards: ${String(cut)} px`);
      }
    }
  }
  expect(wide, `${name}: sideways scroll`).toEqual([]);

  if (OUT !== '') {
    await mkdir(OUT, { recursive: true });
    for (const [width, height, theme, size] of [
      [1440, 900, 'light', '100'],
      [1440, 900, 'dark', '100'],
      [1440, 900, 'contrast', '100'],
      [1024, 768, 'light', '100'],
      [1024, 768, 'dark', '100'],
      [1024, 768, 'contrast', '120'],
      [390, 844, 'light', '100'],
      [390, 844, 'dark', '100'],
      [390, 844, 'contrast', '100'],
    ] as const) {
      await page.setViewportSize({ width, height });
      await display(page, theme, size);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });
      const file = `${name}-${String(width)}-${theme}-${size}.png`;
      await page.screenshot({ path: join(OUT, file), fullPage: width === 390 });
    }
  }
  await display(page, 'light', '100');
  await page.setViewportSize(SCREEN);
}
