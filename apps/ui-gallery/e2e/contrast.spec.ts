// The hover contrast of the links in a real Chromium (TC-R1-38-77 (gallery), PR #25): a link
// styled as a button, a plain link, the footer link, the skip link, the language links and the
// A+ button of the header bar (R1-58).
import { contrastRatio } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { bgOf, open, THEMES, V1280 } from './helpers.js';

/** The primary link on hover: on-primary on primary-hover (tokens.json). */
const PRIMARY_HOVER = {
  light: { color: 'rgb(255, 255, 255)', bg: 'rgb(47, 85, 112)' },
  dark: { color: 'rgb(20, 33, 44)', bg: 'rgb(169, 204, 226)' },
  contrast: { color: 'rgb(0, 0, 0)', bg: 'rgb(255, 226, 122)' },
} as const;

/** The footer link and the skip link in light: on-brand-deep on brand-deep. */
const BRAND_DEEP_LIGHT = { color: 'rgb(255, 255, 255)', bg: 'rgb(31, 45, 58)' };

function targets(page: Page): { name: string; locator: Locator; brandDeep: boolean }[] {
  const main = page.getByRole('main');
  const banner = page.getByRole('banner');
  return [
    { name: 'Apply now', locator: main.locator('a.rb-btn.rb-btn-primary'), brandDeep: false },
    {
      name: 'View application',
      locator: main.locator('a.rb-btn.rb-btn-secondary'),
      brandDeep: false,
    },
    {
      name: 'Read advertisement',
      locator: main.locator('a.rb-btn.rb-btn-tertiary'),
      brandDeep: false,
    },
    {
      name: 'plain link',
      locator: main.getByRole('link', { name: 'How to apply' }),
      brandDeep: false,
    },
    {
      name: 'Raise a query',
      locator: page.locator('.rb-footer').getByRole('link', { name: 'Raise a query' }),
      brandDeep: true,
    },
    {
      name: 'Skip to main content',
      locator: banner.getByRole('link', { name: 'Skip to main content' }),
      brandDeep: true,
    },
    { name: 'English', locator: banner.getByRole('link', { name: 'English' }), brandDeep: false },
    { name: 'বাংলা', locator: banner.getByRole('link', { name: 'বাংলা' }), brandDeep: false },
    { name: 'A+', locator: banner.getByRole('button', { name: 'Larger text' }), brandDeep: false },
  ];
}

for (const theme of THEMES) {
  test(`TC-R1-38-77 (gallery) each hovered link keeps its contrast in ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize(V1280);
    // No transition: the colours of the hover state are read at once.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'links', { theme });
    const minimum = theme === 'contrast' ? 7 : 4.5;

    for (const { name, locator, brandDeep } of targets(page)) {
      await expect(locator, name).toHaveCount(1);
      if (name === 'Skip to main content') {
        // The skip link shows when it has the focus.
        await locator.focus();
      }
      if (name === 'A+' && !(await locator.isVisible())) {
        await page.getByRole('button', { name: 'Text size and contrast' }).click();
      }
      await locator.hover();
      const color = await locator.evaluate((element) => getComputedStyle(element).color);
      const bg = await bgOf(locator);
      expect(contrastRatio(color, bg), `${name}: ${color} on ${bg}`).toBeGreaterThanOrEqual(
        minimum,
      );
      if (name === 'Apply now') {
        expect({ color, bg }, name).toEqual(PRIMARY_HOVER[theme]);
      }
      if (brandDeep && theme === 'light') {
        expect({ color, bg }, name).toEqual(BRAND_DEEP_LIGHT);
      }
    }
  });
}
