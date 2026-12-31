// The components of @prb/ui in a real Chromium (Task 9 of R1-38): fonts, phone header, modal,
// console shell, reduced motion, target sizes and the recipe corrections.
import { expect, type Page, test } from '@playwright/test';
import { open, THEMES, V1280, V320, V390 } from './helpers.js';

/** The font files of the package, by the start of the family name in the file. */
const FAMILIES = ['Public Sans', 'Noto Sans Bengali', 'JetBrains Mono'] as const;

/**
 * The platform fonts of a node (Chrome DevTools Protocol `CSS.getPlatformFontsForNode`): the
 * family of the package for each font file, with the number of glyphs. The name table of a file
 * can add the style (`Public Sans Thin`, `JetBrains Mono Medium`).
 */
async function platformFonts(page: Page, selector: string): Promise<Record<string, number>> {
  const client = await page.context().newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  const { root } = await client.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  expect(nodeId, selector).toBeGreaterThan(0);
  const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
  await client.detach();
  const glyphs: Record<string, number> = {};
  for (const font of fonts) {
    const family = FAMILIES.find((name) => font.familyName.startsWith(name)) ?? font.familyName;
    glyphs[family] = (glyphs[family] ?? 0) + font.glyphCount;
  }
  return glyphs;
}

test('TC-R1-38-10 the Bengali texts use only Noto Sans Bengali, from the origin of the gallery', async ({
  page,
  baseURL,
}) => {
  const fontResponses: { url: string; status: number }[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'font') {
      fontResponses.push({ url: response.url(), status: response.status() });
    }
  });
  await page.setViewportSize(V1280);
  await open(page, 'fonts-sample', { lang: 'bn' });

  // Each Bengali character is drawn with Noto Sans Bengali. The Bengali files have no space
  // (U+0020 is not in their unicode-range), so the next font of the stack, Public Sans, draws
  // only the spaces: its glyph count is the number of spaces.
  for (const id of ['name-bn', 'conjunct', 'money-bn', 'label-bn']) {
    const text = (await page.getByTestId(id).textContent()) ?? '';
    const spaces = text.split(' ').length - 1;
    const glyphs = await platformFonts(page, `[data-testid="${id}"]`);
    const expected: Record<string, number> = {
      'Noto Sans Bengali': glyphs['Noto Sans Bengali'] ?? 0,
    };
    if (spaces > 0) expected['Public Sans'] = spaces;
    expect(glyphs, id).toEqual(expected);
    expect(glyphs['Noto Sans Bengali'], id).toBeGreaterThan(0);
  }
  await expect(page.getByTestId('money-bn')).toHaveText('₹১৭০');
  expect(Object.keys(await platformFonts(page, '[data-testid="name-mixed"]')).sort()).toEqual([
    'Noto Sans Bengali',
    'Public Sans',
  ]);
  expect(Object.keys(await platformFonts(page, '[data-testid="identifier"] .rb-id'))).toEqual([
    'JetBrains Mono',
  ]);
  await expect(page.getByTestId('label-bn')).toHaveCSS('font-weight', '700');

  expect(fontResponses.length).toBeGreaterThan(0);
  for (const response of fontResponses) {
    expect(new URL(response.url).origin, response.url).toBe(baseURL);
    expect(response.status, response.url).toBe(200);
  }
});

test('TC-R1-38-31 (b) the phone header hides the name and the registration number', async ({
  page,
}) => {
  await page.setViewportSize(V390);
  await open(page, 'portal-shell', { params: { signedIn: '1' } });
  await expect(page.getByText('Ananya Mondal')).toBeHidden();
  await expect(page.getByText('WBPRB25R0412887')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Log out' })).toBeVisible();
});

test('TC-R1-38-65 the session warning is a modal dialog that keeps and returns the focus', async ({
  page,
}) => {
  await page.setViewportSize(V1280);
  await open(page, 'modal');
  const opener = page.getByRole('button', { name: 'Show session warning' });
  const dialog = page.locator('dialog');

  // (1) Open: a modal dialog, named by its title, with the focus on the safe action.
  await opener.click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
  const titleId = await dialog.getAttribute('aria-labelledby');
  expect(titleId).toBeTruthy();
  await expect(page.locator(`[id="${titleId ?? ''}"]`)).toHaveText(
    'Your session ends in 2 minutes',
  );
  await expect(page.getByRole('button', { name: 'Stay logged in' })).toBeFocused();

  // (2) The focus stays inside the dialog: the page behind it is inert. After the last control
  // Chromium moves the focus to its own window controls (the document has no focus: body), then
  // back to the first control of the dialog.
  const places: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    places.push(
      await page.evaluate(() => {
        const element = document.activeElement;
        if (element === null || element === document.body) return 'browser';
        return document.querySelector('dialog')?.contains(element) === true ? 'dialog' : 'page';
      }),
    );
  }
  expect(places, places.join(', ')).not.toContain('page');
  expect(places.filter((place) => place === 'dialog').length).toBeGreaterThanOrEqual(3);
  await expect(dialog).toBeVisible();

  // (3) Escape closes it through `open`, and the focus returns to the opener.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await dialog.evaluate((element) => (element as HTMLDialogElement).open)).toBe(false);
  await expect(opener).toBeFocused();

  // (4) The close button.
  await opener.click();
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole('button', { name: 'Close' });
  await expect(close).toHaveAttribute('aria-label', 'Close');
  await expect(dialog).not.toContainText(/withdraw/i);
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('TC-R1-38-71 the side menu is full, small or behind Menu by the width of the screen', async ({
  page,
}) => {
  const side = page.locator('.rb-console-side');
  const nav = page.getByRole('navigation', { name: 'Console' });
  const menu = page.getByRole('button', { name: 'Menu', exact: true });

  // R1-161, owner answer Q3.
  for (const [width, size] of [
    [1280, 240],
    [1200, 240],
    [1199, 64],
    [768, 64],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, 'console-shell');
    await expect(nav, String(width)).toBeVisible();
    expect((await side.boundingBox())?.width, String(width)).toBe(size);
    await expect(menu, String(width)).toBeHidden();
  }

  await page.setViewportSize({ width: 767, height: 800 });
  await open(page, 'console-shell');
  await expect(side).toBeHidden();
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  // The drive switch has its own row with the full width.
  const drive = await page.locator('.rb-console-drive').boundingBox();
  const content = await page.locator('.rb-console-drive').evaluate((element) => {
    const row = element.parentElement as HTMLElement;
    const style = getComputedStyle(row);
    return row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  expect(Math.abs((drive?.width ?? 0) - content)).toBeLessThanOrEqual(1);

  await menu.click();
  const links = nav.getByRole('link');
  // R1-68: + Held applications; R1-105: + 2 of the contact changes; R1-107: + Master data; R1-114: + Messages
  await expect(links).toHaveCount(14);
  for (const link of await links.all()) await expect(link).toBeVisible();
  const close = page.getByRole('button', { name: 'Close the menu' });
  await expect(close).toBeFocused();
  // The page behind the drawer does not take the focus.
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const out = await page.evaluate(
      () => document.activeElement?.closest('header, main, footer, .rb-console-groups') != null,
    );
    expect(out, `Tab ${String(i + 1)}`).toBe(false);
  }
  await page.keyboard.press('Escape');
  await expect(side).toBeHidden();
  await expect(menu).toBeFocused();
});

test('TC-R1-161-10 the small menu shows the name of an icon for the pointer and the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page, 'console-shell');
  const link = page.getByRole('link', { name: 'Audit log' });
  const name = link.locator('span');
  const shown = async (): Promise<boolean> => ((await name.boundingBox())?.width ?? 0) > 20;
  expect(await shown()).toBe(false);
  await link.hover();
  await expect.poll(shown).toBe(true);
  // The name is on the screen and nothing covers it.
  const box = await name.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1024);
  const top = await name.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === element;
  });
  expect(top).toBe(true);
  // WCAG 1.4.13: Escape hides it, and the pointer can go on it.
  await page.keyboard.press('Escape');
  await expect.poll(shown).toBe(false);
  await page.mouse.move(600, 400);
  await page.keyboard.press('Tab');
  for (let i = 0; i < 60 && !(await link.evaluate((e) => e === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
  }
  await expect.poll(shown).toBe(true);
});

test('TC-R1-38-79 reduced motion stops the spinner, the skeleton and the transitions', async ({
  page,
}) => {
  await page.setViewportSize(V1280);
  const read = () =>
    page.evaluate(() => ({
      spinner: getComputedStyle(document.querySelector('.rb-spinner') ?? document.body)
        .animationName,
      skeleton: getComputedStyle(document.querySelector('.rb-skeleton') ?? document.body)
        .animationName,
      button: Array.from(document.querySelectorAll('.rb-btn')).map(
        (element) => getComputedStyle(element).transitionDuration,
      ),
    }));

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'motion');
  expect(await page.locator('.rb-spinner').count()).toBeGreaterThan(0);
  const reduced = await read();
  expect(reduced.spinner).toBe('none');
  expect(reduced.skeleton).toBe('none');
  expect(reduced.button.length).toBeGreaterThan(1);
  for (const duration of reduced.button) {
    expect(
      duration.split(', ').every((part) => part === '0s'),
      duration,
    ).toBe(true);
  }

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, 'motion');
  const moving = await read();
  expect(moving.spinner).toBe('rb-spin');
  expect(moving.skeleton).toBe('rb-pulse');
  for (const duration of moving.button) {
    expect(
      duration.split(', ').every((part) => part === '0.15s'),
      duration,
    ).toBe(true);
  }
});

/** The boxes of the visible elements that match a selector. */
async function boxes(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((elements) =>
    elements
      .map((element) => {
        const box = element.getBoundingClientRect();
        const name = `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''} ${element.textContent.trim().slice(0, 30)}`;
        return { name, width: box.width, height: box.height, top: box.top };
      })
      .filter((box) => box.width > 1 && box.height > 1),
  );
}

test('TC-R1-38-80 the controls have the target sizes at 1280 px', async ({ page }) => {
  await page.setViewportSize(V1280);
  for (const fixture of ['form-fields', 'portal-shell', 'otp-input']) {
    await open(page, fixture, { size: '100' });
    for (const box of await boxes(page, '.rb-btn:not(.rb-btn-sm)')) {
      expect(box.height, `${fixture} ${box.name}`).toBeGreaterThanOrEqual(48);
    }
    for (const box of await boxes(page, '.rb-btn-sm')) {
      expect(box.height, `${fixture} ${box.name}`).toBeGreaterThanOrEqual(40);
    }
    for (const box of await boxes(page, '.rb-input, .rb-select')) {
      expect(box.height, `${fixture} ${box.name}`).toBe(48);
    }
    for (const box of await boxes(page, 'input[type="radio"], input[type="checkbox"]')) {
      expect([box.width, box.height], `${fixture} ${box.name}`).toEqual([24, 24]);
    }
    for (const box of await boxes(page, '.rb-otp input')) {
      expect([box.width, box.height], `${fixture} ${box.name}`).toEqual([48, 56]);
    }
  }

  // The header bar of the shell (R1-58): each control 24 x 24 px or more (revamp §6.3). The skip
  // link shows on focus.
  await open(page, 'portal-shell', { size: '100' });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  const bar = await boxes(page, '.rb-bar a, .rb-bar button');
  expect(bar.length).toBeGreaterThanOrEqual(9);
  for (const box of bar) {
    expect(box.width, box.name).toBeGreaterThanOrEqual(24);
    expect(box.height, box.name).toBeGreaterThanOrEqual(24);
  }
});

test('TC-R1-38-80 the 6 OTP boxes stay on 1 line at 320 px', async ({ page }) => {
  await page.setViewportSize(V320);
  await open(page, 'otp-input', { size: '100' });
  const otp = await boxes(page, '.rb-otp input');
  expect(otp).toHaveLength(6);
  for (const box of otp) {
    expect(box.width, box.name).toBeGreaterThanOrEqual(24);
    expect(box.height, box.name).toBe(56);
  }
  expect(new Set(otp.map((box) => Math.round(box.top))).size).toBe(1);
});

test('TC-R1-38-81 the recipe corrections hold in the browser', async ({ page }) => {
  // The stage badge stretches no more in the grid row.
  await page.setViewportSize(V1280);
  await open(page, 'recruitment-stages');
  const stage = page.locator('.rb-stage').filter({ hasText: 'Preliminary written test' });
  const badge = await stage.locator('.rb-badge').boundingBox();
  const item = await stage.boundingBox();
  const title = await stage.locator('.rb-stage-title').boundingBox();
  await expect(stage.locator('.rb-badge')).toHaveText('Qualified');
  await expect(stage.locator('.rb-stage-meta')).toHaveCount(2);
  expect(badge?.height).toBeLessThanOrEqual(28);
  expect(item?.height).toBeGreaterThanOrEqual(60);
  expect(Math.abs((badge?.y ?? 0) - (title?.y ?? 99))).toBeLessThanOrEqual(4);

  // The modal close button with its focus ring stays inside the dialog at 320 px and 120 %.
  await page.setViewportSize(V320);
  await open(page, 'modal', { size: '120' });
  await page.getByRole('button', { name: 'Show session warning' }).click();
  const dialog = await page.locator('dialog').boundingBox();
  const close = await page.getByRole('button', { name: 'Close' }).boundingBox();
  expect(dialog).not.toBeNull();
  expect(close).not.toBeNull();
  if (dialog !== null && close !== null) {
    expect(close.x - 5).toBeGreaterThanOrEqual(dialog.x);
    expect(close.y - 5).toBeGreaterThanOrEqual(dialog.y);
    expect(close.x + close.width + 5).toBeLessThanOrEqual(dialog.x + dialog.width);
    expect(close.y + close.height + 5).toBeLessThanOrEqual(dialog.y + dialog.height);
  }

  // The OTP boxes with an error.
  await page.setViewportSize(V1280);
  await open(page, 'otp-input', { params: { error: '1' } });
  for (const box of await page.locator('.rb-otp input').all()) {
    await expect(box).toHaveCSS('border-color', 'rgb(176, 22, 58)');
    await expect(box).toHaveCSS('border-width', '2px');
  }

  // The upload uses a native progress element, no inline style.
  await open(page, 'file-upload', { params: { state: 'uploading' } });
  await expect(page.locator('progress')).toHaveCount(1);
  await expect(page.locator('main [style]')).toHaveCount(0);

  // The table that becomes a list on a phone keeps its table semantics.
  await page.setViewportSize(V390);
  await open(page, 'data-table-stack');
  const table = page.getByRole('table', { name: 'Admit cards' });
  await expect(table).toHaveCount(1);
  await expect(table.getByRole('columnheader')).toHaveCount(5);
  const cell = table.getByRole('cell', { name: 'Barrackpore Police Lines' });
  await expect(cell).toHaveCount(1);
  expect(await cell.evaluate((element) => getComputedStyle(element, '::before').content)).toBe(
    '"Venue: "',
  );
});

test('R1-96 header: no wave band; the console has a plain header, High contrast an edge', async ({
  page,
}) => {
  for (const viewport of [V1280, V390]) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      const label = `${theme} at ${String(viewport.width)} px`;
      await open(page, 'portal-shell', { theme, params: { signedIn: '1' } });
      await expect(page.locator('.rb-wave'), label).toHaveCount(0);

      await open(page, 'console-shell', { theme });
      const header = await page.locator('.rb-console-head').evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          image: style.backgroundImage,
          paddingBottom: style.paddingBottom,
          border: style.borderBottomWidth,
          shadow: style.boxShadow,
        };
      });
      expect(header, label).toEqual({
        image: 'none',
        paddingBottom: '0px',
        border: theme === 'contrast' ? '1px' : '0px',
        shadow: 'none',
      });
    }
  }
});
