// R1-58: the page frame of the portal in a real Chromium (revamp §6.1): the page width of 1320 px,
// the page padding of 28 px and 16 px, and the footer at the bottom of a short page (defect W8).
// Signed out; no services.
import { expect, type Page, test } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import {
  axeViolations,
  BASE_URL,
  setDisplayCookies,
  THEMES,
  V1280,
  V1600,
  V320,
  V390,
  V767,
  V768,
} from './helpers';

interface Frame {
  containerMax: string;
  clientWidth: number;
  scrollWidth: number;
  main: { left: number; width: number; paddingLeft: string; paddingRight: string };
  inner: { name: string; left: number; width: number }[];
  /** The home page: the banner, and its inner box and the box of the sections. */
  banner: { left: number; width: number } | null;
  home: { left: number; width: number; paddingLeft: string; paddingRight: string }[];
}

async function frameOf(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    const root = document.querySelector('.rb-portal');
    const main = document.querySelector('main.rb-page');
    if (root === null || main === null) throw new Error('no .rb-portal or main.rb-page');
    const boxOf = (element: Element) => {
      const box = element.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(element);
      return { left: box.left, width: box.width, paddingLeft, paddingRight };
    };
    const banner = document.querySelector('.rb-home-hero');
    const inner = [...document.querySelectorAll('.rb-bar-in, .rb-footer-row')].map((element) => {
      const r = element.getBoundingClientRect();
      return { name: element.className, left: r.left, width: r.width };
    });
    return {
      containerMax: getComputedStyle(root).getPropertyValue('--container-max').trim(),
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      main: boxOf(main),
      inner,
      banner: banner === null ? null : boxOf(banner),
      home: [...document.querySelectorAll('.rb-home-in')].map(boxOf),
    };
  });
}

function near(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${String(actual)}`).toBeLessThanOrEqual(0.5);
}

// R1-97 (owner answer Q8): the banner of the home page has the full width of the window. The page
// width is measured on the main of a page with the normal frame (the page of a path with no page),
// and on the home page on the inner boxes of the banner and of the sections, with the same values.
test('TC-R1-58-08 page width 1320 px and page padding 28 px and 16 px', async ({ page }) => {
  for (const path of ['/no-such-page', '/']) {
    for (const viewport of [V1600, V1280, V768, V767, V390]) {
      const label = `${path} ${String(viewport.width)} px`;
      await page.setViewportSize(viewport);
      await page.goto(`${BASE_URL}${path}`);
      const frame = await frameOf(page);
      expect(frame.containerMax, label).toBe('1320px');
      expect(frame.scrollWidth, label).toBe(frame.clientWidth);
      const boxes = path === '/' ? frame.home : [frame.main];
      expect(boxes.length, label).toBe(path === '/' ? 2 : 1);
      if (path === '/') {
        near(frame.banner?.left ?? -1, 0, `${label} banner left`);
        near(frame.banner?.width ?? 0, frame.clientWidth, `${label} banner width`);
      }
      const pad = viewport.width >= 768 ? '28px' : '16px';
      for (const main of boxes) {
        expect(main.paddingLeft, label).toBe(pad);
        expect(main.paddingRight, label).toBe(pad);
        if (viewport === V1600) {
          near(main.width, 1320, `${label} main width`);
          near(main.left, (frame.clientWidth - 1320) / 2, `${label} main left`);
          const centre = main.left + main.width / 2;
          expect(frame.inner.length, label).toBe(3);
          for (const box of frame.inner) {
            expect(box.width, `${label} ${box.name}`).toBeLessThanOrEqual(1320.5);
            near(box.left + box.width / 2, centre, `${label} ${box.name} centre`);
          }
        } else {
          near(main.width, frame.clientWidth, `${label} main width`);
        }
      }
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

/**
 * The button Log in of /log-in is disabled until the form is hydrated (LogInForm). Then its
 * background and text colours go from the disabled colours to the primary colours in a transition
 * of 0.15 s (.rb-btn). axe must read the end colours, not a colour of the transition: wait until the
 * button is enabled and has no running transition.
 */
async function submitSettled(page: Page): Promise<void> {
  const submit = page.locator('main').getByRole('button', { name: 'Log in', exact: true });
  await expect(submit).toBeEnabled();
  await expect.poll(() => submit.evaluate((button) => button.getAnimations().length)).toBe(0);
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
  // The screens are tall enough that the log-in page is a short page at each width and size, so the
  // strict checks (no scroll, the footer ends at the bottom of the screen) apply to each case.
  for (const viewport of [
    { width: V1280.width, height: 1400 },
    { width: V390.width, height: 1800 },
  ]) {
    for (const size of ['100', '120'] as const) {
      const label = `${String(viewport.width)} px, size ${size}`;
      const context = await browser.newContext({ viewport });
      await setDisplayCookies(context, { size });
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/log-in`);
      await loaded(page);
      const bottom = await bottomOf(page);
      near(bottom.footerBottom, bottom.scrollHeight, `${label} footer bottom`);
      expect(bottom.scrollHeight, label).toBe(bottom.innerHeight);
      near(bottom.footerBottom, bottom.innerHeight, `${label} footer bottom on the screen`);
      expect(bottom.inFooter, label).toBe(true);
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

/**
 * Opens the menu panel of the header: `Menu` on a page with the nav, `Text size and contrast` on a
 * flow page (plan P6).
 */
async function openPanel(page: Page, path: string): Promise<void> {
  const name = path === '/log-in' ? 'Text size and contrast' : 'Menu';
  const toggle = page.locator('header').getByRole('button', { name, exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

for (const path of ['/', '/log-in']) {
  test(`TC-R1-58-44 (b) ${path} loses no content at 320 px with 120 % text`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: V320 });
    await setDisplayCookies(context, { size: '120' });
    const page = await context.newPage();
    await page.goto(`${BASE_URL}${path}`);
    await loaded(page);
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    expect(await page.evaluate(findReflowProblems, 320), 'closed').toEqual([]);
    await openPanel(page, path);
    expect(await page.evaluate(findReflowProblems, 320), 'open').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await context.close();
  });

  test(`TC-R1-58-45 axe on ${path} with the new frame`, async ({ browser }) => {
    for (const theme of THEMES) {
      for (const viewport of [V1280, V390]) {
        const label = `${theme} ${String(viewport.width)} px`;
        const context = await browser.newContext({ viewport });
        await setDisplayCookies(context, { theme });
        const page = await context.newPage();
        await page.goto(`${BASE_URL}${path}`);
        await loaded(page);
        if (viewport === V390) await openPanel(page, path);
        if (path === '/log-in') await submitSettled(page);
        expect(await axeViolations(page), label).toEqual([]);
        await expect(page.getByRole('banner'), label).toHaveCount(1);
        await expect(
          page.getByRole('navigation', { name: 'Main', exact: true }),
          label,
        ).toHaveCount(path === '/' ? 1 : 0);
        await expect(page.locator('main#main'), label).toHaveCount(1);
        await expect(page.getByRole('contentinfo'), label).toHaveCount(1);
        await context.close();
      }
    }
  });
}
