// The console with a keyboard alone (R1-24 Task 11, TC-R1-24-76): Tab, Shift+Tab, Enter and the
// typed text. Each focused control shows a focus ring of 3 px.
import type { Page } from '@playwright/test';
import { isStatisticsRequest } from './dashboard-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';

interface Focused {
  tag: string;
  name: string; // the label, the aria-label or the text of the focused element
  outlineWidth: string;
  outlineStyle: string;
}

// The focused element: its name and its outline.
function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return { tag: 'body', name: '', outlineWidth: '', outlineStyle: '' };
    }
    // A link or a heading has no labels; a field, a select or a button has a list.
    const labels: NodeListOf<HTMLLabelElement> | null | undefined = (element as HTMLInputElement)
      .labels;
    const label: HTMLLabelElement | null = labels?.item(0) ?? null;
    const name = (
      element.getAttribute('aria-label') ??
      (label === null ? null : (label.firstChild?.textContent ?? label.textContent)) ??
      element.textContent
    )
      .replace(/\s+/g, ' ')
      .trim();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      name,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
    };
  });
}

function expectRing(element: Focused): void {
  expect(element.outlineWidth, element.name).toBe('3px');
  expect(element.outlineStyle, element.name).not.toBe('none');
}

// Presses the key until the focused element has the name. Checks the ring of each focused
// control on the way. Gives the names in the order of the focus.
async function pressTo(page: Page, key: 'Tab' | 'Shift+Tab', name: string): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press(key);
    const element = await focused(page);
    if (element.tag !== 'body') expectRing(element);
    seen.push(element.name);
    if (element.name === name) return seen;
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

test('TC-R1-24-76 PA1 signs in, changes the drive, refreshes and signs out with the keyboard', async ({
  page,
  world,
}) => {
  await world.seedST();
  const pa1 = await world.seed('PA1');
  await page.goto('/sign-in');

  // The Tab order of /sign-in.
  const order = await pressTo(page, 'Tab', 'Sign in');
  expect(order[0]).toBe('Skip to main content');
  const email = order.indexOf('E-mail address');
  expect(order.slice(email)).toEqual(['E-mail address', 'Password', 'Sign in']);
  // Between them: the display controls, then the brand link of the header (to /).
  const between = order.slice(1, email);
  const displayNames = await page
    .getByRole('banner')
    .locator('form button')
    .evaluateAll((buttons) =>
      buttons.map((b) =>
        (b.getAttribute('aria-label') ?? b.textContent).replace(/\s+/g, ' ').trim(),
      ),
    );
  expect(displayNames.length).toBeGreaterThan(0);
  expect(between.slice(0, -1)).toEqual(displayNames);
  expect(between.at(-1)).toMatch(/Admin console$/);
  // R1-45: the link "Forgot your password?" comes next, after the form; Shift+Tab goes back.
  expect(await pressTo(page, 'Tab', 'Forgot your password?')).toEqual(['Forgot your password?']);
  expect(await pressTo(page, 'Shift+Tab', 'Sign in')).toEqual(['Sign in']);

  // An empty form: the focus goes to the ErrorSummary.
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: /There (is a problem|are \d+ problems)/ }),
  ).toBeFocused();

  await pressTo(page, 'Tab', 'E-mail address');
  await page.keyboard.type(pa1.email);
  await pressTo(page, 'Tab', 'Password');
  await page.keyboard.type(pa1.password);
  await pressTo(page, 'Tab', 'Sign in');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in\/code/);

  // The focus starts on the h1 or on the code field.
  await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toBeVisible();
  await expect.poll(async () => (await focused(page)).tag).toMatch(/^(h1|input)$/);
  const start = await focused(page);
  if (start.tag === 'h1') await pressTo(page, 'Tab', 'Code');
  else expect(start.name).toBe('Code');
  await page.keyboard.type(await world.code('PA1'));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();

  // The drive wbpc26: focus the select and type w.
  await pressTo(page, 'Tab', 'Drive');
  await page.keyboard.type('w');
  const opened = await page
    .waitForURL(`${E2E_ORIGIN}/dashboard?drive=wbpc26`, { timeout: 3_000 })
    .then(() => true)
    .catch(() => false);
  if (!opened) {
    await pressTo(page, 'Tab', 'Show');
    await page.keyboard.press('Enter');
    await page.waitForURL(`${E2E_ORIGIN}/dashboard?drive=wbpc26`);
  }
  await expect(page.getByRole('heading', { level: 2, name: 'Drive wbpc26' })).toBeVisible();

  // "Refresh".
  await pressTo(page, 'Tab', 'Refresh');
  const answer = page.waitForResponse((res) => isStatisticsRequest(res.request()));
  await page.keyboard.press('Enter');
  expect((await answer).status()).toBe(200);
  await expect(page.locator('main [aria-live="polite"]')).toHaveText(/^Figures updated at /);

  // "Sign out": the link of the header, then the button of the page.
  await pressTo(page, 'Shift+Tab', 'Sign out');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-out$/);
  await expect(page.getByRole('main').getByRole('button', { name: 'Sign out' })).toBeVisible();
  await pressTo(page, 'Tab', 'Sign out');
  // The header link has the same name: go on to the button of the main element.
  if (
    !(await page
      .getByRole('main')
      .getByRole('button', { name: 'Sign out' })
      .evaluate((b) => b === document.activeElement))
  ) {
    await pressTo(page, 'Tab', 'Sign out');
  }
  await expect(page.getByRole('main').getByRole('button', { name: 'Sign out' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=signed-out`);
});
