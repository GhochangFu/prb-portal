import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { contrastRatio, findReflowProblems, parseCssColor } from '@prb/ui/testing';
import { FILES_ORIGIN } from './profile/proxy';
import {
  axeViolations,
  backgroundOf,
  BASE_URL,
  clickAndLoad,
  collectCspMessages,
  normalizeCss,
  rgbaOf,
  setDisplayCookies,
  THEMES,
  type ThemeName,
  V1280,
  V320,
  V390,
} from './helpers';

interface ColourToken {
  name: string;
  value: Record<ThemeName, string>;
}

const tokens = JSON.parse(
  readFileSync(new URL('../../../docs/design-system/tokens.json', import.meta.url), 'utf8'),
) as { color: { tokens: ColourToken[] } };

/** The value of a colour token in a theme, with each alias `{name}` resolved. */
function tokenValue(name: string, theme: ThemeName): string {
  const token = tokens.color.tokens.find((t) => t.name === name);
  if (token === undefined) throw new Error(`no colour token ${name}`);
  const value = token.value[theme];
  const alias = /^\{(.+)\}$/.exec(value);
  return alias?.[1] === undefined ? value : tokenValue(alias[1], theme);
}

function rgb(colour: string): string {
  const [r, g, b] = parseCssColor(colour);
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

// TC-R1-38-04: the sans stack of the package, without the Devanagari font (owner decision 2).
const FONT_SANS = '"Public Sans", "Noto Sans Bengali", system-ui, sans-serif';

async function openMenu(page: Page): Promise<void> {
  const menu = page.locator('.rb-menu-btn');
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
}

for (const path of ['/', '/bn']) {
  for (const theme of THEMES) {
    test(`TC-R1-38-75 (portal) ${path} has 0 axe violations in the ${theme} theme`, async ({
      browser,
    }) => {
      const wide = await browser.newContext({ viewport: V1280 });
      await setDisplayCookies(wide, { theme });
      const widePage = await wide.newPage();
      await widePage.goto(`${BASE_URL}${path}`);
      expect(await axeViolations(widePage), '1280 px').toEqual([]);
      await wide.close();

      const narrow = await browser.newContext({ viewport: V320 });
      await setDisplayCookies(narrow, { theme });
      const page = await narrow.newPage();
      await page.goto(`${BASE_URL}${path}`);
      expect(await axeViolations(page), '320 px').toEqual([]);
      // R1-58: the menu panel holds the navigation and the display settings.
      await openMenu(page);
      await expect(page.locator('button[name="size"][value="120"]')).toBeVisible();
      expect(await axeViolations(page), '320 px, menu open').toEqual([]);
      await narrow.close();
    });
  }

  test(`TC-R1-38-76 (portal) ${path} loses no content at 320 px with 120 % text`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: V320 });
    await setDisplayCookies(context, { size: '120' });
    const page = await context.newPage();
    await page.goto(`${BASE_URL}${path}`);
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
    // R1-58: the menu panel holds the navigation and the display settings.
    await openMenu(page);
    await expect(page.locator('button[name="size"][value="120"]')).toBeVisible();
    expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
    await context.close();
  });
}

for (const theme of THEMES) {
  test(`TC-R1-38-77 (portal) the footer, skip and language links keep their contrast on hover in the ${theme} theme`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: V1280 });
    await setDisplayCookies(context, { theme });
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/`);
    const minimum = theme === 'contrast' ? 7 : 4.5;
    const expectedFg = rgb(tokenValue('on-brand-deep', theme));
    const expectedBg = rgb(tokenValue('brand-deep', theme));

    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await skip.focus();
    const links = [
      skip,
      page.getByRole('contentinfo').getByRole('link', { name: 'Raise a query' }),
    ];
    for (const link of links) {
      await link.hover();
      const name = (await link.textContent()) ?? '';
      await expect
        .poll(() => link.evaluate((e) => getComputedStyle(e).color), { message: name })
        .toBe(expectedFg);
      const bg = await link.evaluate(backgroundOf);
      expect(bg, name).toBe(expectedBg);
      expect(contrastRatio(expectedFg, bg), name).toBeGreaterThanOrEqual(minimum);
    }

    // R1-96: the language links are on the navy row: white, and the current language has the orange
    // fill (the other language has a lighter navy on hover). High contrast keeps the colours of R1-58 (the current language in ink).
    for (const [name, token, ground] of theme === 'contrast'
      ? ([
          ['English', 'ink', 'surface'],
          ['বাংলা', 'primary-text', 'surface'],
        ] as const)
      : ([
          ['English', 'on-primary', 'primary'],
          ['বাংলা', 'on-brand-deep', 'brand-deep-hover'],
        ] as const)) {
      const link = page.getByRole('banner').getByRole('link', { name, exact: true });
      await link.hover();
      const fg = rgb(tokenValue(token, theme));
      await expect
        .poll(() => link.evaluate((e) => getComputedStyle(e).color), { message: name })
        .toBe(fg);
      const bg = await link.evaluate(backgroundOf);
      expect(bg, name).toBe(rgb(tokenValue(ground, theme)));
      expect(contrastRatio(fg, bg), name).toBeGreaterThanOrEqual(minimum);
    }
    await context.close();
  });

  test(`TC-R1-38-78 (portal) each focusable element has the focus ring in the ${theme} theme`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: V1280 });
    await setDisplayCookies(context, { theme });
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/`);

    const ring = {
      light: { page: 'rgb(29, 79, 215)', inverse: 'rgb(255, 255, 255)' },
      dark: { page: 'rgb(157, 188, 255)', inverse: 'rgb(255, 255, 255)' },
      contrast: { page: 'rgb(0, 229, 255)', inverse: 'rgb(0, 229, 255)' },
    }[theme];

    let first = '';
    let count = 0;
    for (let i = 0; i < 120; i += 1) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const e = document.activeElement;
        if (e === null || e === document.body) return null;
        const s = getComputedStyle(e);
        // R1-96: the ring of a link of the menu bar is inside the link: its ground is the link.
        const inside = s.outlineOffset === '-3px';
        let node: Element | null = inside ? e : e.parentElement;
        let ground = 'rgb(255, 255, 255)';
        while (node !== null) {
          const bg = getComputedStyle(node).backgroundColor;
          if (bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
            ground = bg;
            break;
          }
          node = node.parentElement;
        }
        const index = Array.from(document.querySelectorAll('*')).indexOf(e);
        return {
          key: `${e.tagName}#${String(index)}`,
          name: `${e.tagName.toLowerCase()} ${e.textContent.trim().slice(0, 40)}`,
          field: e.matches('input, select, textarea, .rb-otp input'),
          // R1-96: the current link of the menu bar is a light tab: the ring of the page.
          // R1-97: the banner of the home page is navy and its panel is orange.
          inverse:
            e.closest('.rb-utility, .rb-banner, .rb-footer, .rb-home-hero, .rb-home-slab') !==
              null && !e.matches('.rb-bar-nav a[aria-current]'),
          // R1-96: a link fills the height of the orange menu bar, so its ring is inside.
          inBar: e.matches('.rb-bar-nav a'),
          style: s.outlineStyle,
          width: s.outlineWidth,
          offset: s.outlineOffset,
          colour: s.outlineColor,
          ground,
        };
      });
      if (focused === null) continue;
      if (focused.key === first) break;
      if (count === 0) first = focused.key;
      count += 1;
      expect(focused.style, focused.name).toBe('solid');
      expect(focused.width, focused.name).toBe('3px');
      expect(focused.offset, focused.name).toBe(
        focused.field ? '0px' : focused.inBar && theme !== 'contrast' ? '-3px' : '2px',
      );
      expect(focused.colour, focused.name).toBe(focused.inverse ? ring.inverse : ring.page);
      expect(contrastRatio(focused.colour, focused.ground), focused.name).toBeGreaterThanOrEqual(3);
    }
    expect(count).toBeGreaterThan(10);
    await context.close();
  });

  test(`TC-R1-38-88 (portal) the colour tokens and the font on html are those of tokens.json in the ${theme} theme`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: V1280 });
    await setDisplayCookies(context, { theme });
    const page = await context.newPage();
    const fontResponses: { url: string; status: number }[] = [];
    page.on('response', (res) => {
      fontResponses.push({ url: res.url(), status: res.status() });
    });
    await page.goto(`${BASE_URL}/`);
    await page.waitForLoadState('networkidle');

    const names = tokens.color.tokens.map((t) => t.name);
    expect(names).toHaveLength(62);
    const values = await page.evaluate((list) => {
      const s = getComputedStyle(document.documentElement);
      return Object.fromEntries(
        [...list, 'font-sans'].map((n) => [n, s.getPropertyValue(`--${n}`).trim()]),
      );
    }, names);
    for (const name of names) {
      const actual = values[name] ?? '';
      const expected = tokenValue(name, theme);
      // The CSS minifier of next build writes a colour in a shorter form: compare the colours.
      expect(rgbaOf(actual), name).toEqual(rgbaOf(expected));
    }
    expect(normalizeCss(values['font-sans'] ?? '')).toBe(normalizeCss(FONT_SANS));

    const family = await page.locator('body').evaluate((e) => getComputedStyle(e).fontFamily);
    expect(family.startsWith('"Public Sans"')).toBe(true);
    expect(fontResponses).toContainEqual({
      url: `${BASE_URL}/fonts/public-sans-latin-400-normal.woff2`,
      status: 200,
    });
    await context.close();
  });
}

test('TC-R1-38-83 (portal) the clicks on the shell give no CSP error and no inline style', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: V390 });
  const page = await context.newPage();
  const cspMessages = collectCspMessages(page);
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const res = await page.goto(`${BASE_URL}/`);
  const csp = res?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("style-src 'self' 'nonce-");
  expect(csp).toContain("font-src 'self'");
  expect(csp).toContain("default-src 'self'");
  expect(csp).not.toContain("'unsafe-inline'");
  // The only other origin is the file store of R1-15 (img-src and connect-src).
  expect(csp.replaceAll(` ${FILES_ORIGIN}`, '')).not.toMatch(/https?:|\*/);

  // R1-58: the display settings and the language links are in the menu panel.
  await openMenu(page);
  await clickAndLoad(page, page.getByRole('button', { name: 'A+ Larger text', exact: true }));
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  await openMenu(page);
  await clickAndLoad(page, page.getByRole('button', { name: 'High contrast', exact: true }));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
  await openMenu(page);
  await clickAndLoad(page, page.getByRole('link', { name: 'বাংলা', exact: true }));
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await page.waitForLoadState('networkidle');

  // Lead change L2: Next.js makes <next-route-announcer style="..."> itself, with no CSP error.
  const styled = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[style]'))
      .filter((e) => e.tagName.toLowerCase() !== 'next-route-announcer')
      .map((e) => e.outerHTML.slice(0, 120)),
  );
  expect(styled).toEqual([]);
  expect(cspMessages).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});
