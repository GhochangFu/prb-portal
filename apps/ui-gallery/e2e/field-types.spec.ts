// R1-96: the icon, the states and the show-password button of a text box (owner decision 7 of
// 2026-12-22), measured in a real Chromium.
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { bgOf, focusedOutline, open, runAxe, THEMES } from './helpers.js';

test.describe.configure({ mode: 'parallel' });

const FIXTURE = 'field-types';
const WIDTHS = [1366, 768, 375, 320] as const;

function style(locator: Locator, name: string): Promise<string> {
  return locator.evaluate((element, key) => getComputedStyle(element).getPropertyValue(key), name);
}

/** For each decorated box: does a part cover the text area of the box? */
async function covered(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    for (const input of document.querySelectorAll<HTMLInputElement>('.rb-ctl > .rb-input')) {
      const box = input.getBoundingClientRect();
      const computed = getComputedStyle(input);
      const left =
        box.left + parseFloat(computed.borderLeftWidth) + parseFloat(computed.paddingLeft);
      const right =
        box.right - parseFloat(computed.borderRightWidth) - parseFloat(computed.paddingRight);
      if (right - left < 20) problems.push(`${input.id}: text area ${String(right - left)}`);
      const parent = input.parentElement;
      const lead = parent?.querySelector('.rb-ctl-icon svg')?.getBoundingClientRect();
      const trail = parent?.querySelector('.rb-ctl-mark svg, .rb-eye')?.getBoundingClientRect();
      if (lead !== undefined && (lead.right > left || lead.left < box.left))
        problems.push(`${input.id}: icon ${String(lead.right)} > ${String(left)}`);
      if (trail !== undefined && (trail.left < right || trail.right > box.right))
        problems.push(`${input.id}: end part ${String(trail.left)} < ${String(right)}`);
      if (lead !== undefined && (lead.top < box.top || lead.bottom > box.bottom))
        problems.push(`${input.id}: icon above or below the box`);
    }
    return problems;
  });
}

test('TC-R1-96-46 each state has an edge, a sign and a text', async ({ page }) => {
  for (const theme of THEMES) {
    await open(page, FIXTURE, { theme });
    const edge = async (id: string) => ({
      line: await style(page.locator(id), 'border-top-style'),
      width: await style(page.locator(id), 'border-top-width'),
      color: await style(page.locator(id), 'border-top-color'),
    });
    const normal = await edge('#ft-normal');
    const ok = await edge('#ft-ok');
    const error = await edge('#ft-error');
    const locked = await edge('#ft-locked');
    expect(ok.color, theme).not.toBe(normal.color);
    expect(error.color, theme).not.toBe(normal.color);
    expect(error.width, theme).toBe('2px');
    if (theme !== 'contrast') expect(locked.line, theme).toBe('dashed');
    const ground = await bgOf(page.locator('.rb-form'));
    for (const [name, state] of Object.entries({ normal, ok, error, locked })) {
      const inside = await bgOf(page.locator(`#ft-${name}`));
      for (const other of [ground, inside])
        expect(contrastRatio(state.color, other), `${theme} ${name}`).toBeGreaterThanOrEqual(3);
      const icon = page.locator(`.rb-ctl:has(> #ft-${name}) > .rb-ctl-icon`);
      const color = await style(icon, 'color');
      expect(contrastRatio(color, inside), `${theme} ${name} icon`).toBeGreaterThanOrEqual(3);
    }
    const text = page.locator('#ft-ok-success');
    await expect(text).toBeVisible();
    expect(contrastRatio(await style(text, 'color'), ground), theme).toBeGreaterThanOrEqual(4.5);
    await expect(page.locator('.rb-ctl:has(> #ft-ok) .rb-ctl-mark svg')).toBeVisible();
    await expect(page.locator('.rb-ctl:has(> #ft-locked) .rb-ctl-mark svg')).toBeVisible();
    await expect(page.locator('#ft-error-error svg')).toBeVisible();
  }
});

test('TC-R1-96-46 TC-R1-96-47 axe finds no problem, with the password shown too', async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const lang of ['en', 'bn'] as const)
    for (const theme of THEMES) {
      await open(page, FIXTURE, { lang, theme });
      await page.locator('.rb-eye').first().click();
      await expect(page.locator('#ft-password')).toHaveAttribute('type', 'text');
      expect((await runAxe(page)).violations, `${lang} ${theme}`).toEqual([]);
    }
});

for (const width of WIDTHS)
  test(`TC-R1-96-48 no icon and no button covers a value at ${String(width)} px`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    for (const lang of ['en', 'bn'] as const)
      for (const size of ['90', '100', '120'] as const) {
        await open(page, FIXTURE, { lang, size });
        const where = `${lang} ${size}`;
        await expect(page.locator('.rb-eye').first()).toBeVisible();
        expect(await covered(page), where).toEqual([]);
        expect(await page.evaluate(findReflowProblems, width), where).toEqual([]);
        const eye = await page.locator('.rb-eye').first().boundingBox();
        const least = width < 768 ? 44 : 28;
        expect(eye?.width ?? 0, where).toBeGreaterThanOrEqual(least);
        expect(eye?.height ?? 0, where).toBeGreaterThanOrEqual(least);
      }
  });

test('TC-R1-96-48 the keyboard reaches the eye button directly after its box', async ({ page }) => {
  await open(page, FIXTURE);
  const eye = page.locator('.rb-eye').first();
  await expect(eye).toBeVisible();
  await page.locator('#ft-password').focus();
  await page.keyboard.press('Tab');
  await expect(eye).toBeFocused();
  expect(await focusedOutline(page)).toMatchObject({
    outlineWidth: '3px',
    outlineStyle: 'solid',
  });
  await page.keyboard.press('Enter');
  await expect(eye).toHaveText('Hide password');
  await expect(eye).toBeFocused();
  await expect(page.locator('#ft-password')).toHaveAttribute('type', 'text');
  await page.keyboard.press('Space');
  await expect(page.locator('#ft-password')).toHaveAttribute('type', 'password');
});

test('TC-R1-96-48 the date boxes of an application form show their digits at 320 px with A+', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  for (const size of ['100', '120'] as const) {
    await open(page, FIXTURE, { size });
    const cut = await page.evaluate(() => {
      // The scope of the application form: the portal root and a compact grid in a step card.
      const parts = document.querySelector('.rb-dob');
      const parent = parts?.parentElement;
      if (parts === null || parent === null || parent === undefined) return ['no date field'];
      document.querySelector('.rb-root')?.classList.add('rb-portal');
      parent.classList.add('rb-compact');
      parent.style.width = '250px';
      const problems: string[] = [];
      const canvas = document.createElement('canvas').getContext('2d');
      const inputs = [...parts.querySelectorAll('input')];
      const top = inputs[0]?.getBoundingClientRect().top;
      for (const [index, input] of inputs.entries()) {
        const computed = getComputedStyle(input);
        if (canvas === null) return ['no canvas'];
        canvas.font = computed.font;
        const need = canvas.measureText(index === 2 ? '2003' : '28').width;
        const edges = [
          'paddingLeft',
          'paddingRight',
          'borderLeftWidth',
          'borderRightWidth',
        ] as const;
        const room = edges.reduce(
          (width, edge) => width - parseFloat(computed[edge]),
          input.getBoundingClientRect().width,
        );
        if (room < need) problems.push(`${input.id}: ${String(room)} < ${String(need)}`);
        if (input.getBoundingClientRect().top !== top) problems.push(`${input.id}: other line`);
      }
      const last = inputs.at(-1)?.getBoundingClientRect().right ?? 0;
      if (last > parent.getBoundingClientRect().right + 0.5) problems.push('out of the card');
      return problems;
    });
    expect(cut, size).toEqual([]);
  }
});
