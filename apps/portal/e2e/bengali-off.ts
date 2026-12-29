// The checks of a page of the portal with the setting PORTAL_BENGALI off (R1-151).
import { expect, type Page } from '@playwright/test';

/** The page is English and has no way to a Bengali page: no language link and no address of /bn. */
export async function expectNoBengaliOption(page: Page, label: string): Promise<void> {
  await expect(page.locator('html'), label).toHaveAttribute('lang', 'en');
  await expect(page.locator('main h1').first(), label).toBeVisible();
  const found = await page.evaluate(() => ({
    hreflang: document.querySelectorAll('[hreflang]').length,
    paths: [...document.querySelectorAll('a[href], link[href], form[action]')]
      .map(
        (element) =>
          new URL(
            element.getAttribute('href') ?? element.getAttribute('action') ?? '',
            location.href,
          ).pathname,
      )
      .filter((path) => /^\/bn(?:\/|$)/.test(path)),
    links: [...document.querySelectorAll('a')]
      .map((link) => link.textContent.trim())
      .filter((text) => text === 'বাংলা' || text === 'বাং' || text === 'English'),
    groups: [...document.querySelectorAll('header [role="group"]')]
      .map((group) => group.getAttribute('aria-label') ?? '')
      .filter((name) => /language|ভাষা/i.test(name)),
  }));
  expect(found, label).toEqual({ hreflang: 0, paths: [], links: [], groups: [] });
}
