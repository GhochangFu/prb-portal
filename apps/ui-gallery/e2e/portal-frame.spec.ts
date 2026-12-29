// R1-58: the portal frame in a real Chromium (revamp §6.1, §6.3): the header bar of 56 px with the
// 16 px wave band, the menu mode below the full-bar width, and the display controls.
import { findReflowProblems } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  fixturePath,
  open,
  THEMES,
  V1024,
  V1200,
  V1280,
  V320,
  V390,
  V767,
  V768,
} from './helpers.js';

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

test('TC-R1-58-14 the bar is 2 rows of 56 and 38 px and holds all items', async ({ page }) => {
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V1280);
    await open(page, 'portal-shell', { lang, size: '100', params: { signedIn: '1' } });
    const bar = await boxOf(page.locator('.rb-bar'));
    // R1-96: the navy row (56 px) and the menu row (38 px).
    near(bar.height, 94, `${lang} bar height`);
    const items = await headerItems(page);
    expect(items.length, lang).toBe(7);
    for (const { name, box } of items) {
      expect(box.top, `${lang} ${name} top`).toBeGreaterThanOrEqual(bar.top - 0.5);
      expect(box.bottom, `${lang} ${name} bottom`).toBeLessThanOrEqual(bar.bottom + 0.5);
    }
    expect(overlaps(items), lang).toEqual([]);
    const nav = await boxOf(page.locator('.rb-bar-nav'));
    near(nav.bottom, bar.bottom, `${lang} menu row bottom`);
    for (const { name, box } of items) {
      if (!name.startsWith('.rb-bar-nav')) {
        expect(box.bottom, `${lang} ${name}`).toBeLessThanOrEqual(bar.top + 56.5);
      }
    }
    await expect(page.locator('.rb-wave')).toHaveCount(0);
    near((await boxOf(page.locator('header.rb-banner'))).height, 94, `${lang} banner height`);
    expect(await page.evaluate(findReflowProblems, 1280), lang).toEqual([]);
    await expect(page.getByText(lang === 'en' ? 'Ananya Mondal' : 'অনন্যা মণ্ডল')).toBeVisible();
    await expect(page.getByText('WBPRB25R0412887')).toBeVisible();
    await expect(page.locator('.rb-menu-btn')).toBeHidden();

    // The extra check at the lowest width of the full bar.
    await page.setViewportSize(V1024);
    await expect(page.locator('.rb-menu-btn')).toBeHidden();
    expect(overlaps(await headerItems(page)), `${lang} at 1024 px`).toEqual([]);
    expect(await page.evaluate(findReflowProblems, 1024), `${lang} at 1024 px`).toEqual([]);
  }
});

const NAV_BN = [
  'ড্যাশবোর্ড',
  'বিজ্ঞপ্তি',
  'কীভাবে আবেদন করবেন',
  'আমার আবেদন',
  'অ্যাডমিট কার্ড',
  'প্রোফাইল',
];

/** The 6 nav links, the 6 display buttons and the 2 language links. */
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

const NAV_EN = [
  'Dashboard',
  'Advertisements',
  'How to apply',
  'My applications',
  'Admit cards',
  'Profile',
];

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

test('TC-R1-150-17 the menu after the log-in is on 1 line at each text size, in 2 languages', async ({
  page,
}) => {
  // 1280 px, and the lowest width of the full bar: 1024 px, at A+ 1229 px.
  for (const [size, lowest] of [
    ['90', 1024],
    ['100', 1024],
    ['120', 1229],
  ] as const) {
    for (const width of [1280, lowest]) {
      for (const lang of ['en', 'bn'] as const) {
        const label = `${lang} ${size} at ${String(width)} px`;
        await page.setViewportSize({ width, height: 800 });
        await open(page, 'portal-shell', { lang, size, params: { signedIn: '1' } });
        const links = await page.locator('.rb-bar-nav a').all();
        expect(links.length, label).toBe(6);
        const boxes: { name: string; box: Box }[] = [];
        for (const link of links) {
          boxes.push({ name: (await link.textContent()) ?? '', box: await boxOf(link) });
        }
        const bar = await boxOf(page.locator('.rb-bar-in'));
        const [first] = boxes;
        for (const { name, box } of boxes) {
          near(box.bottom, first?.box.bottom ?? 0, `${label} ${name}`);
          expect(box.right, `${label} ${name}`).toBeLessThanOrEqual(bar.right + 0.5);
          expect(box.height, `${label} ${name}`).toBeGreaterThanOrEqual(24);
        }
        expect(overlaps(boxes), label).toEqual([]);
        expect(overlaps(await headerItems(page)), label).toEqual([]);
        expect(await page.evaluate(findReflowProblems, width), label).toEqual([]);
      }
    }
  }
});

test('TC-R1-58-15 the bar at middle widths and at A+ in Bengali', async ({ page }) => {
  // R1-96: the full bar starts at 1229 px at A+, and at 1024 px at A.
  for (const viewport of [V1200, V1024, V768]) {
    const label = `bn 120 at ${String(viewport.width)} px`;
    await page.setViewportSize(viewport);
    await open(page, 'portal-shell', { lang: 'bn', size: '120', params: { signedIn: '1' } });
    expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
    expect(overlaps(await headerItems(page)), label).toEqual([]);
    await checkMenu(page, 'bn', label);
    expect(await page.evaluate(findReflowProblems, viewport.width), `${label}, menu`).toEqual([]);
  }
  await page.setViewportSize({ width: 1023, height: 800 });
  await open(page, 'portal-shell', { lang: 'bn', size: '100', params: { signedIn: '1' } });
  expect(await page.evaluate(findReflowProblems, 1023)).toEqual([]);
  expect(overlaps(await headerItems(page))).toEqual([]);
  await checkMenu(page, 'bn', 'bn 100 at 1023 px');
});

test('TC-R1-58-16 no wave band; the current page is a tab in Standard and Dark, a plain line in High contrast', async ({
  page,
}) => {
  for (const viewport of [V1280, V390]) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      const label = `${theme} at ${String(viewport.width)} px`;
      await open(page, 'portal-shell', { theme, params: { signedIn: '1' } });
      const header = page.locator('header.rb-banner');
      await expect(page.locator('.rb-wave'), label).toHaveCount(0);
      const images = await header.evaluate((element) =>
        [element, ...Array.from(element.querySelectorAll('*'))].map(
          (node) => getComputedStyle(node).backgroundImage,
        ),
      );
      for (const image of images) expect(image, label).not.toContain('url(');
      if (theme === 'contrast') {
        expect(new Set(images), label).toEqual(new Set(['none']));
        await expect(header, label).toHaveCSS('border-bottom-width', '1px');
        await expect(header, label).toHaveCSS('border-bottom-style', 'solid');
        // The colour of --line in High contrast (tokens.json).
        await expect(header, label).toHaveCSS('border-bottom-color', 'rgb(255, 255, 255)');
      } else {
        await expect(header, label).toHaveCSS('border-bottom-width', '0px');
      }
      if (viewport === V1280) {
        const current = page.locator(".rb-bar-nav a[aria-current='page']");
        const tokens = await current.evaluate((element) => {
          const probe = document.createElement('span');
          element.appendChild(probe);
          const read = (name: string): string => {
            probe.style.color = `var(${name})`;
            return getComputedStyle(probe).color;
          };
          const found = { text: read('--primary-text'), marigold: read('--marigold') };
          probe.remove();
          return found;
        });
        await expect(current, label).toHaveCSS('color', tokens.text);
        if (theme === 'contrast') {
          await expect(current, label).toHaveCSS('border-bottom-color', tokens.marigold);
        }
      }
    }
  }
});

const DISPLAY_EN = [
  'A- Smaller text',
  'A Normal text size',
  'A+ Larger text',
  'Standard',
  'Dark',
  'High contrast',
];

test('TC-R1-58-18 phone header is 1 row of 56 px and the orange edge; content starts in the first screen', async ({
  page,
}) => {
  for (const viewport of [V390, V767]) {
    const label = `${String(viewport.width)} px`;
    await page.setViewportSize(viewport);
    await open(page, 'portal-shell', { lang: 'en', params: { signedIn: '1' } });
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await expect(menu, label).toBeVisible();
    await expect(menu, label).toHaveAttribute('aria-expanded', 'false');
    // R1-96: 56 px and the orange edge.
    near((await boxOf(page.locator('.rb-bar'))).height, 61, `${label} bar height`);
    await expect(page.locator('.rb-logo'), label).toBeVisible();
    await expect(page.getByRole('link', { name: 'Log out' }), label).toBeVisible();
    for (const name of NAV_EN) {
      await expect(page.getByRole('link', { name, exact: true }), `${label} ${name}`).toBeHidden();
    }
    for (const name of DISPLAY_EN) {
      await expect(
        page.getByRole('button', { name, exact: true }),
        `${label} ${name}`,
      ).toBeHidden();
    }
    for (const name of ['English', 'বাংলা']) {
      await expect(page.getByRole('link', { name, exact: true }), `${label} ${name}`).toBeHidden();
    }
    await expect(page.getByText('Ananya Mondal'), label).toBeHidden();
    await expect(page.getByText('WBPRB25R0412887'), label).toBeHidden();
    const name = await boxOf(page.locator('.rb-brand-name'));
    expect(name.width, label).toBeLessThanOrEqual(1);
    expect(name.height, label).toBeLessThanOrEqual(1);
    await expect(page.locator('.rb-wave'), label).toHaveCount(0);
    expect((await boxOf(page.locator('main'))).top, label).toBeLessThanOrEqual(88);
  }

  // Tablet: menu mode with the full Board name (plan P4).
  await page.setViewportSize(V768);
  await open(page, 'portal-shell', { lang: 'en', params: { signedIn: '1' } });
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  await expect(page.locator('.rb-brand-name')).toBeVisible();
  near((await boxOf(page.locator('.rb-bar'))).height, 61, '768 px bar height');

  // R1-96: menu mode up to 1023 px, the full bar from 1024 px.
  for (const width of [1000, 1023]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, 'portal-shell', { lang: 'en', params: { signedIn: '1' } });
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
    near((await boxOf(page.locator('.rb-bar'))).height, 61, `${String(width)} px bar`);
  }
  await page.setViewportSize(V1280);
  await open(page, 'portal-shell', { lang: 'en', params: { signedIn: '1' } });
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeHidden();
  for (const name of NAV_EN) {
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  }
  near((await boxOf(page.locator('.rb-bar'))).height, 94, '1280 px bar height');
});

/** Opens the menu if it is closed. */
async function openMenu(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
}

/** Clicks a control that loads a new page and waits for it. */
async function clickAndLoad(page: Page, control: Locator): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-e2e-old', '');
  });
  await control.click();
  await page.locator('html[data-e2e-old]').waitFor({ state: 'detached' });
  await page.waitForLoadState('load');
}

test('TC-R1-58-19 the menu holds the nav and the display controls', async ({ page }) => {
  await page.setViewportSize(V390);
  await open(page, 'portal-shell', { lang: 'en', params: { signedIn: '1' } });
  const menu = page.getByRole('button', { name: 'Menu', exact: true });

  // (1) Open: each control is visible and 44 x 44 px or more.
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  const controls = [
    ...NAV_EN.map((name) => page.getByRole('link', { name, exact: true })),
    ...DISPLAY_EN.map((name) => page.getByRole('button', { name, exact: true })),
    page.getByRole('link', { name: 'English', exact: true }),
    page.getByRole('link', { name: 'বাংলা', exact: true }),
  ];
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = await boxOf(control);
    const name = (await control.textContent()) ?? '';
    expect(box.width, name).toBeGreaterThanOrEqual(44);
    expect(box.height, name).toBeGreaterThanOrEqual(44);
  }
  const dark = page.getByRole('button', { name: 'Dark', exact: true }).locator('.rb-bar-set-text');
  await expect(dark).toBeVisible();
  expect((await boxOf(dark)).width).toBeGreaterThan(1);

  // (2) A+ 2 times: a new page with data-text-size="120"; only A+ is pressed.
  for (let i = 0; i < 2; i += 1) {
    await openMenu(page);
    await clickAndLoad(page, page.getByRole('button', { name: 'A+ Larger text', exact: true }));
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    await openMenu(page);
    const pressed = await page
      .locator('button[name="size"]')
      .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-pressed')));
    expect(pressed).toEqual(['false', 'false', 'true']);
  }

  // (3) High contrast.
  await openMenu(page);
  await clickAndLoad(page, page.getByRole('button', { name: 'High contrast', exact: true }));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
  const themes = await page
    .locator('button[name="theme"]')
    .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-pressed')));
  expect(themes).toEqual(['false', 'false', 'true']);

  // (4) Open, then close.
  await openMenu(page);
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  for (const name of NAV_EN) {
    await expect(page.getByRole('link', { name, exact: true })).toBeHidden();
  }
});

test('TC-R1-58-20 Escape closes the menu and returns the focus', async ({ page }) => {
  await page.setViewportSize(V390);
  await open(page, 'portal-shell', { lang: 'en', params: { signedIn: '1' } });
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveCSS('outline-style', 'solid');
  await expect(menu).toHaveCSS('outline-width', '3px');
});

test('TC-R1-58-21 without JavaScript the menu content shows', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: V390,
    ...(baseURL === undefined ? {} : { baseURL }),
  });
  const page = await context.newPage();
  const path = fixturePath('portal-shell', { lang: 'en', params: { signedIn: '1' } });
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  expect(await response?.text()).not.toContain('data-open');
  for (const name of NAV_EN) {
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  }
  for (const name of DISPLAY_EN) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'Log out' })).toBeVisible();
  await expect(page.locator('.rb-menu-btn')).toBeHidden();

  const post = page.waitForResponse(
    (r) => r.url().endsWith('/display') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'A+ Larger text', exact: true }).click();
  expect((await post).status()).toBe(303);
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  const url = new URL(page.url());
  expect(url.searchParams.get('size')).toBe('120');
  expect(url.searchParams.get('signedIn')).toBe('1');
  expect(await page.evaluate(findReflowProblems, 390)).toEqual([]);

  const evil = await context.request.post('/display', {
    form: { size: '120', returnTo: 'https://evil.example/' },
    maxRedirects: 0,
  });
  expect(evil.status()).toBe(303);
  const location = evil.headers().location ?? '';
  expect(location.startsWith('/')).toBe(true);
  expect(location).not.toContain('evil.example');
  expect((await context.request.get('/display', { maxRedirects: 0 })).status()).toBe(405);
  await context.close();
});

/** The inverse focus ring of TC-R1-38-78 in the theme light (a11y.spec.ts). */
const RING_INVERSE_LIGHT = 'rgb(255, 255, 255)';

test('TC-R1-58-23 the footer is 2 rows on a desktop and nothing is cut', async ({ page }) => {
  for (const lang of ['en', 'bn'] as const) {
    for (const params of [{}, { helpline: 'long' }]) {
      const label = `${lang} ${JSON.stringify(params)}`;
      await page.setViewportSize(V1280);
      await open(page, 'portal-footer', { lang, theme: 'light', params });
      const rows = await page.locator('footer .rb-footer-row').all();
      expect(rows, label).toHaveLength(2);
      const boxes = await Promise.all(rows.map(boxOf));
      expect(boxes[0]?.top, label).not.toBe(boxes[1]?.top);
      for (const [index, row] of rows.entries()) {
        const box = boxes[index] as Box;
        for (const child of await row.locator(':scope > *').all()) {
          const top = (await boxOf(child)).top;
          expect(top, `${label} row ${String(index)}`).toBeGreaterThanOrEqual(box.top - 0.5);
          expect(top, `${label} row ${String(index)}`).toBeLessThan(box.bottom);
        }
      }
      const links = await page.locator('footer a').all();
      expect(links, label).toHaveLength(12);
      for (const link of links) await expect(link, label).toBeVisible();

      await page.setViewportSize(V320);
      await open(page, 'portal-footer', { lang, theme: 'light', size: '120', params });
      expect(await page.evaluate(findReflowProblems, 320), label).toEqual([]);

      const query = page
        .locator('footer')
        .getByRole('link', { name: lang === 'bn' ? 'প্রশ্ন পাঠান' : 'Raise a query', exact: true });
      await query.focus();
      const outline = await query.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          width: style.outlineWidth,
          style: style.outlineStyle,
          colour: style.outlineColor,
        };
      });
      expect(outline, label).toEqual({ width: '3px', style: 'solid', colour: RING_INVERSE_LIGHT });
    }
  }
});
