// R1-58: the layout-A components in a real Chromium (revamp §6.2): the application strip and the
// horizontal stepper.
import { contrastRatio, findReflowProblems, parseCssColor } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  bgOf,
  focusedOutline,
  open,
  THEMES,
  V1199,
  V1200,
  V1280,
  V1600,
  V320,
  V390,
  V767,
  V768,
} from './helpers.js';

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

/** The compact sizes of the fixture `field-grid` (TC-R1-58-04 to TC-R1-58-06), in px. */
interface Sizes {
  input: number;
  select: number;
  rowGap: number;
  colGap: number;
  pads: number[];
  label: number;
  labelWeight: string;
  body: number;
  help: number;
}

async function sizes(page: Page): Promise<Sizes> {
  return page.evaluate(() => {
    function style(selector: string): CSSStyleDeclaration {
      const element = document.querySelector(selector);
      if (element === null) throw new Error(`no ${selector}`);
      return getComputedStyle(element);
    }
    const grid = style('.rb-fieldgrid');
    const card = style('.rb-la-card');
    const label = style('.rb-fieldgrid .rb-label');
    return {
      input: parseFloat(style('.rb-fieldgrid .rb-input').height),
      select: parseFloat(style('.rb-fieldgrid .rb-select').height),
      rowGap: parseFloat(grid.rowGap),
      colGap: parseFloat(grid.columnGap),
      pads: [card.paddingTop, card.paddingRight, card.paddingBottom, card.paddingLeft].map((v) =>
        parseFloat(v),
      ),
      label: parseFloat(label.fontSize),
      labelWeight: label.fontWeight,
      body: parseFloat(style('[data-testid="body"]').fontSize),
      help: parseFloat(style('.rb-fieldgrid .rb-hint').fontSize),
    };
  });
}

function expectSizes(
  actual: Sizes,
  expected: Omit<Sizes, 'pads' | 'labelWeight'>,
  where: string,
): void {
  for (const key of ['input', 'select', 'rowGap', 'colGap', 'label', 'body', 'help'] as const) {
    expect(actual[key], `${where} ${key}`).toBeCloseTo(expected[key], 1);
  }
}

test('TC-R1-58-04 desktop compact sizes at 1280 px', async ({ page }) => {
  for (const viewport of [V1280, V768]) {
    await page.setViewportSize(viewport);
    await open(page, 'field-grid', { lang: 'en', size: '100' });
    const where = String(viewport.width);
    const actual = await sizes(page);
    expectSizes(
      actual,
      { input: 32, select: 32, rowGap: 10, colGap: 14, label: 12.5, body: 14, help: 11.5 },
      where,
    );
    expect(actual.labelWeight, where).toBe('600');
    for (const pad of actual.pads) {
      expect(pad, where).toBeGreaterThanOrEqual(12);
      expect(pad, where).toBeLessThanOrEqual(16);
    }
  }
});

test('TC-R1-58-05 phone compact sizes at 390 px and at the 767 px boundary', async ({ page }) => {
  for (const viewport of [V390, V767]) {
    await page.setViewportSize(viewport);
    await open(page, 'field-grid', { lang: 'en', size: '100' });
    const where = String(viewport.width);
    const actual = await sizes(page);
    expectSizes(
      actual,
      { input: 44, select: 44, rowGap: 12, colGap: 12, label: 14, body: 16, help: 13 },
      where,
    );
    for (const pad of actual.pads) expect(pad, where).toBeCloseTo(12, 1);
  }
  await page.setViewportSize(V768);
  await open(page, 'field-grid', { lang: 'en', size: '100' });
  expect((await sizes(page)).input).toBeCloseTo(32, 1);
});

test('TC-R1-58-06 text size A- and A+ scale the desktop sizes', async ({ page }) => {
  await page.setViewportSize(V1280);
  await open(page, 'field-grid', { lang: 'en', size: '100' });
  const base = await sizes(page);
  await open(page, 'field-grid', { lang: 'en', size: '90' });
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '90');
  const small = await sizes(page);
  expectSizes(
    small,
    { input: 28.8, select: 28.8, rowGap: 9, colGap: 12.6, label: 11.25, body: 12.6, help: 10.35 },
    '90',
  );
  small.pads.forEach((pad, index) => {
    expect(pad, `90 pad ${String(index)}`).toBeCloseTo((base.pads[index] ?? 0) * 0.9, 1);
  });
  await open(page, 'field-grid', { lang: 'en', size: '120' });
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  const large = await sizes(page);
  expectSizes(
    large,
    { input: 38.4, select: 38.4, rowGap: 12, colGap: 16.8, label: 15, body: 16.8, help: 13.8 },
    '120',
  );
  large.pads.forEach((pad, index) => {
    expect(pad, `120 pad ${String(index)}`).toBeCloseTo((base.pads[index] ?? 0) * 1.2, 1);
  });
});

test('TC-R1-58-32 field grid columns at each breakpoint', async ({ page }) => {
  const cases = [
    { viewport: V1600, columns: 3 },
    { viewport: V1200, columns: 3 },
    { viewport: V1199, columns: 2 },
    { viewport: V768, columns: 2 },
    { viewport: V767, columns: 1 },
    { viewport: V320, columns: 1 },
  ];
  for (const { viewport, columns } of cases) {
    await page.setViewportSize(viewport);
    await open(page, 'field-grid', { lang: 'en', size: '100' });
    const where = String(viewport.width);
    const layout = await page.evaluate(() => {
      const grid = document.querySelector('.rb-fieldgrid');
      if (grid === null) throw new Error('no grid');
      const style = getComputedStyle(grid);
      const box = grid.getBoundingClientRect();
      const content = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const tracks = style.gridTemplateColumns.split(' ').map((v) => parseFloat(v));
      return {
        tracks,
        gap: parseFloat(style.columnGap),
        content,
        items: Array.from(grid.children).map((item) => {
          const r = item.getBoundingClientRect();
          return { span: item.className, top: r.top, left: r.left, width: r.width };
        }),
      };
    });
    expect(layout.tracks, where).toHaveLength(columns);
    const track = layout.tracks[0] ?? 0;
    for (const item of layout.items) {
      const expected =
        columns === 3 && item.span === 'rb-span-1'
          ? track
          : columns === 3 && item.span === 'rb-span-2'
            ? 2 * track + layout.gap
            : columns === 2 && item.span === 'rb-span-1'
              ? track
              : layout.content;
      expect(Math.abs(item.width - expected), `${where} ${item.span}`).toBeLessThanOrEqual(0.5);
    }
    for (let i = 1; i < layout.items.length; i += 1) {
      const a = layout.items[i - 1];
      const b = layout.items[i];
      if (a === undefined || b === undefined) continue;
      const ordered = b.top > a.top + 0.5 || (Math.abs(b.top - a.top) <= 0.5 && b.left > a.left);
      expect(ordered, `${where} item ${String(i)}`).toBe(true);
    }
  }
});

/** The right edge of the content box of an element (its right minus its right padding). */
async function contentRight(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.getBoundingClientRect().right - parseFloat(style.paddingRight);
  });
}

async function rightOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().right);
}

test('TC-R1-58-39 step card layout on a desktop and a phone', async ({ page }) => {
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V1280);
    await open(page, 'step-card', { lang });
    const saved = page.locator('.rb-stepcard-saved');
    await expect(saved).not.toHaveText('');
    const head = page.locator('.rb-stepcard-head');
    expect(
      Math.abs((await rightOf(saved)) - (await contentRight(head))),
      `${lang} saved`,
    ).toBeLessThanOrEqual(1);
    const foot = page.locator('.rb-stepcard-foot');
    expect(
      Math.abs((await rightOf(page.locator('.rb-stepcard-note'))) - (await contentRight(foot))),
      `${lang} note`,
    ).toBeLessThanOrEqual(1);

    await page.setViewportSize(V390);
    await open(page, 'step-card', { lang });
    const width = await foot.evaluate((element) => {
      const style = getComputedStyle(element);
      return (
        element.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        parseFloat(style.borderLeftWidth) -
        parseFloat(style.borderRightWidth)
      );
    });
    const primary = page.locator('.rb-stepcard-foot .rb-btn-primary');
    const box = await primary.boundingBox();
    expect(Math.abs((box?.width ?? 0) - width), `${lang} primary`).toBeLessThanOrEqual(1);

    await page.setViewportSize(V320);
    await open(page, 'step-card', { lang, size: '120' });
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    expect(await page.evaluate(findReflowProblems, 320), lang).toEqual([]);
  }
});

test('TC-R1-58-40 (gallery) the group heading is in small capitals', async ({ page }) => {
  await page.setViewportSize(V1280);
  await open(page, 'group-heading', { lang: 'en' });
  const heading = page.locator('.rb-grouphead h3').first();
  expect(await heading.evaluate((element) => getComputedStyle(element).textTransform)).toBe(
    'uppercase',
  );
  await expect(page.getByRole('link', { name: 'Edit profile' })).toBeVisible();
});

test('TC-R1-58-41 (gallery) the read-only box', async ({ page }) => {
  for (const theme of THEMES) {
    await page.setViewportSize(V1280);
    await open(page, 'read-only-field', { theme });
    const values = await page.locator('.rb-rofield-value').all();
    expect(values.length).toBeGreaterThanOrEqual(4);
    for (const value of values) {
      const style = await value.evaluate((element) => {
        const computed = getComputedStyle(element);
        return {
          style: computed.borderTopStyle,
          width: computed.borderTopWidth,
          color: computed.color,
          text: element.textContent,
        };
      });
      expect(style.style, theme).toBe('dashed');
      expect(style.width, theme).toBe('1px');
      expect(
        contrastRatio(style.color, await bgOf(value)),
        `${theme} ${style.text ?? ''}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    await expect(page.locator('.rb-rofield-value', { hasText: 'Not given' })).toHaveCount(1);
  }
  await page.setViewportSize(V320);
  await open(page, 'read-only-field');
  expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
});
