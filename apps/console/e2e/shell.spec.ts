import { expect, test } from '@playwright/test';
import { CONSOLE_FUNCTIONS } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import {
  canonicalCss,
  collectCspMessages,
  countStyledElements,
  displayCookies,
  expectedTokenValues,
  expectNoAxeViolations,
  THEMES,
  BASE_URL,
  V1280,
  V320,
} from './helpers';

test('TC-R1-38-29 (console) with no JavaScript at 320 px the display buttons show', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: V320 });
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/sign-in`);
  await expect(page.locator('.rb-display-toggle')).toBeHidden();
  await expect(page.getByRole('button', { name: 'A+ Larger text', exact: true })).toBeVisible();
  // Signed out, the console has no side nav (TC-R1-38-70); the unit and CSS tests cover the
  // side nav with no JavaScript.
  await expect(page.locator('.rb-menu-btn')).toHaveCount(0);
  await context.close();
});

const DRIVE_NAMES = ['WBP Constable 2026 (sample)', 'KP Sub-Inspector 2026 (sample)'];

test.describe('console shell, signed out', () => {
  test.use({ viewport: V1280 });

  test('TC-R1-38-70 shows the signed-out console shell with no function, no drive and no staff', async ({
    page,
  }) => {
    const res = await page.goto('/sign-in');
    expect(res?.status()).toBe(200);
    // The sign-in page has its own title (R1-24 Task 9).
    await expect(page).toHaveTitle('Sign in – WBPRB Admin Console');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    const brand = page.getByRole('banner').getByRole('link', { name: /Admin console/ });
    await expect(brand).toBeVisible();
    await expect(brand).toHaveAttribute('href', '/');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main',
    );
    await expect(page.getByRole('group', { name: 'Text size' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Colour theme' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText('For staff of the Board only');

    await expect(page.getByRole('navigation', { name: 'Console' })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Drive' })).toHaveCount(0);
    await expect(page.locator('select')).toHaveCount(0);
    const text = await page.locator('body').innerText();
    for (const name of [...DRIVE_NAMES, 'Sourav Pal', 'PRB admin', 'Sign out']) {
      expect(text).not.toContain(name);
    }
    await expect(page.getByRole('group', { name: 'Language' })).toHaveCount(0);
    for (const fn of CONSOLE_FUNCTIONS) {
      await expect(page.getByRole('link', { name: fn.label, exact: true })).toHaveCount(0);
      await expect(page.locator(`a[href="${fn.href}"]`)).toHaveCount(0);
    }
    // R1-45: the link to the staff password reset, after the form of /sign-in.
    expect(
      await page.getByRole('link').evaluateAll((links) => links.map((a) => a.getAttribute('href'))),
    ).toEqual(['#main', '/', '/sign-in/forgot']);
    await expectNoAxeViolations(page);
  });

  test('TC-R1-38-32 (console) a path with no page gives 404 in the shell with no technical detail', async ({
    page,
  }) => {
    // Signed out, a path with no page is a session page: 303 to /sign-in (R1-24 proxy.ts). A path
    // under /view/ has no page for the browser in each state.
    const res = await page.goto('/view/no-such-page');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toContainText('For staff of the Board only');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Go to the home page' }),
    ).toHaveAttribute('href', '/');
    const text = await page.locator('body').innerText();
    for (const detail of ['node_modules', '   at', 'webpack', '.tsx']) {
      expect(text).not.toContain(detail);
    }
    expect(text).not.toMatch(/Error:[^\n]*\n\s+at /);
    await expectNoAxeViolations(page);
  });

  test('TC-R1-38-86 (console) has no language switch and nothing in Hindi', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.goto('/sign-in');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('group', { name: 'Language' })).toHaveCount(0);
    await expect(page.locator('[hreflang="hi"], [lang="hi"]')).toHaveCount(0);
    expect(await page.locator('body').innerText()).not.toMatch(/[ऀ-ॿ]/);
    const families = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts).map((face) => face.family);
    });
    expect(families.length).toBeGreaterThan(0);
    expect(families.filter((family) => /Noto Sans Devanagari/i.test(family))).toEqual([]);
    expect(requests.filter((url) => /devanagari/i.test(url))).toEqual([]);
  });

  test('TC-R1-38-83 (console) logs no CSP error and has no inline style, with a strict CSP', async ({
    page,
  }) => {
    const cspMessages = collectCspMessages(page);
    const res = await page.goto('/sign-in');
    await page.waitForLoadState('networkidle');
    // Each display button posts the form; the page loads again after the 303.
    for (const name of ['A+ Larger text', 'High contrast']) {
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.request().resourceType() === 'document' &&
            response.request().method() === 'GET' &&
            new URL(response.url()).pathname === '/sign-in',
        ),
        page.getByRole('button', { name }).click(),
      ]);
      await page.waitForLoadState('networkidle');
    }
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');

    expect(cspMessages).toEqual([]);
    expect(await countStyledElements(page)).toBe(0);
    const csp = res?.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toMatch(/style-src 'self' 'nonce-[^']+'(;|$)/);
    expect(csp).toContain("font-src 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toMatch(/https?:|\*/);
  });

  test('TC-R1-38-88 (console) has the 49 token values of tokens.json in each theme', async ({
    browser,
  }) => {
    for (const theme of THEMES) {
      // A new context for each theme: no font comes from the cache of an earlier page.
      const context = await browser.newContext({ viewport: V1280 });
      await context.addCookies(displayCookies({ theme }));
      const page = await context.newPage();
      const fontResponses: { url: string; status: number }[] = [];
      page.on('response', (response) => {
        if (response.request().resourceType() === 'font') {
          fontResponses.push({ url: response.url(), status: response.status() });
        }
      });
      await page.goto('/sign-in');
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.waitForLoadState('networkidle');

      const expected = expectedTokenValues(theme);
      expect(Object.keys(expected)).toHaveLength(49);
      const actual = await page.evaluate((names) => {
        const style = getComputedStyle(document.documentElement);
        return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]));
      }, Object.keys(expected));
      const normalized = Object.fromEntries(
        Object.entries(actual).map(([name, value]) => [name, canonicalCss(value)]),
      );
      expect(normalized, theme).toEqual(expected);
      expect(normalized['--primary']).toBe(
        canonicalCss({ light: '#3f6c8c', dark: '#8fbcd8', contrast: '#ffd23f' }[theme]),
      );

      const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
      expect(bodyFont.startsWith('"Public Sans"'), bodyFont).toBe(true);
      const origin = new URL(page.url()).origin;
      expect(fontResponses).toContainEqual({
        url: `${origin}/fonts/public-sans-latin-400-normal.woff2`,
        status: 200,
      });
      await context.close();
    }
  });
});

test.describe('console shell at 320 px', () => {
  test.use({ viewport: V320 });

  test('TC-R1-38-76 (console) loses no content at 320 px with 120 % text', async ({
    context,
    page,
  }) => {
    await context.addCookies(displayCookies({ size: '120' }));
    await page.goto('/sign-in');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
    // With the display settings open.
    await page.getByRole('button', { name: 'Text size and contrast' }).click();
    await expect(page.getByRole('group', { name: 'Text size' })).toBeVisible();
    expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
  });
});

test.describe('TC-R1-38-75 (console) axe on the console shell', () => {
  for (const theme of THEMES) {
    test(`TC-R1-38-75 (console) gives 0 axe violations in ${theme} at 1280 px and 320 px`, async ({
      context,
      page,
    }) => {
      await context.addCookies(displayCookies({ theme }));
      await page.setViewportSize(V1280);
      await page.goto('/sign-in');
      if (theme !== 'light')
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoAxeViolations(page);

      await page.setViewportSize(V320);
      await page.goto('/sign-in');
      await expectNoAxeViolations(page);
      // The signed-out console has no Menu button: only the display settings open at 320 px.
      await expect(page.getByRole('button', { name: 'Menu' })).toHaveCount(0);
      const toggle = page.getByRole('button', { name: 'Text size and contrast' });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('group', { name: 'Colour theme' })).toBeVisible();
      await expectNoAxeViolations(page);
    });
  }
});
