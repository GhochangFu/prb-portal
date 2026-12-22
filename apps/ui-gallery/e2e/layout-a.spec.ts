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
  // On a phone the pairs wrap one per line: no separator shows, and the pairs keep a gap.
  await page.setViewportSize(V390);
  await open(page, 'application-strip');
  const separators = page.locator('.rb-strip-sep');
  expect(await separators.count()).toBe(3);
  for (const separator of await separators.all()) {
    await expect(separator).toHaveAttribute('aria-hidden', 'true');
    await expect(separator).toBeHidden();
  }
  const boxes = await page.locator('.rb-strip-item').evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    }),
  );
  for (let i = 1; i < boxes.length; i += 1) {
    const before = boxes[i - 1];
    const after = boxes[i];
    if (before === undefined || after === undefined) continue;
    // On the same line: a gap of at least 8 px; on a new line: a gap of at least 2 px.
    if (Math.abs(after.top - before.top) <= 1) {
      expect(after.left - before.right, `gap ${String(i)}`).toBeGreaterThanOrEqual(8);
    } else {
      expect(after.top - before.bottom, `gap ${String(i)}`).toBeGreaterThanOrEqual(2);
    }
  }
  await page.setViewportSize(V320);
  await open(page, 'application-strip', { size: '120' });
  await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
  expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
});

/** The ring colours of TC-R1-38-78 in the page. */
const RING = {
  light: 'rgb(29, 79, 215)',
  dark: 'rgb(157, 188, 255)',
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
    // R1-96: the current step is an orange box. High contrast keeps the soft ground and the line.
    const box = theme !== 'contrast';
    expect(rgb(style.background), theme).toBe(
      await tokenRgb(page, box ? '--primary' : '--primary-soft'),
    );
    expect(style.width, theme).toBe(box ? '1px' : '3px');
    expect(style.style, theme).toBe('solid');
    expect(rgb(style.color), theme).toBe(
      await tokenRgb(page, box ? '--primary-edge' : '--primary'),
    );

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
    expect(name, name.text).toMatchObject({ cut: false, inside: true, visible: true });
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
      { input: 38, select: 38, rowGap: 10, colGap: 14, label: 12.5, body: 14, help: 11.5 },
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
  expect((await sizes(page)).input).toBeCloseTo(38, 1);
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
    { input: 34.2, select: 34.2, rowGap: 9, colGap: 12.6, label: 11.25, body: 12.6, help: 10.35 },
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
    { input: 45.6, select: 45.6, rowGap: 12, colGap: 16.8, label: 15, body: 16.8, help: 13.8 },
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
        `${theme} ${style.text}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    await expect(page.locator('.rb-rofield-value', { hasText: 'Not given' })).toHaveCount(1);
  }
  await page.setViewportSize(V320);
  await open(page, 'read-only-field');
  expect(await page.evaluate(findReflowProblems, 320)).toEqual([]);
});

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
  });
}

test('TC-R1-58-37 side column beside the card at 1200 px or more, under it below', async ({
  page,
}) => {
  for (const viewport of [V1280, V1200, V1199, V390]) {
    await page.setViewportSize(viewport);
    await open(page, 'layout-a', { lang: 'en' });
    const where = String(viewport.width);
    const card = await boxOf(page.locator('.rb-stepcard'));
    const side = await boxOf(page.locator('.rb-workspace-side'));
    if (viewport.width >= 1200) {
      expect(Math.abs(side.width - 300), where).toBeLessThanOrEqual(0.5);
      expect(side.left, where).toBeGreaterThan(card.right);
      expect(Math.abs(side.top - card.top), where).toBeLessThanOrEqual(1);
    } else {
      expect(side.top, where).toBeGreaterThanOrEqual(card.bottom);
      expect(Math.abs(side.width - card.width), where).toBeLessThanOrEqual(1);
    }
    const scroll = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scroll.scrollWidth, where).toBe(scroll.clientWidth);
  }
  const table = page.getByRole('table');
  await expect(table).toHaveCount(1);
  await expect(table.getByRole('columnheader')).toHaveCount(2);
  const rows = table.locator('tbody').getByRole('row');
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    await expect(row.getByRole('rowheader')).toHaveCount(1);
    await expect(row.getByRole('cell')).toHaveCount(1);
  }

  // Each result badge is 1 line, and the rule text gets the room. In Bengali the rule text can
  // wrap, but no badge is cut and no badge goes out of the side card.
  for (const lang of ['en', 'bn'] as const) {
    await page.setViewportSize(V1280);
    await open(page, 'layout-a', { lang });
    const badges = await page.locator('.rb-sidetable tbody tr').evaluateAll((rows) =>
      rows.map((row) => {
        const badge = row.querySelector('.rb-badge');
        const rule = row.querySelector('th');
        const card = row.closest('.rb-sidecard');
        if (badge === null || rule === null || card === null) return null;
        const style = getComputedStyle(badge);
        const box = badge.getBoundingClientRect();
        const inner = card.getBoundingClientRect();
        return {
          height: box.height,
          oneLine:
            parseFloat(style.lineHeight) +
            parseFloat(style.paddingTop) +
            parseFloat(style.paddingBottom) +
            parseFloat(style.borderTopWidth) +
            parseFloat(style.borderBottomWidth),
          cut: badge.scrollWidth > badge.clientWidth,
          inside: box.left >= inner.left && box.right <= inner.right,
          ruleWidth: rule.getBoundingClientRect().width,
          badgeWidth: box.width,
        };
      }),
    );
    expect(badges, lang).toHaveLength(2);
    // The badge under the rule text: Chromium still gives the table roles.
    const cdp = await page.context().newCDPSession(page);
    const tree = await cdp.send('Accessibility.getFullAXTree');
    const roles = tree.nodes.map((node) => String(node.role?.value ?? ''));
    await cdp.detach();
    for (const [role, count] of [
      ['table', 1],
      ['columnheader', 2],
      ['rowheader', 2],
      ['cell', 2],
    ] as const) {
      expect(
        roles.filter((name) => name === role),
        `${lang} ${role}`,
      ).toHaveLength(count);
    }
    for (const badge of badges) {
      expect(badge, lang).not.toBeNull();
      if (badge === null) continue;
      expect(badge.cut, lang).toBe(false);
      expect(badge.inside, lang).toBe(true);
      if (lang === 'en') {
        expect(badge.height, `${lang} badge height`).toBeLessThanOrEqual(badge.oneLine + 0.5);
        expect(badge.ruleWidth, `${lang} rule width`).toBeGreaterThan(badge.badgeWidth);
      }
    }
  }
});

test('TC-R1-58-34 with A+ the grid goes to fewer columns before a label is cut', async ({
  page,
}) => {
  const cases = [
    { viewport: V1280, size: '100', columns: 3 },
    { viewport: V1280, size: '120', columns: 2 },
    { viewport: V1200, size: '120', columns: 2 },
  ] as const;
  for (const lang of ['bn', 'en'] as const) {
    for (const { viewport, size, columns } of cases) {
      await page.setViewportSize(viewport);
      await open(page, 'layout-a', { lang, size });
      if (size !== '100') {
        await expect(page.locator('html')).toHaveAttribute('data-text-size', size);
      }
      const where = `${lang} ${String(viewport.width)} ${size}`;
      const grids = await page.locator('.rb-stepcard .rb-fieldgrid').evaluateAll((elements) =>
        elements.map((grid) => {
          const items = Array.from(grid.children);
          const labels = Array.from(grid.querySelectorAll('.rb-label, .rb-legend')).map((label) => {
            const box = label.getBoundingClientRect();
            const own = items.find((item) => item.contains(label));
            const overlaps = items
              .filter((item) => item !== own)
              .filter((item) => {
                const other = item.getBoundingClientRect();
                return (
                  box.left < other.right - 0.5 &&
                  other.left < box.right - 0.5 &&
                  box.top < other.bottom - 0.5 &&
                  other.top < box.bottom - 0.5
                );
              })
              .map((item) => item.textContent);
            return {
              text: label.textContent,
              cut: label.scrollWidth > label.clientWidth,
              overlaps,
            };
          });
          return {
            columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
            labels,
          };
        }),
      );
      expect(grids.length, where).toBe(2);
      const advertisement = grids[1];
      expect(advertisement?.labels.length ?? 0, where).toBeGreaterThanOrEqual(9);
      for (const grid of grids) {
        expect(grid.columns, where).toBe(columns);
        for (const label of grid.labels) {
          expect(label, `${where} ${label.text}`).toMatchObject({ cut: false, overlaps: [] });
        }
      }
      expect(await page.evaluate(findReflowProblems, viewport.width), where).toEqual([]);
    }
  }
});

test('TC-R1-58-35 a step of 9 fields fits on 1 screen at 1280 px', async ({ page }) => {
  await page.setViewportSize(V1280);
  await open(page, 'layout-a', { lang: 'en', size: '100' });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const parts: [string, Locator][] = [
    ['foot', page.locator('.rb-stepcard-foot')],
    ['Save and continue', page.getByRole('button', { name: 'Save and continue' })],
    ['banner', page.getByRole('banner')],
    ['strip', page.locator('.rb-strip')],
    ['stepper', page.locator('.rb-hstepper')],
  ];
  const fields = page.locator('.rb-stepcard .rb-fieldgrid').nth(1).locator('> *');
  await expect(fields).toHaveCount(9);
  for (const [index, field] of (await fields.all()).entries()) {
    parts.push([`field ${String(index + 1)}`, field]);
  }
  for (const [name, locator] of parts) {
    const box = await boxOf(locator);
    expect(box.top, name).toBeGreaterThanOrEqual(0);
    expect(box.bottom, name).toBeLessThanOrEqual(800);
  }
});

/** The visible click targets: links, buttons, fields, and the label of each radio or checkbox. */
async function targets(page: Page) {
  return page.evaluate(() => {
    const found: { name: string; width: number; height: number; input: boolean }[] = [];
    for (const element of document.querySelectorAll(
      'a, button, input:not([type="hidden"]), select',
    )) {
      const choice =
        element instanceof HTMLInputElement &&
        (element.type === 'radio' || element.type === 'checkbox');
      const target = choice ? (element.closest('label') ?? element) : element;
      if (!target.checkVisibility({ visibilityProperty: true })) continue;
      const box = target.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      found.push({
        name: `${element.tagName.toLowerCase()} ${element.id} ${(
          element.getAttribute('aria-label') ?? target.textContent
        )
          .trim()
          .slice(0, 30)}`,
        width: box.width,
        height: box.height,
        input: element.classList.contains('rb-input'),
      });
    }
    return found;
  });
}

test('TC-R1-58-07 target sizes stay at the minimum at every text size', async ({ page }) => {
  // (a) Desktop, A-: 24 x 24 px or more.
  await page.setViewportSize(V1280);
  await open(page, 'layout-a', { lang: 'en', size: '90' });
  const desktop = await targets(page);
  expect(desktop.length).toBeGreaterThan(20);
  for (const target of desktop) {
    expect(target.width, target.name).toBeGreaterThanOrEqual(23.5);
    expect(target.height, target.name).toBeGreaterThanOrEqual(23.5);
  }

  // (b) Phone, A-, the menu and the list of steps open: 44 x 44 px or more.
  await page.setViewportSize(V390);
  await open(page, 'layout-a', { lang: 'en', size: '90' });
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  const steps = page.getByRole('button', { name: 'All steps' });
  await steps.click();
  await expect(steps).toHaveAttribute('aria-expanded', 'true');
  const phone = await targets(page);
  expect(phone.length).toBeGreaterThan(20);
  for (const target of phone) {
    expect(target.width, target.name).toBeGreaterThanOrEqual(43.5);
    expect(target.height, target.name).toBeGreaterThanOrEqual(43.5);
    if (target.input) expect(target.height, target.name).toBeCloseTo(44, 1);
  }

  // (c) Phone, A+: the input is 2.75rem = 52.8 px.
  await open(page, 'layout-a', { lang: 'en', size: '120' });
  const large = (await targets(page)).filter((target) => target.input);
  expect(large.length).toBeGreaterThan(5);
  for (const target of large) expect(target.height, target.name).toBeCloseTo(52.8, 1);
});
