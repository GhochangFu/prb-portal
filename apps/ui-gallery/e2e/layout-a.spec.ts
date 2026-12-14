// R1-58: the layout-A components in a real Chromium (revamp §6.2): the application strip and the
// horizontal stepper.
import { contrastRatio, findReflowProblems, parseCssColor } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { focusedOutline, open, THEMES, V1200, V1280, V320, V390 } from './helpers.js';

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

/** The ring colours of TC-R1-38-78 in the page. */
const RING = {
  light: 'rgb(179, 92, 0)',
  dark: 'rgb(255, 181, 71)',
  contrast: 'rgb(0, 229, 255)',
} as const;

test('TC-R1-58-29 stepper on a desktop', async ({ page }) => {
  for (const theme of THEMES) {
    await page.setViewportSize(V1280);
    await open(page, 'horizontal-stepper', { theme });
    const items = await page.locator('.rb-hstepper li').all();
    expect(items).toHaveLength(5);
    const tops = await Promise.all(items.map((item) => topOf(item)));
    for (const top of tops) {
      expect(
        Math.abs(top - (tops[0] ?? 0)),
        `${theme} tops ${tops.join(', ')}`,
      ).toBeLessThanOrEqual(0.5);
    }
    const current = page.locator('.rb-hstepper li[aria-current="step"]');
    const style = await current.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        background: computed.backgroundColor,
        width: computed.borderBottomWidth,
        style: computed.borderBottomStyle,
        color: computed.borderBottomColor,
      };
    });
    expect(rgb(style.background), theme).toBe(await tokenRgb(page, '--primary-soft'));
    expect(style.width, theme).toBe('3px');
    expect(style.style, theme).toBe('solid');
    expect(rgb(style.color), theme).toBe(await tokenRgb(page, '--primary'));

    // Tab from the top of the page: the only stop in the stepper is the link of step 1.
    let inside = false;
    for (let i = 0; i < 20 && !inside; i += 1) {
      await page.keyboard.press('Tab');
      inside = await page.evaluate(
        () =>
          document.activeElement?.closest('.rb-hstepper') !== null &&
          document.activeElement !== null,
      );
    }
    expect(inside, theme).toBe(true);
    const focused = page.locator(':focus');
    await expect(focused).toHaveAttribute('href', '/applications/A1/steps/1');
    const ring = await focusedOutline(page);
    expect(ring?.outlineStyle, theme).toBe('solid');
    expect(ring?.outlineWidth, theme).toBe('3px');
    expect(ring?.outlineColor, theme).toBe(RING[theme]);
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement?.closest('.rb-hstepper') ?? null),
      theme,
    ).toBeNull();
    await page.keyboard.press('Shift+Tab');
    await expect(focused).toHaveAttribute('href', '/applications/A1/steps/1');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/applications/A1/steps/1');
  }

  await page.setViewportSize(V1200);
  await open(page, 'horizontal-stepper', { lang: 'bn', size: '120' });
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  expect(await page.evaluate(findReflowProblems, 1200)).toEqual([]);
  const names = await page.locator('.rb-hstep-name').evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      const li = element.closest('li')?.getBoundingClientRect();
      return {
        text: element.textContent,
        cut: element.scrollWidth > element.clientWidth,
        inside:
          li !== undefined &&
          box.left >= li.left - 0.5 &&
          box.right <= li.right + 0.5 &&
          box.top >= li.top - 0.5 &&
          box.bottom <= li.bottom + 0.5,
        visible: box.width > 0 && box.height > 0,
      };
    }),
  );
  expect(names).toHaveLength(5);
  for (const name of names) {
    expect(name, name.text ?? '').toMatchObject({ cut: false, inside: true, visible: true });
  }
});

test('TC-R1-58-30 stepper on a phone', async ({ page }) => {
  await page.setViewportSize(V390);
  await open(page, 'horizontal-stepper', { lang: 'en' });
  const line = page.locator('.rb-hstepper-line');
  await expect(line.getByText('Step 2 of 5: Service', { exact: true })).toBeVisible();
  const items = page.locator('.rb-hstepper li');
  await expect(items).toHaveCount(5);
  for (const item of await items.all()) await expect(item).toBeHidden();
  const button = page.getByRole('button', { name: 'All steps' });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  const listId = await page.locator('.rb-hstepper ol').getAttribute('id');
  expect(listId).not.toBeNull();
  await expect(button).toHaveAttribute('aria-controls', listId ?? '');
  const box = await button.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const states = ['Completed', 'In progress', 'Not started', 'Not started', 'Locked'];
  for (const [index, item] of (await items.all()).entries()) {
    await expect(item).toBeVisible();
    await expect(item.locator('.rb-hstep-state')).toHaveText(states[index] ?? '');
  }
  await expect(items.first().locator('a')).toHaveAttribute('href', '/applications/A1/steps/1');

  await page.keyboard.press('Escape');
  for (const item of await items.all()) await expect(item).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');

  await open(page, 'horizontal-stepper', { lang: 'bn' });
  const text = (await page.locator('.rb-hstepper-line > span').textContent()) ?? '';
  // Plan: /২.*৫/. The existing Bengali text of `frame.progress` names the total first
  // ("{total}টি ধাপের মধ্যে ধাপ {n}"), so the test checks the 2 digits and the whole line.
  expect(text).toContain('২');
  expect(text).toContain('৫');
  expect(text).toBe('৫টি ধাপের মধ্যে ধাপ ২: চাকরি');
  expect(text).toContain('চাকরি');
  expect(text).not.toMatch(/[0-9]/);
  await expect(page.locator('.rb-hstepper-line > span')).toBeVisible();
});
