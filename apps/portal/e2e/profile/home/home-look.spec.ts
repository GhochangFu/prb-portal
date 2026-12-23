// The look of the home page (R1-97 Task A10): LOOK(home) at the clocks with 0, 1 and 2 open drives
// and with drives that open soon, for a visitor and for a candidate.
import type { Page } from '@playwright/test';
import { HOME_LOOK } from '../../home-look';
import { expectLook } from '../../look';
import { A1, ORIGIN } from '../world';
import { C0, C1, C1U, C2, expect, test } from './home-world';

const STATES = [
  ['C0', C0],
  ['C1', C1],
  ['C2', C2],
  ['C1U', C1U],
] as const;

for (const [name, clock] of STATES) {
  for (const who of ['visitor', 'candidate'] as const) {
    test(`TC-R1-97-42 LOOK(home) at ${name}, ${who}`, async ({ browser, world, drives }) => {
      test.setTimeout(300_000);
      await drives.setClock(clock);
      const context = await browser.newContext({ baseURL: ORIGIN });
      try {
        if (who === 'candidate') {
          await world.seedAccount(A1);
          const page = await context.newPage();
          await world.logIn(page, A1);
          await page.goto('/');
          await expect(page.locator('.rb-home-hero-actions a')).toHaveText('Go to your dashboard');
          await page.close();
        }
        await expectLook(context, { ...HOME_LOOK, origin: ORIGIN }, `${name} ${who}`);
      } finally {
        await context.close();
      }
    });
  }
}

/** The number of lines of the text of each link of the panels. */
async function linkLines(page: Page): Promise<number[]> {
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page.locator('main article .rb-btn > span').evaluateAll((all) =>
    all.map((span) => {
      const range = document.createRange();
      range.selectNodeContents(span.firstChild ?? span);
      return new Set(Array.from(range.getClientRects(), (line) => Math.round(line.top))).size;
    }),
  );
}

test('TC-R1-97-42 the link of an advertisement has 1 line at 1024 px and wider', async ({
  page,
  world,
  drives,
}) => {
  await drives.setClock(C2);
  await world.seedAccount(A1);
  for (const who of ['visitor', 'candidate']) {
    if (who === 'candidate') await world.logIn(page, A1);
    for (const path of ['/', '/bn']) {
      for (const width of [1024, 1199, 1200, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        const label = `${who} ${path} ${String(width)}`;
        expect.soft(await linkLines(page), label).toEqual([1, 1]);
      }
    }
  }
});

/** The distance in px between the baseline of the date and that of the first line of the link. */
async function baselineGaps(page: Page): Promise<number[]> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page.locator('.rb-home-notice').evaluateAll((notices) =>
    notices.map((notice) => {
      const [date, link] = ['time', 'a'].map((selector) => {
        // An inline box with no height stands on the baseline of the first line.
        const mark = document.createElement('span');
        mark.className = 'rb-baseline-mark';
        const element = notice.querySelector(selector);
        const text = element?.firstChild;
        if (!element || !text) return Number.NaN;
        const wrap = document.createElement('span');
        element.replaceChild(wrap, text);
        wrap.append(mark, text);
        mark.style.display = 'inline-block';
        const { bottom } = mark.getBoundingClientRect();
        element.replaceChild(text, wrap);
        return bottom;
      });
      return Math.abs((date ?? Number.NaN) - (link ?? Number.NaN));
    }),
  );
}

test('TC-R1-97-42 the date of a notice is on the text line of its link', async ({
  page,
  drives,
}) => {
  await drives.setClock(C2);
  for (const path of ['/', '/bn']) {
    for (const width of [768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const gaps = await baselineGaps(page);
      expect(gaps).toHaveLength(4);
      for (const gap of gaps) expect.soft(gap, `${path} ${String(width)}`).toBeLessThan(0.6);
    }
  }
});

test('TC-R1-97-42 a link of an advertisement with 2 lines has space above and below', async ({
  page,
  drives,
}) => {
  await drives.setClock(C2);
  for (const path of ['/', '/bn']) {
    for (const [width, height] of [
      [320, 0],
      [375, 44],
      [1366, 38],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const label = `${path} ${String(width)}`;
      const lines = Math.max(...(await linkLines(page)));
      const box = await page
        .locator('main article .rb-btn')
        .first()
        .evaluate((link) => {
          const style = getComputedStyle(link);
          return {
            height: link.getBoundingClientRect().height,
            top: parseFloat(style.paddingTop),
            bottom: parseFloat(style.paddingBottom),
          };
        });
      expect.soft(box.top, label).toBeGreaterThanOrEqual(6);
      expect.soft(box.bottom, label).toBeGreaterThanOrEqual(6);
      if (height > 0 && lines === 1) expect.soft(box.height, label).toBe(height);
    }
  }
});
