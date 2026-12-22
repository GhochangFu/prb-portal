// The form-step frame in a real Chromium (Task 9 of R1-38): the 3, 2 and 1 column layouts
// (TC-R1-38-40) and the keyboard order (TC-R1-38-41).
import { expect, type Page, test } from '@playwright/test';
import { open, runAxe, V1100, V1280, V320, V390 } from './helpers.js';

async function box(page: Page, selector: string) {
  const result = await page.locator(selector).first().boundingBox();
  expect(result, selector).not.toBeNull();
  return result ?? { x: 0, y: 0, width: 0, height: 0 };
}

/** Presses Tab until the focus leaves the page content; each focused element must be visible. */
async function tabThrough(page: Page, label: string): Promise<string[]> {
  const names: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    if ((await focused.count()) === 0) break;
    const name = await focused.evaluate((element) =>
      (element.getAttribute('aria-label') ?? element.textContent).trim(),
    );
    if (names.includes(name) && names[0] === name) break;
    await expect(focused, `${label}: ${name}`).toBeVisible();
    await expect(focused, `${label}: ${name}`).toBeInViewport();
    names.push(name);
  }
  return names;
}

/** The step list is not seen (a box of 1 px or less) but it is in the accessibility tree (Q2). */
async function expectStepsOnlyForScreenReaders(page: Page): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Application steps' });
  await expect(nav).toHaveCount(1);
  await expect(nav.getByRole('listitem')).toHaveCount(5);
  await expect(nav).toMatchAriaSnapshot(`
    - navigation "Application steps":
      - list:
        - listitem:
          - link "Personal and educational details"
          - text: Completed
        - listitem: Communication and other details In progress
        - listitem: Upload photo and signature Not started
        - listitem: Preview and declaration Not started
        - listitem: Payment Not started
  `);
  const size = await box(page, '.rb-vsteps-wrap');
  expect(size.width).toBeLessThanOrEqual(1);
  expect(size.height).toBeLessThanOrEqual(1);
  const style = await page.locator('.rb-vsteps-wrap').evaluate((element) => {
    const computed = getComputedStyle(element);
    return {
      display: computed.display,
      visibility: computed.visibility,
      inline: element.getAttribute('style'),
    };
  });
  expect(style).toEqual({ display: 'block', visibility: 'visible', inline: null });
}

test('TC-R1-38-40 the frame has 3 columns, then 2, then 1 with the progress line', async ({
  page,
}) => {
  // 1280 px: steps, main column and aside side by side; no progress line.
  await page.setViewportSize(V1280);
  await open(page, 'form-step-frame', { params: { current: '2' } });
  const nav = await box(page, '.rb-vsteps-wrap');
  const main = await box(page, '.rb-app-main');
  const aside = await box(page, '.rb-aside');
  expect(nav.x + nav.width).toBeLessThanOrEqual(main.x);
  expect(main.x + main.width).toBeLessThanOrEqual(aside.x);
  await expect(page.locator('.rb-mstep')).toBeHidden();
  expect((await tabThrough(page, '1280')).length).toBeGreaterThan(4);

  // 1100 px: 2 columns, the aside under the main column.
  await page.setViewportSize(V1100);
  await open(page, 'form-step-frame', { params: { current: '2' } });
  const nav2 = await box(page, '.rb-vsteps-wrap');
  const main2 = await box(page, '.rb-app-main');
  const aside2 = await box(page, '.rb-aside');
  expect(nav2.x + nav2.width).toBeLessThanOrEqual(main2.x);
  expect(aside2.y).toBeGreaterThanOrEqual(main2.y + main2.height);
  expect(aside2.x).toBeLessThan(main2.x + main2.width);
  expect((await tabThrough(page, '1100')).length).toBeGreaterThan(4);

  // 390 px: 1 column, the progress line in place of the steps, the full-width primary button.
  await page.setViewportSize(V390);
  await open(page, 'form-step-frame', { params: { current: '2' } });
  await expect(page.locator('.rb-mstep')).toBeVisible();
  await expect(page.locator('.rb-mstep')).toContainText(
    'Step 2 of 5: Communication and other details',
  );
  await expectStepsOnlyForScreenReaders(page);
  const main3 = await box(page, '.rb-app-main');
  const aside3 = await box(page, '.rb-aside');
  expect(aside3.y).toBeGreaterThanOrEqual(main3.y + main3.height);
  // The content box of the panel body: its width without the padding.
  const bodyWidth = await page.locator('.rb-app-main .rb-panel-body').evaluate((element) => {
    const style = getComputedStyle(element);
    return (
      element.getBoundingClientRect().width -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight)
    );
  });
  const save = await box(page, '.rb-app-main button.rb-btn-primary');
  const back = await box(page, '.rb-app-main a.rb-back');
  await expect(page.locator('.rb-app-main button.rb-btn-primary')).toHaveText('Save and continue');
  expect(Math.abs(save.width - bodyWidth)).toBeLessThanOrEqual(1);
  expect(save.y + save.height).toBeLessThanOrEqual(back.y);
  expect((await tabThrough(page, '390')).length).toBeGreaterThan(3);
});

/** The focus order inside the frame: from the first breadcrumb link to Help and contact. */
async function frameOrder(page: Page) {
  const order: { name: string; inSteps: boolean; isLink: boolean; outline: string }[] = [];
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    const item = await page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body) return null;
      const style = getComputedStyle(element);
      return {
        name: element.textContent.trim(),
        inSteps: element.closest('.rb-vsteps') !== null,
        isLink: element.tagName === 'A',
        outline: [
          style.outlineStyle,
          style.outlineWidth,
          style.outlineOffset,
          style.outlineColor,
        ].join(' '),
      };
    });
    if (item === null) break;
    order.push(item);
    if (item.name === 'Help and contact') break;
  }
  return order;
}

test('TC-R1-38-41 (a) the keyboard order of an open application on step 3', async ({ page }) => {
  await page.setViewportSize(V1280);
  await open(page, 'form-step-frame', { params: { current: '3' } });
  const order = await frameOrder(page);
  expect(order.map((item) => item.name)).toEqual([
    'Dashboard',
    'Constable 2026',
    'Personal and educational details',
    'Communication and other details',
    'Back to personal details',
    'Save and continue',
    'Help and contact',
  ]);
  expect(order.filter((item) => item.inSteps).map((item) => item.name)).toEqual([
    'Personal and educational details',
    'Communication and other details',
  ]);
  for (const item of order.filter((entry) => entry.isLink)) {
    expect(item.outline, item.name).toBe('solid 3px 2px rgb(29, 79, 215)');
  }
});

test('TC-R1-38-41 (b) no step of a locked application gets the focus', async ({ page }) => {
  await page.setViewportSize(V1280);
  await open(page, 'form-step-frame', { params: { current: '5', locked: '1' } });
  const order = await frameOrder(page);
  expect(order.map((item) => item.name)).toContain('Help and contact');
  expect(order.filter((item) => item.inSteps)).toEqual([]);
});

test('TC-R1-38-40 (Q2) at 320 px the step names are for screen readers only; axe passes', async ({
  page,
}) => {
  await page.setViewportSize(V320);
  await open(page, 'form-step-frame', { params: { current: '2' } });
  await expect(page.locator('.rb-mstep')).toBeVisible();
  await expectStepsOnlyForScreenReaders(page);

  // The done step is a link. With the focus on it, the steps show, so the focus is seen (2.4.7).
  await page.locator('.rb-vsteps a').focus();
  await expect(page.locator('.rb-vsteps a')).toBeVisible();
  await expect(page.locator('.rb-vsteps a')).toBeInViewport();
  const shown = await box(page, '.rb-vsteps-wrap');
  expect(shown.width).toBeGreaterThan(200);
  await page.locator('.rb-vsteps a').blur();
  expect((await box(page, '.rb-vsteps-wrap')).width).toBeLessThanOrEqual(1);

  const result = await runAxe(page);
  expect(result.violations.map((violation) => violation.id)).toEqual([]);
});
