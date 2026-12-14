// R1-58: the page frame of the portal in a real Chromium (revamp §6.1): the page width of 1320 px,
// the page padding of 28 px and 16 px, and the footer at the bottom of a short page (defect W8).
// Signed out; no services.
import { expect, type Page, test } from '@playwright/test';
import { BASE_URL, setDisplayCookies, V1280, V1600, V390, V767, V768 } from './helpers';

interface Frame {
  containerMax: string;
  clientWidth: number;
  scrollWidth: number;
  main: { left: number; width: number; paddingLeft: string; paddingRight: string };
  inner: { name: string; left: number; width: number }[];
}

async function frameOf(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    const root = document.querySelector('.rb-portal');
    const main = document.querySelector('main.rb-page');
    if (root === null || main === null) throw new Error('no .rb-portal or main.rb-page');
    const box = main.getBoundingClientRect();
    const style = getComputedStyle(main);
    const inner = [...document.querySelectorAll('.rb-bar-in, .rb-footer-row')].map((element) => {
      const r = element.getBoundingClientRect();
      return { name: element.className, left: r.left, width: r.width };
    });
    return {
      containerMax: getComputedStyle(root).getPropertyValue('--container-max').trim(),
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      main: {
        left: box.left,
        width: box.width,
        paddingLeft: style.paddingLeft,
        paddingRight: style.paddingRight,
      },
      inner,
    };
  });
}

function near(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${String(actual)}`).toBeLessThanOrEqual(0.5);
}

test('TC-R1-58-08 page width 1320 px and page padding 28 px and 16 px', async ({ page }) => {
  for (const viewport of [V1600, V1280, V768, V767, V390]) {
    const label = `${String(viewport.width)} px`;
    await page.setViewportSize(viewport);
    await page.goto(`${BASE_URL}/`);
    const frame = await frameOf(page);
    expect(frame.containerMax, label).toBe('1320px');
    expect(frame.scrollWidth, label).toBe(frame.clientWidth);
    const pad = viewport.width >= 768 ? '28px' : '16px';
    expect(frame.main.paddingLeft, label).toBe(pad);
    expect(frame.main.paddingRight, label).toBe(pad);
    if (viewport === V1600) {
      near(frame.main.width, 1320, `${label} main width`);
      near(frame.main.left, (frame.clientWidth - 1320) / 2, `${label} main left`);
      const centre = frame.main.left + frame.main.width / 2;
      expect(frame.inner.length, label).toBe(3);
      for (const box of frame.inner) {
        expect(box.width, `${label} ${box.name}`).toBeLessThanOrEqual(1320.5);
        near(box.left + box.width / 2, centre, `${label} ${box.name} centre`);
      }
    } else {
      near(frame.main.width, frame.clientWidth, `${label} main width`);
    }
  }
});

/**
 * Waits for the fonts and for the hydration of the header: before it, the menu panel has no
 * data-open and shows (the page without JavaScript, TC-R1-58-21).
 */
async function loaded(page: Page): Promise<void> {
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

interface Bottom {
  footerTop: number;
  footerBottom: number;
  mainBottom: number;
  scrollHeight: number;
  innerHeight: number;
  position: string;
  inFooter: boolean;
}

async function bottomOf(page: Page): Promise<Bottom> {
  return page.evaluate(() => {
    const footer = document.querySelector('footer');
    const main = document.querySelector('main');
    if (footer === null || main === null) throw new Error('no footer or main');
    const box = footer.getBoundingClientRect();
    return {
      footerTop: box.top + window.scrollY,
      footerBottom: box.bottom + window.scrollY,
      mainBottom: main.getBoundingClientRect().bottom + window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      position: getComputedStyle(footer).position,
      inFooter: document.elementFromPoint(10, window.innerHeight - 1)?.closest('footer') != null,
    };
  });
}

test('TC-R1-58-24 no empty band under the footer on a short page (W8)', async ({ browser }) => {
  for (const viewport of [V1280, V390]) {
    for (const size of ['100', '120'] as const) {
      const label = `${String(viewport.width)} px, size ${size}`;
      const context = await browser.newContext({ viewport });
      await setDisplayCookies(context, { size });
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/log-in`);
      await loaded(page);
      const bottom = await bottomOf(page);
      near(bottom.footerBottom, bottom.scrollHeight, `${label} footer bottom`);
      expect(bottom.scrollHeight, label).toBeGreaterThanOrEqual(bottom.innerHeight);
      // At 1280 px with A+ the log-in form is higher than the screen (about 822 px): the page is
      // not short, so only the 2 rules above apply (plan deviation, reported).
      if (viewport === V1280 && size === '100') {
        expect(bottom.scrollHeight, label).toBe(bottom.innerHeight);
        near(bottom.footerBottom, bottom.innerHeight, `${label} footer bottom on the screen`);
        expect(bottom.inFooter, label).toBe(true);
      }
      await context.close();
    }
  }

  const context = await browser.newContext({ viewport: V390 });
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/`);
  await loaded(page);
  const bottom = await bottomOf(page);
  expect(['fixed', 'sticky']).not.toContain(bottom.position);
  expect(bottom.footerTop).toBeGreaterThanOrEqual(bottom.mainBottom - 0.5);
  await context.close();
});
