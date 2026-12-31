// R1-96: the orange and navy look in a real Chromium (OWNER-DECISIONS.md, decisions of
// 2026-12-22): raised buttons and lists, inset text boxes, choices as buttons, dashed edges for a
// locked or missing part, the page frame, and the display modes.
import { fixtures } from '@prb/ui/fixtures';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { bgOf, focusedOutline, open, runAxe, V1024, V1280, V320, V768 } from './helpers.js';

test.describe.configure({ mode: 'parallel' });

const V1366 = { width: 1366, height: 768 } as const;
const V375 = { width: 375, height: 667 } as const;
const LOOKS = ['light', 'dark'] as const;
const ORANGE = 'rgb(181, 68, 12)';
const DEEP = 'rgb(127, 45, 5)';
/** The 2 ends of the orange gradient. */
const ORANGE_ENDS = ['rgb(192, 77, 18)', 'rgb(154, 56, 8)'];
const WHITE = 'rgb(255, 255, 255)';
const NAVY = { light: 'rgb(19, 32, 59)', dark: 'rgb(11, 20, 38)' } as const;
const RING = { light: 'rgb(29, 79, 215)', dark: 'rgb(157, 188, 255)' } as const;
/** R1-161: the header, the coloured bar and the focus ring of the admin console. */
const GRAPHITE = { light: 'rgb(29, 36, 48)', dark: 'rgb(15, 22, 32)' } as const;
const GREEN = 'rgb(0, 124, 60)';
const CONSOLE_RING = { light: 'rgb(0, 124, 60)', dark: 'rgb(61, 205, 88)' } as const;
const LONG = 'W'.repeat(50) + ' ' + 'M'.repeat(49);
const LONG_BN = 'ক্ষ'.repeat(33) + 'ক';

/** Computed values of an element, or of a pseudo-element. */
async function css<K extends string>(
  locator: Locator,
  names: readonly K[],
  pseudo?: string,
): Promise<Record<K, string>> {
  return locator.evaluate(
    (element, [keys, part]) => {
      const style = getComputedStyle(element, part);
      return Object.fromEntries(keys.map((key) => [key, style.getPropertyValue(key)]));
    },
    [names, pseudo] as [readonly K[], string | undefined],
  ) as Promise<Record<K, string>>;
}

async function one(locator: Locator, name: string, pseudo?: string): Promise<string> {
  return (await css(locator, [name], pseudo))[name] as string;
}

/** The value of a colour token as `rgb(...)`. */
async function token(page: Page, name: string): Promise<string> {
  return page.evaluate((property) => {
    const probe = document.createElement('span');
    probe.className = 'rb-probe';
    // The console has its own values of the tokens (R1-161).
    (document.querySelector('.rb-console') ?? document.body).append(probe);
    probe.style.color = `var(${property})`;
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, name);
}

/** The colours of a gradient, in order. */
function stops(image: string): string[] {
  return image.match(/rgba?\([^)]*\)/g) ?? [];
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no box');
  return box;
}

/** No transition: the colours of a state are read at once. */
async function still(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

const EDGE = ['border-top-style', 'border-top-width', 'border-top-color'] as const;

test('TC-R1-96-06 white text on orange has 4.5:1 on each end of the gradient, also on hover', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    await open(page, 'links', { theme });
    const button = page.getByRole('main').locator('a.rb-btn-primary');
    const rest = await css(button, ['color', 'background-image', 'filter']);
    await button.hover();
    const hover = await css(button, ['color', 'background-image', 'filter']);
    expect(hover['background-image'], theme).not.toBe(rest['background-image']);
    expect(stops(rest['background-image']), theme).toEqual(ORANGE_ENDS);
    for (const state of [rest, hover]) {
      expect(state.filter, theme).toBe('none');
      expect(stops(state['background-image']), theme).toHaveLength(2);
      for (const colour of stops(state['background-image'])) {
        expect(contrastRatio(state.color, colour), `${theme} ${colour}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  }
});

for (const [fixture, params] of [
  ['links', {}],
  ['buttons', {}],
  ['portal-shell', { signedIn: '1' }],
  ['horizontal-stepper', {}],
  ['form-fields', {}],
] as const) {
  test(`TC-R1-96-06 each text on a gradient has 4.5:1, also on hover: ${fixture}`, async ({
    page,
  }) => {
    await page.setViewportSize(V1366);
    await still(page);
    for (const theme of LOOKS) {
      await open(page, fixture, { theme, params });
      // Each visible part with a gradient and a text on it. A list and a mark are not here: the
      // text of a list is not on its arrow (TC-R1-96-12), and a mark has no text (TC-R1-96-13).
      const count = await page.evaluate(() => {
        let n = 0;
        for (const element of document.querySelectorAll<HTMLElement>('body *')) {
          const { backgroundImage } = getComputedStyle(element);
          const text = element.textContent.trim();
          if (!backgroundImage.includes('gradient') || text === '') continue;
          if (element.matches('select') || element.getClientRects().length === 0) continue;
          element.dataset['gradient'] = String((n += 1));
        }
        return n;
      });
      expect(count, `${theme} ${fixture}`).toBeGreaterThan(0);
      for (let index = 1; index <= count; index += 1) {
        const part = page.locator(`[data-gradient="${String(index)}"]`);
        // The colours of the texts on it: the colour of the element that holds each text. A text
        // with its own ground is not on the gradient, and the header paints only its lower bar.
        const inks = async () =>
          part.evaluate((element) => {
            const colours = new Set<string>();
            const [, high = ''] = getComputedStyle(element).backgroundSize.split(/,? /);
            const { top, bottom } = element.getBoundingClientRect();
            const painted = high.endsWith('px') ? bottom - parseFloat(high) : top;
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
              const holder = node.parentElement;
              if (holder === null || (node.textContent ?? '').trim() === '') continue;
              if (holder.getBoundingClientRect().bottom <= painted) continue;
              let own = false;
              for (let up: Element = holder; up !== element; up = up.parentElement ?? element) {
                own ||= getComputedStyle(up).backgroundColor !== 'rgba(0, 0, 0, 0)';
              }
              if (!own) colours.add(getComputedStyle(holder).color);
            }
            return [...colours];
          });
        const read = async () => ({
          ...(await css(part, ['background-image', 'background-color', 'filter'])),
          inks: await inks(),
        });
        await page.mouse.move(0, 0);
        const rest = await read();
        const states = [rest];
        if (await part.evaluate((element) => element.matches('a, button:enabled'))) {
          await part.hover();
          const hover = await read();
          states.push(hover);
          if (await part.evaluate((element) => element.matches('.rb-btn'))) {
            expect(hover, `${theme} ${fixture} ${String(index)} hover`).not.toEqual(rest);
          }
        }
        for (const state of states) {
          expect(state.filter, theme).toBe('none');
          const image = stops(state['background-image']);
          for (const colour of image.length > 0 ? image : [state['background-color']]) {
            for (const ink of state.inks) {
              const label = `${theme} ${fixture} ${String(index)} ${ink} on ${colour}`;
              expect(contrastRatio(ink, colour), label).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      }
    }
  });
}

test('TC-R1-96-07 the primary button is raised, and a link button is the same', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  const names = [
    'background-color',
    'background-image',
    'box-shadow',
    'border-top-color',
    'border-top-width',
    'border-top-left-radius',
    'color',
    'font-weight',
  ] as const;
  for (const theme of LOOKS) {
    await open(page, 'buttons', { theme });
    const button = await css(page.locator('button.rb-btn-primary').first(), names);
    expect(Number(button['font-weight']), theme).toBeGreaterThanOrEqual(600);
    expect(button['background-color'], theme).toBe(ORANGE);
    expect(button['background-image'], theme).toContain('linear-gradient');
    expect(button['box-shadow'], theme).toContain(`${DEEP} 0px 2px 0px 0px`);
    expect(button.color, theme).toBe(WHITE);
    await open(page, 'links', { theme });
    const link = await css(page.getByRole('main').locator('a.rb-btn-primary'), names);
    expect(link, theme).toEqual(button);
  }
});

test('TC-R1-96-08 the 4 kinds of button do not look the same', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'buttons', { theme });
    const looks: string[] = [];
    for (const kind of ['primary', 'secondary', 'tertiary', 'danger']) {
      const button = page.locator(`button.rb-btn-${kind}:not([disabled])`);
      const style = await css(button, ['color', 'background-image', 'box-shadow', ...EDGE]);
      looks.push(JSON.stringify(style));
      if (kind === 'tertiary') {
        expect(style['background-image'], theme).toBe('none');
        expect(style['box-shadow'], theme).toBe('none');
        expect(await one(button, 'text-decoration-line'), theme).toBe('underline');
        continue;
      }
      // Raised: a gradient, and a hard edge of 2 px below.
      expect(style['background-image'], `${theme} ${kind}`).toContain('linear-gradient');
      expect(style['box-shadow'], `${theme} ${kind}`).toMatch(/0px 2px 0px 0px/);
      for (const colour of stops(style['background-image'])) {
        expect(contrastRatio(style.color, colour), `${theme} ${kind}`).toBeGreaterThanOrEqual(4.5);
      }
      const edge = contrastRatio(style['border-top-color'], await token(page, '--canvas'));
      expect(edge, `${theme} ${kind} edge`).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(looks).size, theme).toBe(4);
  }
});

test('TC-R1-96-09 a pressed button goes down 2 px and nothing else moves', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'buttons', { theme });
    for (const kind of ['primary', 'secondary', 'danger']) {
      const label = `${theme} ${kind}`;
      const button = page.locator(`button.rb-btn-${kind}:not([disabled])`);
      const neighbour = page.locator('button.rb-btn-tertiary:not([disabled])');
      const height = () => page.evaluate(() => document.documentElement.scrollHeight);
      const before = await boxOf(button);
      const other = await boxOf(neighbour);
      const scroll = await height();
      await button.hover();
      await page.mouse.down();
      await expect.poll(async () => (await boxOf(button)).y - before.y, { message: label }).toBe(2);
      await expect
        .poll(() => one(button, 'box-shadow'), { message: label })
        .toMatch(/^rgba?\([^)]*\) [^,()]* inset$/);
      expect(await boxOf(neighbour), label).toEqual(other);
      expect(await height(), label).toBe(scroll);
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await expect.poll(async () => boxOf(button), { message: label }).toEqual(before);
    }
  }
});

test('TC-R1-96-10 a button that is not available has a dashed edge and does not react', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    await open(page, 'buttons', { theme });
    const names = [
      'background-color',
      'background-image',
      'box-shadow',
      'cursor',
      ...EDGE,
    ] as const;
    // The gallery has no link button that is off: the test sets the attribute of a busy link.
    await page.locator('button.rb-btn-secondary:enabled').evaluate((element: Element) => {
      const link = document.createElement('a');
      link.href = '#';
      link.setAttribute('class', element.getAttribute('class') ?? '');
      link.textContent = 'link disabled';
      link.setAttribute('aria-disabled', 'true');
      element.after(link);
    });
    const off = await page.locator('button[disabled], a[aria-disabled="true"]').all();
    expect(off, theme).toHaveLength(5);
    for (const button of off) {
      const ground = await token(page, '--surface-sunken');
      expect(contrastRatio(await one(button, 'color'), ground), theme).toBeGreaterThanOrEqual(4.5);
      const rest = await css(button, names);
      expect(rest, theme).toEqual({
        'background-color': await token(page, '--surface-sunken'),
        'background-image': 'none',
        'box-shadow': 'none',
        cursor: 'not-allowed',
        'border-top-style': 'dashed',
        'border-top-width': '1px',
        'border-top-color': await token(page, '--line-strong'),
      });
      const box = await boxOf(button);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      expect(await css(button, names), theme).toEqual(rest);
      expect(await boxOf(button), theme).toEqual(box);
      await page.mouse.up();
    }
  }
});

test('TC-R1-96-11 a text box is inset and shows hover and focus', async ({ page }) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    await open(page, 'layout-a', { theme });
    const box = page.locator('.rb-fieldgrid .rb-input:not([readonly])').first();
    const style = await css(box, ['background-color', 'background-image', 'box-shadow', ...EDGE]);
    expect(style['background-color'], theme).toBe(await token(page, '--field'));
    expect(style['background-image'], theme).toBe('none');
    expect(style['box-shadow'], theme).toMatch(/inset$/);
    expect(style['border-top-style'], theme).toBe('solid');
    for (const ground of ['--surface', '--field', '--canvas']) {
      const ratio = contrastRatio(style['border-top-color'], await token(page, ground));
      expect(ratio, `${theme} ${ground}`).toBeGreaterThanOrEqual(3);
    }
    await box.hover();
    expect(await one(box, 'border-top-color'), theme).toBe(await token(page, '--primary-text'));
    await box.focus();
    expect(await css(box, ['outline-style', 'outline-width', 'outline-color']), theme).toEqual({
      'outline-style': 'solid',
      'outline-width': '3px',
      'outline-color': RING[theme],
    });
  }
});

test('TC-R1-96-11 the prefix joins the box; the placeholder and a long text box have the same look', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'text-field', { theme });
    const prefix = page.locator('.rb-input-affix').first();
    await expect(prefix, theme).toHaveText('+91');
    expect(
      contrastRatio(await one(prefix, 'color'), await one(prefix, 'background-color')),
      theme,
    ).toBeGreaterThanOrEqual(4.5);
    const left = await boxOf(prefix);
    const right = await boxOf(page.locator('.rb-input-group .rb-input').first());
    expect(Math.abs(left.x + left.width - right.x), theme).toBeLessThanOrEqual(1);
    // The gallery has no placeholder and no long text box: the test adds them.
    const email = page.locator('#tf-email');
    await email.evaluate((element) => {
      element.setAttribute('placeholder', 'name@example.in');
      const box = document.createElement('textarea');
      box.className = 'rb-input rb-textarea';
      element.closest('.rb-field')?.append(box);
    });
    const field = await token(page, '--field');
    const hint = await one(email, 'color', '::placeholder');
    expect(contrastRatio(hint, field), theme).toBeGreaterThanOrEqual(4.5);
    const names = ['background-color', 'background-image', 'box-shadow', ...EDGE] as const;
    expect(await css(page.locator('.rb-textarea'), names), theme).toEqual(await css(email, names));
  }
});

test('TC-R1-96-12 a list is raised and has an orange arrow block', async ({ page }) => {
  for (const [viewport, least] of [
    [V1366, 36],
    [V375, 40],
  ] as const) {
    await page.setViewportSize(viewport);
    for (const theme of LOOKS) {
      await open(page, 'layout-a', { theme });
      const list = page.locator('.rb-fieldgrid select').first();
      const style = await css(list, [
        'background-image',
        'background-size',
        'box-shadow',
        'padding-right',
      ]);
      // The 4th layer is the block; the first 2 layers are the arrow.
      const block = parseFloat(style['background-size'].split(', ')[3] ?? '');
      expect(block, theme).toBeGreaterThanOrEqual(least);
      expect(parseFloat(style['padding-right']), theme).toBeGreaterThanOrEqual(block);
      // A click on the block reaches the list.
      const hit = await list.evaluate((element, width) => {
        element.scrollIntoView({ block: 'center' });
        const { right, top, height } = element.getBoundingClientRect();
        return document.elementFromPoint(right - width / 2, top + height / 2) === element;
      }, block);
      expect(hit, theme).toBe(true);
      const arrow = await token(page, '--primary-text');
      const ground = await token(page, '--primary-soft');
      expect(stops(style['background-image']), theme).toEqual(
        expect.arrayContaining([arrow, ground]),
      );
      expect(contrastRatio(arrow, ground), theme).toBeGreaterThanOrEqual(3);
      const outer = style['box-shadow']
        .split(/, (?=rgb)/)
        .filter((part) => !part.endsWith('inset'));
      expect(outer.length, theme).toBeGreaterThan(0);
    }
  }
});

test('TC-R1-96-13 a checked radio button or checkbox fills with orange and has a white mark', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    await open(page, 'choice-group', { theme });
    for (const type of ['radio', 'checkbox']) {
      const label = `${theme} ${type}`;
      const input = page.locator(`input[type="${type}"]`).first();
      const off = await css(input, ['background-image', 'width', 'height', 'border-top-color']);
      expect(off['background-image'], label).toBe('none');
      expect([off.width, off.height], label).toEqual(['24px', '24px']);
      const field = await token(page, '--field');
      expect(contrastRatio(off['border-top-color'], field), label).toBeGreaterThanOrEqual(3);
      await input.check();
      const on = await css(input, ['background-image', 'width', 'height']);
      const mark = await css(
        input,
        ['content', 'background-color', 'border-bottom-color'],
        '::after',
      );
      expect(mark.content, label).not.toBe('none');
      const colour = type === 'radio' ? mark['background-color'] : mark['border-bottom-color'];
      expect(stops(on['background-image']), label).toHaveLength(2);
      for (const end of stops(on['background-image'])) {
        expect(contrastRatio(colour, end), label).toBeGreaterThanOrEqual(3);
      }
      expect([on.width, on.height], label).toEqual(['24px', '24px']);
    }
  }
});

test('TC-R1-96-13 the Space key fills the mark, and a second Space empties the checkbox', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    await open(page, 'choice-group', { theme });
    for (const type of ['radio', 'checkbox']) {
      const input = page.locator(`input[type="${type}"]`).first();
      const names = ['background-image', 'background-color', 'box-shadow'] as const;
      const off = await css(input, names);
      expect(off['background-color'], theme).toBe(await token(page, '--field'));
      expect(off['box-shadow'], theme).toMatch(/inset$/);
      await input.press('Space');
      await expect(input, theme).toBeChecked();
      expect(await one(input, 'background-image'), theme).toContain('linear-gradient');
      if (type === 'radio') continue;
      await input.press('Space');
      await expect(input, theme).not.toBeChecked();
      expect(await css(input, names), theme).toEqual(off);
    }
  }
});

test('TC-R1-96-14 a choice is a button of the full row; the selected one has a 2 px edge', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'choice-group', { theme });
    const row = page.locator('.rb-choice').first();
    const before = await boxOf(row);
    const rest = await css(row, ['background-image', 'box-shadow', ...EDGE]);
    expect(rest['background-image'], theme).toContain('linear-gradient');
    expect(rest['border-top-style'], theme).toBe('solid');
    const canvas = await token(page, '--canvas');
    expect(contrastRatio(rest['border-top-color'], canvas), theme).toBeGreaterThanOrEqual(3);
    // A click near the end of the row, away from the text, selects the answer.
    await page.mouse.click(before.x + before.width - 12, before.y + before.height / 2);
    await expect(row.locator('input'), theme).toBeChecked();
    await page.mouse.move(0, 0);
    const edge = await token(page, '--primary-text');
    await expect.poll(() => one(row, 'border-top-color'), { message: theme }).toBe(edge);
    expect(await one(row, 'box-shadow'), theme).toBe(`${edge} 0px 0px 0px 1px inset`);
    expect(await one(row, 'background-color'), theme).toBe(await token(page, '--primary-soft'));
    expect(contrastRatio(edge, canvas), theme).toBeGreaterThanOrEqual(3);
    expect(await boxOf(row), theme).toEqual(before);
    // 1 focus ring, not 2.
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const rings = await row.evaluate(
      (element) =>
        [element, ...element.querySelectorAll('*')].filter(
          (node) => getComputedStyle(node).outlineStyle === 'solid',
        ).length,
    );
    expect(rings, theme).toBe(1);
  }
});

for (const [lang, viewport] of [
  ['en', V1366],
  ['en', V375],
  ['bn', V1366],
  ['bn', V375],
] as const) {
  test(`TC-R1-96-14 the choices work with the arrow keys: ${lang} ${String(viewport.width)}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    for (const theme of LOOKS) {
      await open(page, 'choice-group', { theme, lang });
      const rows = page.locator('.rb-choice:has(input[name="cg-category"])');
      const first = await boxOf(rows.first());
      await page.mouse.click(first.x + first.width - 4, first.y + first.height / 2);
      await expect(rows.first().locator('input'), theme).toBeChecked();
      await page.keyboard.press('ArrowDown');
      const next = rows.nth(1);
      await expect(next.locator('input'), theme).toBeChecked();
      await expect(next.locator('input'), theme).toBeFocused();
      const rings = await next.evaluate((element) =>
        [element, ...element.querySelectorAll('*')]
          .map((node) => getComputedStyle(node))
          .filter((style) => style.outlineStyle === 'solid')
          .map((style) => style.outlineWidth),
      );
      expect(rings, theme).toEqual(['3px']);
      // The hint text of a selected row.
      const card = page.locator('.rb-choice-card').first();
      await card.click();
      await expect(card.locator('input'), theme).toBeChecked();
      const soft = await token(page, '--primary-soft');
      await expect.poll(() => one(card, 'background-color'), { message: theme }).toBe(soft);
      const hint = await one(card.locator('small'), 'color');
      expect(contrastRatio(hint, soft), theme).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test('TC-R1-96-15 a locked radio button and checkbox are dashed; Tab goes past a locked control', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'choice-group', { theme });
    const sunken = await token(page, '--surface-sunken');
    for (const type of ['radio', 'checkbox']) {
      const row = page.locator(`.rb-choice:has(input[type="${type}"])`).first();
      await row.locator('input').evaluate((element) => {
        element.setAttribute('disabled', '');
      });
      // The row is the control: it has the dashed edge.
      expect(await one(row, 'border-top-style'), `${theme} ${type}`).toBe('dashed');
      for (const part of [row, row.locator('input')]) {
        const label = `${theme} ${type}`;
        expect(await one(part, 'background-color'), label).toBe(sunken);
        expect(await one(part, 'background-image'), label).toBe('none');
        expect(await one(part, 'box-shadow'), label).toBe('none');
      }
      const text = await one(row, 'color');
      expect(contrastRatio(text, sunken), `${theme} ${type}`).toBeGreaterThanOrEqual(4.5);
    }
    // The read-only box takes the focus with the ring; a disabled box does not take it.
    await open(page, 'text-field', { theme });
    await page.locator('#tf-email').evaluate((element) => {
      element.setAttribute('disabled', '');
    });
    await page.locator('#tf-mobile-error').focus();
    await page.keyboard.press('Tab');
    const name = page.locator('#tf-name');
    await expect(name, theme).toBeFocused();
    await expect(name, theme).toHaveValue('ANANYA MONDAL');
    expect(await css(name, ['outline-width', 'outline-color']), theme).toEqual({
      'outline-width': '3px',
      'outline-color': RING[theme],
    });
  }
});

test('TC-R1-96-15 a locked field has a dashed edge on the sunken ground', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'layout-a', { theme });
    const sunken = await token(page, '--surface-sunken');
    const strong = await token(page, '--line-strong');
    const locked = {
      'background-color': sunken,
      'border-top-color': strong,
      'border-top-style': 'dashed',
      'border-top-width': '1px',
    };
    const names = ['background-color', ...EDGE] as const;
    expect(await css(page.locator('.rb-rofield-value').first(), names), theme).toEqual(locked);
    expect(contrastRatio(strong, sunken), theme).toBeGreaterThanOrEqual(3);
    const input = page.locator('.rb-fieldgrid .rb-input:not([readonly])').first();
    const list = page.locator('.rb-fieldgrid select').first();
    for (const control of [input, list]) {
      await control.evaluate((element) => {
        element.setAttribute('disabled', '');
      });
      expect(await css(control, names), theme).toEqual(locked);
      expect(await one(control, 'box-shadow'), theme).toBe('none');
    }
    // The arrow of a locked list stays an arrow: it does not cover the text.
    const arrowSize = ['background-size', 'background-repeat'] as const;
    expect(await css(list, arrowSize), theme).toEqual({
      'background-size': '6px 6px',
      'background-repeat': 'no-repeat',
    });
    const at = (await one(list, 'background-position')).split(', ');
    expect(at, theme).toHaveLength(2);
    for (const place of at) expect(place, theme).toMatch(/^calc\(100% [-+] /);
    // The arrow of a locked list is not orange.
    const arrow = stops(await one(list, 'background-image'));
    expect(arrow, theme).not.toContain(await token(page, '--primary-text'));
    expect(arrow, theme).toContain(await token(page, '--ink-disabled'));
  }
});

test('TC-R1-96-16 a field with an error has a 2 px danger edge and the same height', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'layout-a', { theme });
    const danger = await token(page, '--danger');
    const soft = await token(page, '--danger-soft');
    for (const selector of ['.rb-input:not([readonly])', 'select']) {
      const control = page.locator(`.rb-fieldgrid ${selector}`).first();
      const { height } = await boxOf(control);
      await control.evaluate((element) => {
        element.setAttribute('aria-invalid', 'true');
      });
      expect(await css(control, ['background-color', ...EDGE]), theme).toEqual({
        'background-color': soft,
        'border-top-color': danger,
        'border-top-style': 'solid',
        'border-top-width': '2px',
      });
      expect((await boxOf(control)).height, theme).toBe(height);
    }
    expect(contrastRatio(danger, await token(page, '--surface')), theme).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(await token(page, '--ink'), soft), theme).toBeGreaterThanOrEqual(4.5);
  }
});

test('TC-R1-96-16 the error text has a sign, a heavy weight and 4.5:1; the summary is the same', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    for (const [fixture, id] of [
      ['text-field', 'tf-mobile-error'],
      ['select-field', 'sf-ps'],
      ['choice-group', 'cg-case'],
    ] as const) {
      const label = `${theme} ${fixture}`;
      await open(page, fixture, { theme });
      const control = page.locator(`#${id}`);
      await expect(control, label).toHaveAttribute('aria-invalid', 'true');
      const message = page.locator('.rb-error-msg');
      await expect(message, label).toHaveCount(1);
      await expect(message.locator('svg'), label).toBeVisible();
      const text = await css(message, ['color', 'font-weight']);
      expect(Number(text['font-weight']), label).toBeGreaterThanOrEqual(600);
      for (const ground of ['--surface', '--canvas']) {
        const ratio = contrastRatio(text.color, await token(page, ground));
        expect(ratio, `${label} ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
      if (fixture === 'choice-group') continue;
      expect(await one(control, 'border-top-width'), label).toBe('2px');
      await control.focus();
      expect(await one(control, 'outline-color'), label).toBe(RING[theme]);
      await expect(message, label).toBeVisible();
    }
    await open(page, 'error-summary', { theme });
    const summary = page.locator('.rb-errsum');
    await expect(summary.locator('h2'), theme).toHaveCount(1);
    await expect(summary.locator('a'), theme).toHaveCount(2);
    await expect(summary.locator('svg').first(), theme).toBeVisible();
  }
});

test('TC-R1-96-16 the text of a long text box does not move when it has an error', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    // The gallery has no long text box: the test adds the markup of the console forms.
    await open(page, 'text-field', { theme });
    await page.getByRole('main').evaluate((main) => {
      const box = document.createElement('textarea');
      box.className = 'rb-input rb-textarea';
      main.append(box);
    });
    const box = page.locator('.rb-textarea');
    const start = async (): Promise<number[]> =>
      box.evaluate((element) => {
        const style = getComputedStyle(element);
        return ['top', 'left', 'bottom'].map(
          (side) =>
            parseFloat(style.getPropertyValue(`border-${side}-width`)) +
            parseFloat(style.getPropertyValue(`padding-${side}`)),
        );
      });
    const before = await start();
    await box.evaluate((element) => {
      element.setAttribute('aria-invalid', 'true');
    });
    expect(await one(box, 'border-top-width'), theme).toBe('2px');
    expect(await start(), theme).toEqual(before);
  }
});

test('TC-R1-96-17 the date of birth has 3 inset boxes; the wrong part has the error edge', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'date-of-birth', { theme });
    const parts = page.locator('.rb-dob').first().locator('.rb-input');
    await expect(parts).toHaveCount(3);
    for (const part of await parts.all()) {
      expect(await one(part, 'box-shadow'), theme).toMatch(/inset$/);
    }
    const wrong = page.locator('.rb-dob .rb-input[aria-invalid="true"]');
    await expect(wrong, theme).toHaveCount(1);
    expect(await one(wrong, 'border-top-width'), theme).toBe('2px');
    expect(await one(wrong, 'border-top-color'), theme).toBe(await token(page, '--danger'));
  }
});

for (const lang of ['en', 'bn'] as const) {
  test(`TC-R1-96-17 the date of birth is on 1 line, and is not cut at 320 px: ${lang}`, async ({
    page,
  }) => {
    for (const theme of LOOKS) {
      await page.setViewportSize(V1366);
      await open(page, 'date-of-birth', { theme, lang });
      const parts = page.locator('.rb-dob').first().locator('.rb-input');
      const tops = await Promise.all((await parts.all()).map(async (p) => (await boxOf(p)).y));
      expect(new Set(tops).size, theme).toBe(1);
      await page.setViewportSize(V320);
      expect(await page.evaluate(findReflowProblems, 320), theme).toEqual([]);
      for (const part of await page.locator('.rb-dob .rb-input').all()) {
        const cut = await part.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(cut, theme).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('TC-R1-96-18 the OTP boxes are inset, and are not too small at 320 px', async ({ page }) => {
  for (const theme of LOOKS) {
    await page.setViewportSize(V1366);
    await open(page, 'otp-input', { theme });
    for (const box of await page.locator('.rb-otp input').all()) {
      expect(await one(box, 'box-shadow'), theme).toMatch(/inset$/);
      expect(await one(box, 'background-color'), theme).toBe(await token(page, '--field'));
    }
    // A digit moves the focus to box 2, with the blue ring.
    const second = page.locator('.rb-otp input').nth(1);
    await expect(async () => {
      await page.locator('.rb-otp input').first().fill('');
      await page.locator('.rb-otp input').first().press('4');
      await expect(second).toBeFocused({ timeout: 500 });
    }).toPass();
    expect(await css(second, ['outline-width', 'outline-color']), theme).toEqual({
      'outline-width': '3px',
      'outline-color': RING[theme],
    });
    await open(page, 'otp-input', { theme, params: { error: '1' } });
    const wrong = page.locator('.rb-otp input').first();
    expect(await one(wrong, 'border-top-width'), theme).toBe('2px');
    expect(await one(wrong, 'border-top-color'), theme).toBe(await token(page, '--danger'));
    await page.setViewportSize(V320);
    for (const box of await page.locator('.rb-otp input').all()) {
      const { width, height } = await boxOf(box);
      expect(width, theme).toBeGreaterThanOrEqual(24);
      expect(height, theme).toBeGreaterThanOrEqual(44);
    }
  }
});

test('TC-R1-96-19 a missing document has a dashed orange box; the other states are solid', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    const looks: Record<string, Record<string, string>> = {};
    for (const state of ['empty', 'dragover', 'uploading', 'done', 'error']) {
      await open(page, 'file-upload', { theme, params: { state } });
      const card = page.locator('.rb-upload');
      looks[state] = await css(card, ['background-color', 'box-shadow', ...EDGE]);
      const text = await css(card.locator('.rb-label, .rb-upload-title, legend').first(), [
        'color',
      ]);
      const ground = looks[state]['background-color'] ?? '';
      expect(contrastRatio(text.color, ground), `${theme} ${state}`).toBeGreaterThanOrEqual(4.5);
    }
    const orange = await token(page, '--primary-text');
    const soft = await token(page, '--primary-soft');
    expect(looks['empty'], theme).toEqual({
      'background-color': soft,
      'box-shadow': 'none',
      'border-top-style': 'dashed',
      'border-top-width': '2px',
      'border-top-color': orange,
    });
    for (const ground of [soft, await token(page, '--canvas'), await token(page, '--surface')]) {
      expect(contrastRatio(orange, ground), theme).toBeGreaterThanOrEqual(3);
    }
    // Dragover differs by a thick inner line, not only by a colour.
    expect(looks['dragover']?.['border-top-style'], theme).toBe('dashed');
    expect(looks['dragover']?.['box-shadow'], theme).toBe(`${orange} 0px 0px 0px 3px inset`);
    for (const state of ['uploading', 'done', 'error']) {
      expect(looks[state]?.['border-top-style'], `${theme} ${state}`).toBe('solid');
    }
    expect(looks['done']?.['box-shadow'], theme).not.toBe('none');
    expect(looks['error']?.['border-top-color'], theme).toBe(await token(page, '--danger'));
  }
});

for (const viewport of [V1366, V375]) {
  test(`TC-R1-96-19 each upload state keeps its parts at ${String(viewport.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    for (const theme of LOOKS) {
      const card = page.locator('.rb-upload');
      const show = async (state: string): Promise<void> =>
        open(page, 'file-upload', { theme, params: { state } });
      await show('empty');
      expect(await one(card, 'border-top-style'), theme).toBe('dashed');
      const chooser = card.locator('label.rb-btn');
      await expect(chooser, theme).toBeVisible();
      await expect(chooser, theme).toHaveText(/\S/);
      await show('uploading');
      const bar = card.locator('progress');
      await expect(bar, theme).toBeVisible();
      const ground = await one(card, 'background-color');
      const colour = await one(bar, 'accent-color');
      expect(contrastRatio(colour, ground), theme).toBeGreaterThanOrEqual(3);
      await show('done');
      await expect(card, theme).toContainText('ananya-photo.jpg');
      await expect(card.locator('svg').first(), theme).toBeVisible();
      await show('error');
      await expect(card.locator('.rb-error-msg'), theme).toHaveText(/\S/);
      await expect(card.locator('.rb-error-msg svg'), theme).toBeVisible();
      expect(await one(card, 'border-top-color'), theme).toBe(await token(page, '--danger'));
    }
  });
}

test('TC-R1-96-20 the controls differ also with no colours', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'layout-a', { theme });
    // The signs of a control, with each colour removed.
    const signs = async (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        const shadows = style.boxShadow.split(/, (?=rgb)/).filter((part) => part !== 'none');
        const outer = shadows.filter((part) => !part.endsWith('inset'));
        return {
          raised: outer.length > 0,
          inset: shadows.length > 0 && outer.length === 0,
          gradients: style.backgroundImage.split('linear-gradient').length - 1,
          lowerEdge: outer.some((part) => part.endsWith(' 0px 2px 0px 0px')),
          control: element.querySelector('input[type="radio"], input[type="checkbox"]') !== null,
          edge: style.borderTopStyle,
        };
      });
    const box = await signs(page.locator('.rb-fieldgrid .rb-input:not([readonly])').first());
    const list = await signs(page.locator('.rb-fieldgrid select').first());
    const row = await signs(page.locator('.rb-fieldgrid .rb-choice').first());
    const locked = await signs(page.locator('.rb-rofield-value').first());
    const button = await signs(page.getByRole('main').locator('.rb-btn-secondary').first());
    expect(box, theme).toMatchObject({ inset: true, raised: false, gradients: 0, edge: 'solid' });
    // The list: the arrow (2), the line and the ground of the arrow block, the ground of the list.
    expect(list, theme).toMatchObject({ raised: true, gradients: 5, lowerEdge: false });
    expect(row, theme).toMatchObject({ raised: true, gradients: 1, control: true });
    expect(button, theme).toMatchObject({ raised: true, lowerEdge: true, control: false });
    expect(locked, theme).toMatchObject({ raised: false, inset: false, edge: 'dashed' });
    const all = [box, list, row, locked, button].map((item) => JSON.stringify(item));
    expect(new Set(all).size, theme).toBe(5);
  }
});

test('TC-R1-96-20 each type of control looks different from the others', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'layout-a', { theme });
    const names = [
      'background-image',
      'background-color',
      'box-shadow',
      'border-top-style',
    ] as const;
    const looks = new Set<string>();
    for (const locator of [
      page.locator('.rb-fieldgrid .rb-input:not([readonly])').first(),
      page.locator('.rb-fieldgrid select').first(),
      page.locator('.rb-fieldgrid .rb-choice').first(),
      page.locator('.rb-rofield-value').first(),
      page.getByRole('main').locator('.rb-btn-primary').first(),
      page.getByRole('main').locator('.rb-btn-secondary').first(),
    ]) {
      looks.add(JSON.stringify(await css(locator, names)));
    }
    expect(looks.size, theme).toBe(6);
  }
});

test('TC-R1-96-21 cards have round corners and a shadow; each badge has an icon or a text', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'application-card', { theme });
    const card = page.locator('.rb-card').first();
    const style = await css(card, ['border-top-left-radius', 'box-shadow', 'background-color']);
    expect(style['border-top-left-radius'], theme).toBe('8px');
    expect(style['box-shadow'], theme).not.toBe('none');
    expect(style['background-color'], theme).toBe(await token(page, '--surface'));
    await open(page, 'status-badge', { theme });
    const badges = await page.locator('.rb-badge').all();
    expect(badges.length, theme).toBeGreaterThan(3);
    for (const badge of badges) {
      expect((await badge.innerText()).trim(), theme).not.toBe('');
      const ratio = contrastRatio(await one(badge, 'color'), await bgOf(badge));
      expect(ratio, theme).toBeGreaterThanOrEqual(4.5);
    }
  }
});

for (const lang of ['en', 'bn'] as const) {
  test(`TC-R1-96-21 the border of each card and the 3 colours of each badge: ${lang}`, async ({
    page,
  }) => {
    await page.setViewportSize(V1366);
    for (const theme of LOOKS) {
      for (const fixture of ['vacancy-card', 'application-card', 'step-card', 'status-badge']) {
        const label = `${theme} ${fixture}`;
        await open(page, fixture, { theme, lang });
        if (fixture === 'vacancy-card' || fixture === 'application-card') {
          const card = page.locator('.rb-card').first();
          expect(await css(card, ['background-color', ...EDGE]), label).toEqual({
            'background-color': await token(page, '--surface'),
            'border-top-color': await token(page, '--line'),
            'border-top-style': 'solid',
            'border-top-width': '1px',
          });
        }
        for (const badge of await page.locator('.rb-badge').all()) {
          const kind = /rb-badge-(\w+)/.exec((await badge.getAttribute('class')) ?? '')?.[1];
          const tone = kind ?? 'neutral';
          // The brand badge has the text colour also on its border.
          const [soft, line, text] =
            tone === 'brand'
              ? ['--primary-soft', '--primary-text', '--primary-text']
              : [`--${tone}-soft`, `--${tone}-line`, `--${tone}-text`];
          expect(
            await css(badge, ['background-color', 'border-top-color', 'color']),
            `${label} ${tone}`,
          ).toEqual({
            'background-color': await token(page, soft),
            'border-top-color': await token(page, line),
            color: await token(page, text),
          });
          const cut = await badge.evaluate((element) => [
            element.scrollWidth - element.clientWidth,
            element.scrollHeight - element.clientHeight,
          ]);
          expect(Math.max(...cut), `${label} ${tone}`).toBeLessThanOrEqual(0);
        }
      }
    }
  });
}

test('TC-R1-96-22 each notice has its ground, its line and its icon', async ({ page }) => {
  await page.setViewportSize(V1366);
  const name = Object.keys(fixtures).find((key) => key.startsWith('notice')) ?? '';
  for (const theme of LOOKS) {
    await open(page, name, { theme });
    const notices = await page.locator('.rb-notice').all();
    expect(notices.length, theme).toBeGreaterThanOrEqual(4);
    const grounds = new Set<string>();
    for (const notice of notices) {
      const ground = await one(notice, 'background-color');
      grounds.add(ground);
      const kind = /rb-notice-(\w+)/.exec((await notice.getAttribute('class')) ?? '')?.[1] ?? '';
      const [soft, line] =
        kind === 'deadline'
          ? ['--marigold-soft', '--marigold']
          : [`--${kind}-soft`, `--${kind}-line`];
      expect(ground, `${theme} ${kind}`).toBe(await token(page, soft));
      expect(await one(notice, 'border-top-color'), `${theme} ${kind}`).toBe(
        await token(page, line),
      );
      expect(await one(notice, 'border-top-style'), theme).toBe('solid');
      const icon = notice.locator('svg').first();
      expect(contrastRatio(await one(icon, 'color'), ground), theme).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(await one(notice, 'color'), ground), theme).toBeGreaterThanOrEqual(4.5);
      for (const link of await notice.locator('a:not(.rb-btn)').all()) {
        expect(contrastRatio(await one(link, 'color'), ground), theme).toBeGreaterThanOrEqual(4.5);
        expect(await one(link, 'text-decoration-line'), theme).toBe('underline');
      }
    }
    expect(grounds.size, theme).toBeGreaterThanOrEqual(4);
  }
});

test('TC-R1-96-23 the head row of a table has the sunken ground', async ({ page }) => {
  for (const theme of LOOKS) {
    await page.setViewportSize(V1366);
    await open(page, 'data-table', { theme });
    const head = page.locator('th').first();
    const sunken = await token(page, '--surface-sunken');
    expect(await bgOf(head), theme).toBe(sunken);
    expect(contrastRatio(await one(head, 'color'), sunken), theme).toBeGreaterThanOrEqual(4.5);
    const cell = page.locator('tbody td').first();
    expect(await one(cell, 'border-bottom-color'), theme).toBe(await token(page, '--line-soft'));
    await page.setViewportSize(V375);
    await open(page, 'data-table-stack', { theme });
    await expect(page.getByRole('columnheader')).toHaveCount(5);
    expect(await page.evaluate(findReflowProblems, 375), theme).toEqual([]);
  }
});

test('TC-R1-96-24 the current step is orange, a done step has the success colours and a tick', async ({
  page,
}) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    for (const lang of ['en', 'bn'] as const) {
      const label = `${theme} ${lang}`;
      await open(page, 'horizontal-stepper', { theme, lang, params: { current: '2' } });
      const current = page.locator('.rb-hstepper li[aria-current="step"]');
      const text = await one(current.locator('.rb-hstep-name'), 'color');
      expect(text, label).toBe(WHITE);
      const ends = stops(await one(current, 'background-image'));
      expect(ends, label).toHaveLength(2);
      for (const end of ends) expect(contrastRatio(text, end), label).toBeGreaterThanOrEqual(4.5);
      const done = page.locator('.rb-hstepper li[data-state="completed"]').first();
      expect(await one(done, 'background-color'), label).toBe(await token(page, '--success-soft'));
      await expect(done.locator('svg'), label).toHaveCount(1);
      await expect(done.locator('a'), label).toHaveCount(1);
      for (const step of await page.locator('.rb-hstepper li').all()) {
        await expect(step.locator('.rb-hstep-state'), label).not.toBeEmpty();
        if ((await step.getAttribute('aria-current')) === 'step') continue;
        if ((await step.getAttribute('data-state')) !== 'completed') {
          const muted = await token(page, '--ink-muted');
          expect(await one(step.locator('.rb-hstep-name'), 'color'), label).toBe(muted);
        }
        for (const part of ['.rb-hstep-name', '.rb-hstep-state']) {
          const ratio = contrastRatio(await one(step.locator(part), 'color'), await bgOf(step));
          expect(ratio, label).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    await open(page, 'application-stepper', { theme, params: { current: '2' } });
    const mark = page.locator('.rb-step[data-state="current"] .rb-step-mark');
    expect(stops(await one(mark, 'background-image')), theme).toHaveLength(2);
    await expect(page.locator('.rb-step[data-state="done"] svg').first(), theme).toBeVisible();
  }
});

test('TC-R1-96-25 the modal is a raised card with raised buttons', async ({ page }) => {
  for (const [viewport, size, least] of [
    [V1366, '100', 40],
    [V320, '120', 44],
  ] as const) {
    await page.setViewportSize(viewport);
    for (const theme of LOOKS) {
      await open(page, 'modal', { theme, size });
      // With the keyboard: the browser shows the ring only then.
      await page.getByRole('button', { name: 'Show session warning' }).focus();
      await page.keyboard.press('Enter');
      const dialog = page.locator('dialog');
      expect(await one(dialog, 'background-color'), theme).toBe(await token(page, '--surface'));
      expect(await one(dialog, 'box-shadow'), theme).not.toBe('none');
      const close = await boxOf(page.getByRole('button', { name: 'Close' }));
      expect(Math.min(close.width, close.height), theme).toBeGreaterThanOrEqual(least);
      const stay = page.getByRole('button', { name: 'Stay logged in' });
      await expect(stay, theme).toBeFocused();
      expect(await one(stay, 'box-shadow'), theme).not.toBe('none');
      expect(await one(stay, 'outline-color'), theme).toBe(RING[theme]);
      expect(await one(dialog, 'border-top-style'), theme).toBe('solid');
      // The page behind the dialog is darker.
      expect(await one(dialog, 'background-color', '::backdrop'), theme).toBe(
        await token(page, '--overlay'),
      );
      const [ring, frame] = [await boxOf(stay), await boxOf(dialog)];
      expect(ring.y - 5, theme).toBeGreaterThanOrEqual(frame.y);
      expect(ring.y + ring.height + 5, theme).toBeLessThanOrEqual(frame.y + frame.height);
      expect(ring.x - 5, theme).toBeGreaterThanOrEqual(frame.x);
      expect(ring.x + ring.width + 5, theme).toBeLessThanOrEqual(frame.x + frame.width);
    }
  }
});

test('TC-R1-96-26 reduced motion turns the press movement off', async ({ page }) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const name of ['buttons', 'form-fields', 'motion']) {
    await open(page, name);
    const moving = await page.locator('main *').evaluateAll((elements) =>
      elements
        .map((element) => getComputedStyle(element))
        .filter(
          (style) =>
            style.transitionDuration.split(', ').some((value) => value !== '0s') ||
            style.animationName !== 'none',
        )
        .map((style) => `${style.transitionDuration} ${style.animationName}`),
    );
    expect(moving, name).toEqual([]);
  }
  await open(page, 'buttons');
  const button = page.locator('button.rb-btn-primary').first();
  const before = await boxOf(button);
  await button.hover();
  await page.mouse.down();
  expect(await boxOf(button)).toEqual(before);
  expect(await one(button, 'box-shadow')).toMatch(/inset$/);
  await page.mouse.up();
});

test('TC-R1-96-27 forced colours still show each control', async ({ page }) => {
  await page.setViewportSize(V1366);
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  for (const [name, params] of [
    ['form-fields', {}],
    ['file-upload', {}],
    ['buttons', {}],
    ['portal-shell', { signedIn: '1' }],
  ] as const) {
    await open(page, name, { params });
    const selector =
      '.rb-btn:not(.rb-btn-tertiary), .rb-input, .rb-select, .rb-choice, .rb-otp input, .rb-upload';
    for (const control of await page.locator(selector).all()) {
      if (!(await control.isVisible())) continue;
      const edge = await css(control, EDGE);
      expect(edge['border-top-style'], name).not.toBe('none');
      expect(parseFloat(edge['border-top-width']), name).toBeGreaterThanOrEqual(1);
      expect(edge['border-top-color'], name).not.toBe(await bgOf(control));
    }
  }
  await open(page, 'buttons');
  await expect(page.locator('button[disabled]').first()).toHaveCSS('border-top-style', 'dashed');
  await open(page, 'form-fields');
  // The browser draws the arrow: a gradient does not show in forced colours.
  expect(await one(page.locator('select').first(), 'appearance')).toBe('auto');
  for (const type of ['radio', 'checkbox']) {
    const input = page.locator(`input[type="${type}"]`).first();
    // The mark itself: the picture with the mark differs from the picture with no mark, with the
    // same focus, the same mouse place and the same edge.
    await input.check();
    await page.mouse.move(0, 0);
    const mark = await css(input, ['content', 'width', 'height'], '::after');
    expect(mark.content, type).not.toBe('none');
    expect(parseFloat(mark.width), type).toBeGreaterThan(0);
    const shown = await input.screenshot();
    const sheet = await input.evaluateHandle((element) => {
      const rules = new CSSStyleSheet();
      rules.replaceSync(`#${CSS.escape(element.id)}::after { display: none !important; }`);
      document.adoptedStyleSheets.push(rules);
      return rules;
    });
    expect((await input.screenshot()).equals(shown), type).toBe(false);
    await sheet.evaluate((rules) => {
      rules.disabled = true;
    });
    expect((await input.screenshot()).equals(shown), type).toBe(true);
  }
  await page.keyboard.press('Tab');
  const ring = await focusedOutline(page);
  expect([ring?.outlineStyle, ring?.outlineWidth]).toEqual(['solid', '3px']);
  // The current page and the current step differ by more than a colour.
  await open(page, 'portal-shell', { params: { signedIn: '1' } });
  const weight = (selector: string) => one(page.locator(selector).first(), 'font-weight');
  expect(await weight('.rb-bar-nav a[aria-current="page"]')).not.toBe(
    await weight('.rb-bar-nav a:not([aria-current])'),
  );
  await open(page, 'horizontal-stepper', { params: { current: '2' } });
  const signs = async (step: Locator) => ({
    edge: await css(step, ['border-top-width', 'border-bottom-width']),
    line: await one(step.locator('.rb-hstep-name'), 'text-decoration-line'),
  });
  const step = await signs(page.locator('.rb-hstepper li[aria-current="step"]'));
  expect(step).toEqual({
    edge: { 'border-top-width': '3px', 'border-bottom-width': '3px' },
    line: 'underline',
  });
  const others = await page.locator('.rb-hstepper li:not([aria-current])').all();
  expect(others.length).toBeGreaterThan(1);
  for (const other of others) {
    expect((await signs(other)).edge['border-top-width']).toBe('1px');
  }
});

test('TC-R1-96-28 High contrast shows no gradient and no shadow', async ({ page }) => {
  test.setTimeout(120_000);
  for (const viewport of [V1366, V375]) {
    await page.setViewportSize(viewport);
    for (const name of Object.keys(fixtures)) {
      await open(page, name, {
        theme: 'contrast',
        params: name === 'portal-shell' ? { signedIn: '1' } : {},
      });
      const found = await page.locator('body *').evaluateAll((elements) => {
        const problems: string[] = [];
        // As before R1-96: the arrow of a list, and the marks of the 2 steppers and the stages.
        // In the menu mode also the marigold bar of the current link.
        const kept =
          '.rb-select, .rb-stepper *, .rb-stepper, .rb-stage, .rb-stage *, .rb-stages, .rb-stitch, .rb-vsteps *' +
          (window.innerWidth < 1024 ? ', .rb-bar-nav a[aria-current]' : '');
        for (const element of elements) {
          if (element.matches(kept)) continue;
          for (const pseudo of [undefined, '::before', '::after']) {
            const style = getComputedStyle(element, pseudo);
            if (
              style.backgroundImage.includes('gradient(') ||
              style.boxShadow !== 'none' ||
              style.textShadow !== 'none'
            ) {
              problems.push(
                `${element.tagName}.${element.getAttribute('class') ?? ''} ${pseudo ?? ''}`,
              );
            }
          }
        }
        return [...new Set(problems)];
      });
      expect(found, `${name} ${String(viewport.width)}`).toEqual([]);
    }
  }
  await page.setViewportSize(V1366);
  await open(page, 'buttons', { theme: 'contrast' });
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  const button = page.locator('button.rb-btn-primary').first();
  await expect(button).toHaveCSS('background-color', 'rgb(255, 210, 63)');
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 0)');
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveCSS('outline-color', 'rgb(0, 229, 255)');
  // A list still has its arrow: 2 white triangles of 6 px on the black ground.
  await open(page, 'layout-a', { theme: 'contrast' });
  const list = page.locator('.rb-fieldgrid select').first();
  const arrow = await css(list, ['background-image', 'background-size', 'background-color']);
  expect(stops(arrow['background-image']).filter((colour) => colour === WHITE).length).toBe(2);
  expect(arrow['background-size']).toBe('6px 6px');
  expect(arrow['background-color']).toBe('rgb(0, 0, 0)');
});

test('TC-R1-96-29 a colour is not the only sign of a state', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const theme of LOOKS) {
    await open(page, 'portal-shell', { theme, params: { signedIn: '1' } });
    const other = page.locator('.rb-bar-nav a:not([aria-current])').first();
    const current = page.locator('.rb-bar-nav a[aria-current="page"]');
    expect(await one(current, 'font-weight'), theme).toBe('700');
    expect(await one(other, 'font-weight'), theme).not.toBe('700');
    // A pressed display button has an edge that the others do not have.
    const pressed = page.locator('.rb-bar-set button[aria-pressed="true"]').first();
    const free = page.locator('.rb-bar-set button[aria-pressed="false"]').first();
    expect(await one(pressed, 'border-top-color'), theme).toBe(
      await token(page, '--on-brand-deep'),
    );
    expect(await one(free, 'border-top-color'), theme).not.toBe(
      await token(page, '--on-brand-deep'),
    );
    // The pressed display button also has heavier text.
    expect(await one(pressed, 'font-weight'), theme).toBe('700');
    expect(await one(free, 'font-weight'), theme).toBe('600');
    // A selected choice has a filled mark; a choice that is not selected has an empty one.
    await open(page, 'choice-group', { theme });
    await page.locator('.rb-choice input').first().check();
    const selected = page.locator('.rb-choice:has(input:checked) input').first();
    const empty = page.locator('.rb-choice:has(input:not(:checked)) input').first();
    const mark = async (input: Locator) => css(input, ['border-top-width', 'background-image']);
    expect(await mark(selected), theme).not.toEqual(await mark(empty));
    // A box with an error has a message with a sign, and a thicker edge than the other boxes.
    await open(page, 'field-types', { theme });
    const wrong = page.locator('.rb-field-error').first();
    await expect(wrong.locator('.rb-error-msg svg'), theme).toHaveCount(1);
    const width = (part: Locator) => one(part, 'border-top-width');
    const plain = page.locator('.rb-field:not(.rb-field-error) .rb-input:enabled').first();
    expect(await width(wrong.locator('.rb-input, .rb-select').first()), theme).not.toBe(
      await width(plain),
    );
    // The current step has `aria-current` and each step has the text of its state.
    await open(page, 'horizontal-stepper', { theme, params: { current: '2' } });
    const step = page.locator('li[aria-current="step"] .rb-hstep-state');
    const next = page.locator('li[data-state]:not([aria-current]) .rb-hstep-state').last();
    await expect(step, theme).toBeVisible();
    await expect(next, theme).toBeVisible();
    expect(await step.textContent(), theme).not.toBe(await next.textContent());
    // A disabled button has a dashed edge.
    await open(page, 'buttons', { theme });
    const off = page.locator('.rb-btn:disabled').first();
    const on = page.locator('.rb-btn:enabled').first();
    expect(await one(off, 'border-top-style'), theme).toBe('dashed');
    expect(await one(on, 'border-top-style'), theme).toBe('solid');
    await open(page, 'file-upload', { theme, params: { state: 'error' } });
    await expect(page.locator('.rb-upload .rb-error-msg svg'), theme).toHaveCount(1);
    await open(page, 'file-upload', { theme, params: { state: 'done' } });
    await expect(page.locator('.rb-upload svg').first(), theme).toBeVisible();
  }
});

test('TC-R1-96-32 the size of a button and a field follows the text size', async ({ page }) => {
  await page.setViewportSize(V1366);
  for (const lang of ['en', 'bn'] as const) {
    for (const [size, height] of [
      ['90', 34.2],
      ['100', 38],
      ['120', 45.6],
    ] as const) {
      await open(page, 'layout-a', { size, lang });
      const main = page.getByRole('main');
      for (const selector of ['.rb-input:not([readonly])', 'select', '.rb-btn-primary']) {
        const control = main.locator(selector).first();
        expect((await boxOf(control)).height, `${size} ${selector}`).toBeCloseTo(height, 0);
        const cut = await control.evaluate((e) => e.scrollHeight - e.clientHeight);
        expect(cut, `${lang} ${size} ${selector}`).toBeLessThanOrEqual(0);
      }
    }
  }
});

test('TC-R1-96-33 each header control is 28 x 28 px or more', async ({ page }) => {
  for (const width of [1366, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    for (const lang of ['en', 'bn'] as const) {
      for (const size of ['90', '100', '120'] as const) {
        const label = `${String(width)} ${lang} ${size}`;
        await open(page, 'portal-shell', { lang, size, params: { signedIn: '1' } });
        // After the hydration: before it, the panel is open and the Menu button is not there.
        await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
        const menu = page.locator('.rb-menu-btn');
        if (await menu.isVisible()) await menu.click();
        const controls = await page
          .locator('.rb-bar button[name="size"], .rb-bar button[name="theme"], .rb-bar a[lang]')
          .all();
        expect(controls, label).toHaveLength(8);
        const boxes = await Promise.all(controls.map(boxOf));
        for (const [index, a] of boxes.entries()) {
          expect(Math.min(a.width, a.height), label).toBeGreaterThanOrEqual(28);
          for (const b of boxes.slice(index + 1)) {
            const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
            const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
            expect(x > 0.5 && y > 0.5, label).toBe(false);
          }
        }
      }
    }
  }
});

test('TC-R1-96-35 the header has a navy row and an orange menu bar', async ({ page }) => {
  await page.setViewportSize(V1366);
  await still(page);
  for (const theme of LOOKS) {
    for (const lang of ['en', 'bn'] as const) {
      const label = `${theme} ${lang}`;
      await open(page, 'portal-shell', { theme, lang, params: { signedIn: '1' } });
      expect(await bgOf(page.locator('.rb-brand')), label).toBe(NAVY[theme]);
      expect(await bgOf(page.locator('.rb-logo')), label).toBe(WHITE);
      // The menu bar: the orange gradient, 38 px high, at the lower edge; no picture of a wave.
      const paint = await css(page.locator('.rb-bar'), [
        'background-image',
        'background-size',
        'background-position',
        'background-repeat',
      ]);
      expect(paint['background-image'], label).toMatch(/^linear-gradient\(/);
      expect(paint['background-image'], label).not.toContain('url(');
      expect(stops(paint['background-image']), label).toEqual(ORANGE_ENDS);
      // The first layer is the bar; the navy ground is under it.
      expect(paint['background-size'].split(', ')[0], label).toBe('100% 38px');
      expect(paint['background-position'].split(', ')[0], label).toBe('0% 100%');
      expect(paint['background-repeat'].split(', ')[0], label).toBe('no-repeat');
      await expect(page.locator('.rb-wave'), label).toHaveCount(0);
      const links = page.locator('.rb-bar-nav a');
      await expect(links, label).toHaveCount(6);
      const current = page.locator('.rb-bar-nav a[aria-current="page"]');
      expect(await css(current, ['background-color', 'color', 'font-weight']), label).toEqual({
        'background-color': await token(page, '--surface'),
        color: await token(page, '--primary-text'),
        'font-weight': '700',
      });
      const [tab, bar] = [await boxOf(current), await boxOf(page.locator('.rb-bar'))];
      expect(tab.y + tab.height, label).toBeCloseTo(bar.y + bar.height, 0);
      const other = page.locator('.rb-bar-nav a:not([aria-current])').first();
      expect(await one(other, 'color'), label).toBe(WHITE);
      await other.hover();
      expect(await one(other, 'background-color'), label).toBe(DEEP);
      expect(await one(other, 'color'), label).toBe(WHITE);
    }
    await open(page, 'portal-shell', { theme });
    await expect(page.locator('.rb-bar').getByRole('link', { name: 'Log in' })).toBeVisible();
    const signUp = page.locator('.rb-bar').getByRole('link', { name: 'Sign up' });
    await expect(signUp).toBeVisible();
    const ends = stops(await one(signUp, 'background-image'));
    expect(ends, theme).toHaveLength(2);
    for (const end of ends) {
      expect(contrastRatio(await one(signUp, 'color'), end), theme).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('TC-R1-96-36 the header fits from 1024 px with the longest name', async ({ page }) => {
  test.setTimeout(90_000);
  for (const width of [1024, 1366, 1600]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [lang, name, text] of [
      ['en', 'long', LONG],
      ['bn', 'long-bn', LONG_BN],
    ] as const) {
      for (const size of ['90', '100', '120'] as const) {
        const label = `${String(width)} ${lang} ${size}`;
        await open(page, 'portal-shell', { lang, size, params: { signedIn: '1', name } });
        const menu = page.locator('.rb-menu-btn');
        if (size !== '120') {
          await expect(menu, label).toBeHidden();
          const tops = await page
            .locator('.rb-bar-nav a')
            .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().bottom));
          expect(tops, label).toHaveLength(6);
          expect(Math.max(...tops) - Math.min(...tops), label).toBeLessThanOrEqual(1);
        }
        const user = page.locator('.rb-header-user-name').first();
        await expect(user, label).toHaveText(text);
        await expect(user, label).toHaveAttribute('title', text);
        const state = await page.evaluate(() => {
          const boxes = Array.from(
            document.querySelectorAll('.rb-brand, .rb-bar-set, .rb-bar-user, .rb-bar-account'),
          )
            .map((element) => element.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .sort((a, b) => a.left - b.left);
          const logOut = document.querySelector('.rb-bar-account a');
          const box = logOut?.getBoundingClientRect();
          const hit =
            box === undefined
              ? null
              : document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return {
            overlap: boxes.some((b, i) => i > 0 && b.left < (boxes[i - 1]?.right ?? 0) - 0.5),
            outside: boxes.some((b) => b.right > document.documentElement.clientWidth + 0.5),
            scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            reached: hit !== null && logOut?.contains(hit) === true,
          };
        });
        expect(state, label).toEqual({ overlap: false, outside: false, scroll: 0, reached: true });
      }
    }
  }
});

test('TC-R1-96-40 the header cuts no vowel sign of a Bengali name', async ({ page }) => {
  for (const width of [1366, 1024, 375]) {
    await page.setViewportSize({ width, height: 800 });
    for (const size of ['90', '100', '120'] as const) {
      await open(page, 'portal-shell', {
        lang: 'bn',
        size,
        params: { signedIn: '1', name: 'long-bn' },
      });
      await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
      const menu = page.locator('.rb-menu-btn');
      if (await menu.isVisible()) await menu.click();
      const user = page.locator('.rb-header-user-name').first();
      await expect(user).toBeVisible();
      for (const name of ['অনন্যা মণ্ডল', 'কুন্তলা দৃষ্টি র্কী', LONG_BN]) {
        const label = `${String(width)} ${size} ${name.slice(0, 12)}`;
        // The ink of the text (canvas) is inside the box that cuts it.
        const over = await user.evaluate((element, text) => {
          element.textContent = text;
          const style = getComputedStyle(element);
          const context = document.createElement('canvas').getContext('2d');
          if (context === null) throw new Error('no canvas');
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const ink = context.measureText(text);
          const line = parseFloat(style.lineHeight);
          const base =
            (line - ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2 +
            ink.fontBoundingBoxAscent;
          return {
            cuts: style.overflowY !== 'visible',
            top: ink.actualBoundingBoxAscent - base,
            bottom: base + ink.actualBoundingBoxDescent - line,
            box: element.scrollHeight - element.clientHeight,
          };
        }, name);
        expect(over.box, label).toBeLessThanOrEqual(0);
        if (!over.cuts) continue;
        expect(over.top, label).toBeLessThanOrEqual(0.5);
        expect(over.bottom, label).toBeLessThanOrEqual(0.5);
      }
    }
  }
});

test('TC-R1-96-37 the menu mode below 1024 px has an orange edge and works with no JavaScript', async ({
  page,
  browser,
  baseURL,
}) => {
  await still(page);
  for (const lang of ['en', 'bn'] as const) {
    for (const width of [1023, 768, 375, 320]) {
      const label = `${lang} ${String(width)}`;
      await page.setViewportSize({ width, height: 667 });
      await open(page, 'portal-shell', { lang, params: { signedIn: '1', name: 'long' } });
      const menu = page.locator('.rb-menu-btn');
      await expect(menu, label).toHaveAttribute('aria-expanded', 'false');
      const links = page.locator('.rb-bar-nav a');
      for (const link of await links.all()) await expect(link, label).toBeHidden();
      const edge = await css(page.locator('.rb-bar'), [
        'border-bottom-style',
        'border-bottom-width',
        'border-bottom-color',
      ]);
      expect(Object.values(edge), label).toEqual(['solid', '5px', ORANGE]);
      if (width === 375) {
        expect((await boxOf(page.locator('main'))).y, label).toBeLessThanOrEqual(88);
      }
      await menu.click();
      for (const link of await links.all()) await expect(link, label).toBeVisible();
      for (const control of await page
        .locator('.rb-bar button[name="size"], .rb-bar button[name="theme"], .rb-bar a[lang]')
        .all()) {
        await expect(control, label).toBeVisible();
      }
      await expect(page.locator('.rb-header-user-name').first(), label).toHaveText(LONG);
      const current = page.locator('.rb-bar-nav a[aria-current="page"]');
      expect(await css(current, ['background-color', 'font-weight']), label).toEqual({
        'background-color': WHITE,
        'font-weight': '700',
      });
      expect(await page.evaluate(findReflowProblems, width), label).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(menu, label).toHaveAttribute('aria-expanded', 'false');
      await expect(menu, label).toBeFocused();
      await expect(menu, label).toHaveCSS('outline-color', WHITE);
    }
  }
  await page.setViewportSize(V1024);
  await open(page, 'portal-shell', { params: { signedIn: '1' } });
  await expect(page.locator('.rb-menu-btn')).toBeHidden();

  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: V375,
    ...(baseURL === undefined ? {} : { baseURL }),
  });
  const plain = await context.newPage();
  await plain.goto('/portal-shell?signedIn=1');
  for (const link of await plain.locator('.rb-bar-nav a').all()) await expect(link).toBeVisible();
  await expect(plain.locator('.rb-menu-btn')).toBeHidden();
  await context.close();
});

/** The footer height at 1366 px on `main` before R1-96 (commit 01810dee). */
const FOOTER_BEFORE = { en: 141, bn: 157 } as const;

test('TC-R1-96-38 the footer is navy, has its 12 links and is not higher than before', async ({
  page,
}) => {
  for (const theme of LOOKS) {
    for (const lang of ['en', 'bn'] as const) {
      const label = `${theme} ${lang}`;
      await page.setViewportSize(V1366);
      await open(page, 'portal-footer', { theme, lang });
      const footer = page.locator('.rb-footer');
      expect(await one(footer, 'background-color'), label).toBe(NAVY[theme]);
      await expect(footer.locator('a'), label).toHaveCount(12);
      for (const link of await footer.locator('a').all()) {
        const ratio = contrastRatio(await one(link, 'color'), NAVY[theme]);
        expect(ratio, label).toBeGreaterThanOrEqual(4.5);
      }
      expect((await boxOf(footer)).height, label).toBeLessThanOrEqual(FOOTER_BEFORE[lang]);
      await footer.locator('a').first().focus();
      expect(await one(footer.locator('a').first(), 'outline-color'), label).toBe(WHITE);
      await page.setViewportSize(V320);
      await open(page, 'portal-footer', { theme, lang, size: '120', params: { helpline: 'long' } });
      expect(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
    }
  }
});

test('TC-R1-96-39 the console frame has its dark bars and no wave band', async ({ page }) => {
  for (const theme of LOOKS) {
    await page.setViewportSize({ width: 1280, height: 768 });
    await open(page, 'console-shell', { theme });
    const head = page.locator('.rb-console-head');
    expect(await css(head, ['background-image', 'padding-bottom'])).toEqual({
      'background-image': 'none',
      'padding-bottom': '0px',
    });
    for (const [part, colour] of [
      ['.rb-console-head', GRAPHITE[theme]],
      ['.rb-footer', GRAPHITE[theme]],
      ['.rb-console-groups', GREEN],
    ] as const) {
      const bar = page.locator(part);
      expect(await bgOf(bar), `${theme} ${part}`).toBe(colour);
      const text = bar.locator('a, span').last();
      const ratio = contrastRatio(await one(text, 'color'), colour);
      expect(ratio, `${theme} ${part}`).toBeGreaterThanOrEqual(4.5);
    }
    // The current link has an edge and a heavy text, not only a colour.
    const nav = page.getByRole('navigation', { name: 'Console' });
    const current = nav.locator('a[aria-current="page"]');
    const other = nav.locator('a:not([aria-current])').first();
    const look = ['font-weight', 'border-top-color'];
    expect(await css(current, look), theme).toEqual({
      'font-weight': '600',
      'border-top-color': await token(page, '--line'),
    });
    expect(await css(other, look), theme).toEqual({
      'font-weight': '400',
      'border-top-color': 'rgba(0, 0, 0, 0)',
    });
  }
});

for (const theme of ['light', 'dark', 'contrast'] as const) {
  test(`TC-R1-96-41 axe and the focus ring on each ground in ${theme}`, async ({ page }) => {
    test.setTimeout(240_000);
    for (const viewport of [V1366, V375]) {
      await page.setViewportSize(viewport);
      for (const name of [
        'layout-a',
        'portal-shell',
        'portal-footer',
        'console-shell',
        'form-fields',
        'buttons',
      ]) {
        const label = `${name} ${String(viewport.width)}`;
        await open(page, name, {
          theme,
          params: name === 'portal-shell' ? { signedIn: '1' } : {},
        });
        const axe = await runAxe(page);
        expect(
          axe.violations.map((violation) => violation.id),
          label,
        ).toEqual([]);
        const onPage = await token(page, '--focus-ring');
        const inverse = await token(page, '--focus-ring-inverse');
        if (theme !== 'contrast') {
          const own = name === 'console-shell' ? CONSOLE_RING : RING;
          expect([onPage, inverse]).toEqual([own[theme], WHITE]);
        }
        const seen = new Set<string>();
        for (let i = 0; i < 80; i += 1) {
          await page.keyboard.press('Tab');
          const ring = await focusedOutline(page);
          // The end of the page. Links of the frame can have the same name: they do not stop the
          // loop.
          if (ring === null) break;
          seen.add(ring.name);
          expect([ring.outlineStyle, ring.outlineWidth], ring.name).toEqual(['solid', '3px']);
          const onNavy = await page.evaluate(() => {
            const element = document.activeElement;
            const frame =
              element?.closest(
                '.rb-footer, .rb-utility, .rb-portal .rb-banner, .rb-console-head, .rb-console-groups',
              ) ?? null;
            // The current tab of the menu has the ground of the page.
            const tab = element?.closest('.rb-bar-nav') != null;
            return frame !== null && !(tab && element.getAttribute('aria-current') === 'page');
          });
          expect(ring.outlineColor, `${label} ${ring.name}`).toBe(onNavy ? inverse : onPage);
          const ground =
            ring.outlineOffset === '-3px' && name !== 'console-shell'
              ? await bgOf(page.locator(':focus'))
              : ring.ground;
          const ratio = contrastRatio(ring.outlineColor, ground);
          expect(ratio, `${label} ${ring.name} on ${ground}`).toBeGreaterThanOrEqual(3);
        }
        expect(seen.size, label).toBeGreaterThan(3);
      }
    }
  });
}

test('TC-R1-96-12 (forced size) the arrow block stays inside a narrow list at 768 px', async ({
  page,
}) => {
  await page.setViewportSize(V768);
  await open(page, 'layout-a');
  const list = page.locator('.rb-fieldgrid select').first();
  const { width } = await boxOf(list);
  expect(parseFloat(await one(list, 'padding-right'))).toBeLessThan(width / 2);
  await page.setViewportSize(V1280);
  expect(await page.evaluate(findReflowProblems, 1280)).toEqual([]);
});

test('TC-R1-96-24 (current and completed) the tick of a completed step that is open is visible', async ({
  page,
}) => {
  for (const theme of ['light', 'dark'] as const) {
    await open(page, 'horizontal-stepper', { theme });
    const current = page.locator('.rb-hstepper-list > li[aria-current="step"]');
    // The state of step 1 when a candidate opens it again: the step is current and completed.
    await current.evaluate((element) => {
      element.setAttribute('data-state', 'completed');
    });
    const mark = await current.locator('.rb-hstep-mark').evaluate((element) => ({
      color: getComputedStyle(element).color,
      ground: getComputedStyle(element).backgroundColor,
    }));
    expect(mark.color, theme).toBe('rgb(255, 255, 255)');
    expect(mark.ground, theme).toBe('rgba(0, 0, 0, 0)');
  }
});

test('TC-R1-96-24 the cross of a failed stage has 3:1 in each theme', async ({ page }) => {
  for (const theme of ['light', 'dark', 'contrast'] as const) {
    await open(page, 'recruitment-stages', { theme });
    const dot = page.locator('.rb-stage-dot').first();
    await dot.evaluate((element) => {
      element.closest('.rb-stage')?.setAttribute('data-state', 'failed');
    });
    const ratio = contrastRatio(await one(dot, 'color'), await one(dot, 'background-color'));
    expect(ratio, theme).toBeGreaterThanOrEqual(3);
  }
});
