// R1-58: the portal frame in a real Chromium (revamp §6.1, §6.3): the header bar of 56 px with the
// 16 px wave band, the menu mode below the full-bar width, and the display controls.
import { findReflowProblems } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { open, THEMES, V1024, V1200, V1280, V390, V768 } from './helpers.js';

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
    };
  });
}

/** True when the 2 boxes share an area of more than 0.5 px in each direction. */
function overlap(a: Box, b: Box): boolean {
  const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return x > 0.5 && y > 0.5;
}

/** The header items of TC-R1-58-11 with their boxes. */
async function headerItems(page: Page): Promise<{ name: string; box: Box }[]> {
  const items: { name: string; box: Box }[] = [];
  for (const selector of [
    '.rb-brand',
    '.rb-bar-nav',
    '.rb-bar-set',
    '.rb-bar-user',
    '.rb-bar-account',
  ]) {
    const all = await page.locator(`.rb-bar ${selector}`).all();
    for (const [index, locator] of all.entries()) {
      items.push({ name: `${selector} ${String(index)}`, box: await boxOf(locator) });
    }
  }
  return items;
}

function overlaps(boxes: { name: string; box: Box }[]): string[] {
  const found: string[] = [];
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      if (overlap(a.box, b.box)) found.push(`${a.name} / ${b.name}`);
    }
  }
  return found;
}

function near(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${String(actual)}`).toBeLessThanOrEqual(0.5);
}

test('TC-R1-58-14 the bar is 56 px high and holds all items on 1 row', async ({ page }) => {
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V1280);
    await open(page, 'portal-shell', { lang, size: '100', params: { signedIn: '1' } });
    const bar = await boxOf(page.locator('.rb-bar'));
    near(bar.height, 56, `${lang} bar height`);
    const items = await headerItems(page);
    expect(items.length, lang).toBe(7);
    for (const { name, box } of items) {
      expect(box.top, `${lang} ${name} top`).toBeGreaterThanOrEqual(bar.top - 0.5);
      expect(box.bottom, `${lang} ${name} bottom`).toBeLessThanOrEqual(bar.bottom + 0.5);
    }
    expect(overlaps(items), lang).toEqual([]);
    const wave = await boxOf(page.locator('.rb-wave'));
    near(wave.top, bar.bottom, `${lang} wave top`);
    near(wave.height, 16, `${lang} wave height`);
    near((await boxOf(page.locator('header.rb-banner'))).height, 72, `${lang} banner height`);
    expect(await page.evaluate(findReflowProblems, 1280), lang).toEqual([]);
    await expect(page.getByText(lang === 'en' ? 'Ananya Mondal' : 'অনন্যা মণ্ডল')).toBeVisible();
    await expect(page.getByText('WBPRB25R0412887')).toBeVisible();
    await expect(page.locator('.rb-menu-btn')).toBeHidden();

    // The extra check at the lowest width of the full bar.
    await page.setViewportSize(V1200);
    expect(overlaps(await headerItems(page)), `${lang} at 1200 px`).toEqual([]);
    expect(await page.evaluate(findReflowProblems, 1200), `${lang} at 1200 px`).toEqual([]);
  }
});

const NAV_BN = ['ড্যাশবোর্ড', 'বিজ্ঞপ্তি', 'আমার আবেদন', 'অ্যাডমিট কার্ড', 'প্রোফাইল'];

/** The 5 nav links, the 6 display buttons and the 2 language links. */
function menuControls(page: Page, lang: 'en' | 'bn'): Locator[] {
  const nav = lang === 'bn' ? NAV_BN : NAV_EN;
  return [
    ...nav.map((name) => page.locator('.rb-bar-nav').getByRole('link', { name, exact: true })),
    ...['90', '100', '120'].map((value) => page.locator(`button[name="size"][value="${value}"]`)),
    ...['light', 'dark', 'contrast'].map((value) =>
      page.locator(`button[name="theme"][value="${value}"]`),
    ),
    page.getByRole('link', { name: 'English', exact: true }),
    page.getByRole('link', { name: 'বাংলা', exact: true }),
  ];
}

const NAV_EN = ['Dashboard', 'Advertisements', 'My applications', 'Admit cards', 'Profile'];

async function checkMenu(page: Page, lang: 'en' | 'bn', label: string): Promise<void> {
  const menu = page.getByRole('button', { name: lang === 'bn' ? 'মেনু' : 'Menu', exact: true });
  await expect(menu, label).toBeVisible();
  await menu.click();
  await expect(menu, label).toHaveAttribute('aria-expanded', 'true');
  const boxes: { name: string; box: Box }[] = [];
  for (const [index, control] of menuControls(page, lang).entries()) {
    await expect(control, `${label} ${String(index)}`).toBeVisible();
    boxes.push({ name: String(index), box: await boxOf(control) });
  }
  expect(overlaps(boxes), label).toEqual([]);
}

test('TC-R1-58-15 the bar at middle widths and at A+ in Bengali', async ({ page }) => {
  for (const viewport of [V1280, V1024, V768]) {
    const label = `bn 120 at ${String(viewport.width)} px`;
    await page.setViewportSize(viewport);
    await open(page, 'portal-shell', { lang: 'bn', size: '120', params: { signedIn: '1' } });
    expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
    expect(overlaps(await headerItems(page)), label).toEqual([]);
    await checkMenu(page, 'bn', label);
    expect(await page.evaluate(findReflowProblems, viewport.width), `${label}, menu`).toEqual([]);
  }
  await page.setViewportSize(V1024);
  await open(page, 'portal-shell', { lang: 'bn', size: '100', params: { signedIn: '1' } });
  expect(await page.evaluate(findReflowProblems, 1024)).toEqual([]);
  expect(overlaps(await headerItems(page))).toEqual([]);
  await checkMenu(page, 'bn', 'bn 100 at 1024 px');
});

/** The marigold token of each theme as the browser reports it (tokens.json). */
const MARIGOLD = {
  light: 'rgb(168, 112, 31)',
  dark: 'rgb(224, 164, 88)',
  contrast: 'rgb(255, 210, 63)',
} as const;

const FILLS = ['E0A458', '9DB7C4', '3F6C8C', '1F2D3A'];

test('TC-R1-58-16 wave band of 16 px in Standard and Dark, a plain line in High contrast', async ({
  page,
}) => {
  for (const viewport of [V1280, V390]) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      const label = `${theme} at ${String(viewport.width)} px`;
      await open(page, 'portal-shell', { theme, params: { signedIn: '1' } });
      const wave = page.locator('.rb-wave');
      const header = page.locator('header.rb-banner');
      if (theme === 'contrast') {
        const images = await header.evaluate((element) =>
          [element, ...Array.from(element.querySelectorAll('*'))].map(
            (node) => getComputedStyle(node).backgroundImage,
          ),
        );
        expect(new Set(images), label).toEqual(new Set(['none']));
        await expect(wave, label).toBeHidden();
        await expect(header, label).toHaveCSS('border-bottom-width', '1px');
        await expect(header, label).toHaveCSS('border-bottom-style', 'solid');
        // The colour of --line in High contrast (tokens.json).
        await expect(header, label).toHaveCSS('border-bottom-color', 'rgb(255, 255, 255)');
      } else {
        const image = await wave.evaluate((element) => getComputedStyle(element).backgroundImage);
        expect(image, label).toContain('data:image/svg+xml');
        const fills = [...image.matchAll(/fill=(?:\\?['"])?(?:%23|#)([0-9A-Fa-f]{6})/g)].map((m) =>
          m[1]?.toUpperCase(),
        );
        expect(fills, label).toEqual(FILLS);
        near((await boxOf(wave)).height, 16, `${label} wave height`);
        await expect(header, label).toHaveCSS('border-bottom-width', '0px');
      }
      if (viewport === V1280) {
        const current = page.locator(".rb-bar-nav a[aria-current='page']");
        await expect(current, label).toHaveCSS('border-bottom-color', MARIGOLD[theme]);
        const primaryText = await current.evaluate((element) => {
          const probe = document.createElement('span');
          probe.style.color = 'var(--primary-text)';
          element.appendChild(probe);
          const colour = getComputedStyle(probe).color;
          probe.remove();
          return colour;
        });
        await expect(current, label).toHaveCSS('color', primaryText);
      }
    }
  }
});
