// The decision of a hold with the keyboard only, and with no JavaScript (R1-68 Task 14,
// TC-R1-68-83). Context 1: Tab, Space, typed text and Enter; each control has a visible focus and
// a name. Context 2: JavaScript off; the form posts and the act route answers 303.
import type { Page } from '@playwright/test';
import { control } from './control';
import { T26, duplicateWorld } from './duplicate-world';
import { expect, test } from './fixtures';
import { HOLD_DRIVE, RD, holdWorld } from './hold-world';
import { E2E_ORIGIN, UA } from './ports';

test.afterEach(async ({ world, playwright }) => {
  await holdWorld(world, duplicateWorld(world, playwright)).reset();
});

interface Focused {
  tag: string;
  name: string;
  outlineStyle: string;
  outlineWidth: string;
}

// The focused element: its name (aria-label, the text of its label with no mark "*", or its text)
// and its outline.
function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return { tag: 'body', name: '', outlineStyle: '', outlineWidth: '' };
    }
    const label = (element as HTMLInputElement).labels?.item(0) ?? null;
    const name = (element.getAttribute('aria-label') ?? label?.textContent ?? element.textContent)
      .replace(/\*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      name,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    };
  });
}

// Presses Tab until the focused element has the name; each focused control has a visible focus
// ring and a name on the way.
async function tabTo(page: Page, name: string): Promise<Focused> {
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const element = await focused(page);
    if (element.tag !== 'body') {
      expect(element.outlineStyle, element.name).not.toBe('none');
      expect(element.outlineWidth, element.name).not.toBe('0px');
      expect(element.name, element.tag).not.toBe('');
    }
    seen.push(element.name);
    if (element.name === name) return element;
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

test('TC-R1-68-83 the decision with the keyboard only, and with no JavaScript', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const holds = holdWorld(world, duplicateWorld(world, playwright));
  await holds.reset();
  const h2 = await holds.seedHold({ numbers: ['TN24000001', 'TN24000002'] });
  const h5 = await holds.seedHold({ numbers: ['TN24000003', 'TN24000005'] });
  await world.seed('PA1');

  // Context 1: the keyboard only.
  const one = await browser.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const page = await one.newPage();
  try {
    await world.logIn(page, 'PA1');
    await page.goto(`/holds/${HOLD_DRIVE}/${h2}`);
    await expect(page.getByRole('heading', { name: 'Decide this hold' })).toBeVisible();
    const radio = await tabTo(page, 'Release: the application becomes valid');
    expect(radio.tag).toBe('input');
    await page.keyboard.press('Space');
    await expect(
      page.getByRole('radio', { name: 'Release: the application becomes valid' }),
    ).toBeChecked();
    expect((await tabTo(page, 'Reason for the decision')).tag).toBe('textarea');
    await page.keyboard.type(RD);
    expect((await tabTo(page, 'Save the decision')).tag).toBe('button');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`/holds/${HOLD_DRIVE}/${h2}?notice=released`);
    const notice = page.getByRole('main').getByRole('status');
    await expect(notice).toHaveText('The application is released. It is valid now.');
    // The notice is a live region (role="status") and takes the focus.
    await expect(notice).toBeFocused();
    expect((await holds.holdRow(h2))?.status).toBe('released');
  } finally {
    await one.close();
  }

  // Context 2: no JavaScript. A new sign-in of PA1 needs a new step of the code (R1-07).
  await control.clock(T26 + 60_000);
  const two = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    javaScriptEnabled: false,
  });
  const plain = await two.newPage();
  try {
    await world.logIn(plain, 'PA1');
    await plain.goto(`/holds/${HOLD_DRIVE}/${h5}`);
    await expect(plain.getByRole('heading', { name: 'Decide this hold' })).toBeVisible();
    await plain.getByRole('radio', { name: 'Cancel the application', exact: true }).check();
    await plain.getByRole('textbox', { name: 'Reason for the decision', exact: true }).fill(RD);
    const posted = plain.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith(`/${h5}/act`),
    );
    await plain.getByRole('button', { name: 'Save the decision', exact: true }).click();
    const answer = await posted;
    expect(answer.status()).toBe(303);
    expect(answer.headers().location).toBe(`/holds/${HOLD_DRIVE}/${h5}?notice=cancelled`);
    await expect(plain).toHaveURL(`/holds/${HOLD_DRIVE}/${h5}?notice=cancelled`);
    await expect(plain.getByRole('main').getByRole('status')).toHaveText(
      'The application is cancelled.',
    );
    expect((await holds.holdRow(h5))?.status).toBe('cancelled');
    expect(await holds.applicationState('TN24000005')).toBe('cancelled');
  } finally {
    await two.close();
  }
});
