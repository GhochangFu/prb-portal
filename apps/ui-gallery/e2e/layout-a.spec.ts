// R1-58: the layout-A components in a real Chromium (revamp §6.2): the application strip and the
// horizontal stepper.
import { contrastRatio, findReflowProblems, parseCssColor } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { open, THEMES, V1280, V320 } from './helpers.js';

test.describe.configure({ mode: 'parallel' });

/** The computed value of a custom property of `html`, as `rgb(r, g, b)`. */
async function tokenRgb(page: Page, name: string): Promise<string> {
  const value = await page.evaluate(
    (property) => getComputedStyle(document.documentElement).getPropertyValue(property),
    name,
  );
  const [r, g, b] = parseCssColor(value);
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

/** A computed colour as `rgb(r, g, b)`. */
function rgb(value: string): string {
  const [r, g, b] = parseCssColor(value);
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

async function topOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().top);
}

test('TC-R1-58-26 strip warning colours and layout', async ({ page }) => {
  for (const theme of THEMES) {
    await page.setViewportSize(V1280);
    await open(page, 'application-strip', { theme });
    const warning = page.locator('.rb-strip-warning');
    await expect(warning).toHaveCount(1);
    const style = await warning.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { color: computed.color, background: computed.backgroundColor };
    });
    expect(rgb(style.color), theme).toBe(await tokenRgb(page, '--warning-text'));
    expect(rgb(style.background), theme).toBe(await tokenRgb(page, '--warning-soft'));
    expect(contrastRatio(style.color, style.background), theme).toBeGreaterThanOrEqual(4.5);
    await expect(warning.locator('dt')).toHaveText('Last date');
    await expect(warning.locator('dt')).toBeVisible();
    const items = await page.locator('.rb-strip-item').all();
    expect(items).toHaveLength(4);
    const tops = await Promise.all(items.map((item) => topOf(item)));
    for (const top of tops) {
      expect(
        Math.abs(top - (tops[0] ?? 0)),
        `${theme} tops ${tops.join(', ')}`,
      ).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize(V320);
  await open(page, 'application-strip', { size: '120' });
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
});
