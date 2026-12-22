// R1-58, review of PR #73 by the owner (2026-12-14): the fixes of the defect and of the minor
// findings, in a real Chromium. Defect 1: a long candidate name must not push Log out off the bar.
import { findReflowProblems } from '@prb/ui/testing';
import { expect, type Page, test } from '@playwright/test';
import { open, V1280, V320, V390 } from './helpers.js';

const LONG_NAME = 'W'.repeat(50) + ' ' + 'M'.repeat(49);

/** Log out is inside the viewport and the point at its centre hits it (clickable). */
async function logOutReachable(page: Page, lang: 'en' | 'bn', label: string): Promise<void> {
  const logOut = page
    .locator('.rb-bar-account')
    .getByRole('link', { name: lang === 'bn' ? 'লগ আউট' : 'Log out', exact: true });
  await expect(logOut, label).toBeVisible();
  const result = await logOut.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      inside: box.left >= 0 && box.right <= width + 0.5,
      hit: hit !== null && element.contains(hit),
      scroll: document.documentElement.scrollWidth - width,
    };
  });
  expect(result, label).toEqual({ inside: true, hit: true, scroll: 0 });
}

test('defect 1: a name of 100 upper-case letters keeps Log out on the bar (1280 px)', async ({
  page,
}) => {
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V1280);
    await open(page, 'portal-shell', {
      lang,
      size: '100',
      params: { signedIn: '1', name: 'long' },
    });
    const label = `${lang} 1280 px`;
    await expect(page.locator('.rb-menu-btn'), label).toBeHidden();
    await logOutReachable(page, lang, label);
    const name = page.locator('.rb-bar .rb-header-user-name');
    // The name is cut with an ellipsis on the screen; the full name stays in the DOM and in the
    // accessibility tree, and in the tooltip.
    await expect(name, label).toHaveText(LONG_NAME);
    await expect(name, label).toHaveAttribute('title', LONG_NAME);
    expect(
      await name.evaluate((element) => ({
        overflow: getComputedStyle(element).textOverflow,
        cut: element.scrollWidth > element.clientWidth,
      })),
      label,
    ).toEqual({ overflow: 'ellipsis', cut: true });
    const snapshot = await page.locator('.rb-bar-user').ariaSnapshot();
    expect(snapshot, label).toContain(LONG_NAME);
    // The name is the only text that is cut (on purpose, with the ellipsis).
    await name.evaluate((element) => {
      element.id = 'cut-name';
    });
    const problems = await page.evaluate(findReflowProblems, 1280);
    expect(
      problems.filter((problem) => !problem.startsWith('div#cut-name: text cut')),
      label,
    ).toEqual([]);
  }
});

test('defect 1: a name of 100 upper-case letters wraps in the menu (320 px)', async ({ page }) => {
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V320);
    await open(page, 'portal-shell', {
      lang,
      size: '100',
      params: { signedIn: '1', name: 'long' },
    });
    const label = `${lang} 320 px`;
    const menu = page.getByRole('button', { name: lang === 'bn' ? 'মেনু' : 'Menu', exact: true });
    await menu.click();
    await expect(menu, label).toHaveAttribute('aria-expanded', 'true');
    const name = page.locator('.rb-bar-panel .rb-header-user-name');
    await expect(name, label).toBeVisible();
    const box = await name.evaluate((element) => {
      const r = element.getBoundingClientRect();
      return {
        inside: r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5,
        cut: element.scrollWidth > element.clientWidth + 0.5,
        lines: Math.round(r.height / parseFloat(getComputedStyle(element).lineHeight)),
      };
    });
    expect(box.inside, label).toBe(true);
    expect(box.cut, label).toBe(false);
    expect(box.lines, label).toBeGreaterThan(1);
    await logOutReachable(page, lang, label);
    expect(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
  }
});

test('defect 1: with a 20 px browser font, Log out stays on the bar from 1280 to 1536 px', async ({
  page,
}) => {
  // The default font size of the browser (Settings, Appearance, Font size): 20 px.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 20 } });
  for (const lang of ['en', 'bn'] as const) {
    for (const width of [1280, 1400, 1536]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, 'portal-shell', {
        lang,
        size: '100',
        params: { signedIn: '1', name: 'long' },
      });
      const label = `${lang} ${String(width)} px, 20 px font`;
      expect(
        await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
        label,
      ).toBe('20px');
      await logOutReachable(page, lang, label);
      // R1-96: the full bar starts at 1024 px x 1.25. The name is the only text that is cut, with
      // the ellipsis, as at 1280 px with the normal font.
      const names = page.locator('.rb-header-user-name');
      for (const name of await names.all()) {
        await name.evaluate((element) => {
          element.id = 'cut-name';
        });
      }
      const problems = await page.evaluate(findReflowProblems, width);
      expect(
        problems.filter((problem) => !problem.startsWith('div#cut-name: text cut')),
        label,
      ).toEqual([]);
    }
  }
  await cdp.detach();
});

test('finding 7: a field of span 2 makes no extra column when only 1 column fits', async ({
  page,
}) => {
  // A+ and a 20 px browser font: at 1200 to 1300 px the step card of layout-a holds only 1 column
  // of 15rem. A span of 2 there must not make an implicit column that is narrower than 15rem.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 20 } });
  for (const fixture of ['field-grid', 'layout-a']) {
    for (const width of [1200, 1250, 1300]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, fixture, { lang: 'en', size: '120' });
      const label = `${fixture} ${String(width)} px`;
      const grids = await page.locator('.rb-fieldgrid').evaluateAll((elements) =>
        elements.map((grid) => {
          const box = grid.getBoundingClientRect();
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const tracks = getComputedStyle(grid)
            .gridTemplateColumns.split(' ')
            .map((track) => parseFloat(track));
          const outside = Array.from(grid.children).filter(
            (child) => child.getBoundingClientRect().right > box.right + 0.5,
          ).length;
          return {
            narrowest: Math.min(...tracks),
            colMin: Math.min(15 * rem, box.width),
            outside,
            scroll: grid.scrollWidth - grid.clientWidth,
          };
        }),
      );
      expect(grids.length, label).toBeGreaterThan(0);
      for (const grid of grids) {
        expect(grid.narrowest, label).toBeGreaterThanOrEqual(grid.colMin - 1.5);
        expect(grid.outside, label).toBe(0);
        expect(grid.scroll, label).toBeLessThanOrEqual(0);
      }
    }
  }
  await cdp.detach();
});

test('phone nit: "Step 2 of 5" shows once on a phone page with the stepper', async ({ page }) => {
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V390);
    await open(page, 'layout-a', { lang });
    const label = `${lang} 390 px`;
    await expect(page.locator('.rb-hstepper-line'), label).toBeVisible();
    await expect(page.locator('#step .rb-stepcard-step'), label).toBeHidden();

    // On a desktop the step card keeps "Step 2 of 5" (the stepper has no such line there).
    await page.setViewportSize(V1280);
    await expect(page.locator('#step .rb-stepcard-step'), `${lang} 1280 px`).toBeVisible();
  }
  // A step card with no stepper keeps the text on a phone.
  await page.setViewportSize(V390);
  await open(page, 'step-card', { lang: 'en' });
  await expect(page.locator('.rb-stepcard-step').first()).toBeVisible();
});
