import { expect, test } from '@playwright/test';
import { axeViolations, V1280, V390 } from './helpers';

test.describe('the portal shell at 1280 px', () => {
  test.use({ viewport: V1280 });

  test('TC-R1-38-25 has the landmarks, and the skip link is the first focusable element', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.locator('main#main')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);

    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    const inMain = await page.evaluate(() => document.activeElement?.closest('main#main') !== null);
    expect(inMain).toBe(true);
  });

  test('TC-R1-38-26 shows the Bengali page at /bn with the Bengali type, and Latin text only where it is marked', async ({
    page,
  }) => {
    await page.goto('/bn');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.locator('a[href="#main"]')).toHaveText('মূল বিষয়বস্তুতে যান');

    const root = page.locator('.rb-root');
    await expect(root).toHaveCSS('font-size', '17px');
    await expect(root).toHaveCSS('line-height', '28px');

    const footerText = page.locator('.rb-footer p').first();
    await expect(footerText).toHaveCSS('font-size', '15px');
    await expect(footerText).toHaveCSS('line-height', '24px');

    const weights = await page
      .locator('.rb-btn, label')
      .evaluateAll((elements) => elements.map((e) => getComputedStyle(e).fontWeight));
    expect(weights.length).toBeGreaterThan(0);
    for (const weight of weights) expect(weight).toBe('700');

    // Review Focus line 4: the Bengali page has Latin text only where the page marks it.
    const latin = await page.evaluate(() => {
      const found: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = (node.textContent ?? '').trim();
        if (!/[A-Za-z]/.test(text)) continue;
        const parent = node.parentElement;
        if (parent === null) continue;
        if (parent.closest('script, style, noscript, template') !== null) continue;
        if (parent.closest('[lang="en"]') !== null || parent.closest('.rb-id') !== null) continue;
        if (['A-', 'A', 'A+'].includes(text)) continue;
        found.push(text);
      }
      return found;
    });
    expect(latin).toEqual([]);

    const sub = page.locator('.rb-brand-sub');
    await expect(sub).toHaveText('West Bengal Police Recruitment Board');
    await expect(sub).toHaveAttribute('lang', 'en');
  });

  test('TC-R1-38-32 (portal) answers a path with no page with 404 in the shell, with no technical detail', async ({
    page,
  }) => {
    const res = await page.goto('/no-such-page');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute(
      'href',
      '/',
    );

    const text = await page.evaluate(() => document.body.innerText);
    for (const bad of ['node_modules', '   at', 'webpack', '.tsx']) {
      expect(text).not.toContain(bad);
    }
    expect(text).not.toMatch(/Error:[^\n]*\n\s+at /);
    expect(await axeViolations(page)).toEqual([]);

    const bn = await page.goto('/bn/no-such-page');
    expect(bn?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.getByRole('heading', { level: 1, name: 'পাতাটি পাওয়া যায়নি' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'হোম পাতায় যান' })).toHaveAttribute('href', '/bn');
  });

  test('TC-R1-38-86 (portal) has English and Bengali only, with no Hindi and no Devanagari', async ({
    page,
    request,
  }) => {
    const devanagariRequests: string[] = [];
    page.on('request', (req) => {
      if (/devanagari/i.test(req.url())) devanagariRequests.push(req.url());
    });

    for (const [path, groupName] of [
      ['/', 'Language'],
      ['/bn', 'ভাষা'],
    ] as const) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const links = page.getByRole('group', { name: groupName, exact: true }).getByRole('link');
      await expect(links).toHaveCount(2);
      await expect(links).toHaveText(['English', 'বাংলা']);
      await expect(page.locator('[hreflang="hi"], [lang="hi"]')).toHaveCount(0);

      // U+0964 and U+0965 (danda, double danda) are the full stops of Bengali text too (Unicode
      // script "Common"); every other character of U+0900 to U+097F is Devanagari only.
      const text = await page.evaluate(() => document.body.innerText);
      expect(text).not.toMatch(/[\u0900-\u0963\u0966-\u097F]/);
      const families = await page.evaluate(() =>
        Array.from(document.fonts).map((font) => font.family.replace(/["']/g, '')),
      );
      expect(families).not.toContain('Noto Sans Devanagari');
    }
    expect(devanagariRequests).toEqual([]);

    for (const path of ['/hi', '/hi/']) {
      const res = await request.get(path);
      expect(res.status()).toBe(404);
    }
  });
});

test.describe('the portal shell at 390 px', () => {
  test.use({ viewport: V390 });

  test('TC-R1-38-31 (a) has the phone menu and the display settings behind one button', async ({
    page,
  }) => {
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    const nav = page.getByRole('navigation', { name: 'Main', exact: true });
    const names = ['Home', 'Advertisements', 'How to apply', 'FAQs'];
    for (const name of names) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeHidden();
    }

    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    let previousBottom = 0;
    for (const name of names) {
      const link = nav.getByRole('link', { name, exact: true });
      await expect(link).toBeVisible();
      const box = await link.boundingBox();
      expect(box).not.toBeNull();
      if (box === null) continue;
      expect(box.height).toBeGreaterThanOrEqual(48);
      // One under the other.
      expect(box.y).toBeGreaterThanOrEqual(previousBottom - 0.5);
      previousBottom = box.y + box.height;
    }

    await page.keyboard.press('Escape');
    for (const name of names) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeHidden();
    }
    await expect(menu).toBeFocused();

    // R1-58: the display settings are in the menu panel.
    const sizes = ['A- Smaller text', 'A Normal text size', 'A+ Larger text'];
    for (const name of sizes) {
      await expect(page.getByRole('button', { name, exact: true })).toBeHidden();
    }
    await menu.click();
    for (const name of sizes) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
  });
});
