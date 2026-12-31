// R1-161: the frame of a signed-in page of the console: the size of the side menu, the menu with no
// JavaScript, and the phone drawer.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';
import { openDisplaySettings, V390 } from '../helpers';

const LAPTOP = { width: 1366, height: 768 };

async function widthOfMenu(page: Page): Promise<number> {
  return (await page.locator('.rb-console-side').boundingBox())?.width ?? 0;
}

test('TC-R1-161-16 the choice of the menu size stays on the next page and keeps a half-filled form', async ({
  page,
  context,
  world,
}) => {
  await world.seed('SA1');
  await world.logIn(page, 'SA1');
  await page.setViewportSize(LAPTOP);
  await page.goto('/staff/new');
  await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
  expect(await widthOfMenu(page)).toBe(240);
  const field = page.getByRole('main').getByRole('textbox').first();
  await field.fill('half filled');

  const saved = page.waitForResponse((res) => new URL(res.url()).pathname === '/menu-size');
  await page.getByRole('button', { name: 'Make the menu small' }).click();
  expect((await saved).status()).toBe(303);
  await expect.poll(() => widthOfMenu(page)).toBe(64);
  await expect(field).toHaveValue('half filled');
  await expect(page.getByRole('button', { name: 'Show the full menu' })).toBeFocused();

  const cookie = (await context.cookies()).find(({ name }) => name === 'prb_console_menu');
  expect(cookie).toMatchObject({ value: 'small', httpOnly: true, sameSite: 'Lax', path: '/' });

  // An icon has the name of its page. The next page starts small, from the server.
  await page
    .getByRole('navigation', { name: 'Console' })
    .getByRole('link', { name: 'Audit log' })
    .click();
  await expect(page).toHaveURL(/\/audit-log/);
  await expect(page.locator('.rb-root')).toHaveAttribute('data-menu', 'small');
  expect(await widthOfMenu(page)).toBe(64);
});

test('TC-R1-161-07 the choice of a person wins against the width of the screen', async ({
  page,
  world,
}) => {
  await world.seed('SA1');
  await world.logIn(page, 'SA1');
  for (const width of [768, 1024, 1199]) {
    await page.context().clearCookies({ name: 'prb_console_menu' });
    await page.setViewportSize({ width, height: 768 });
    await page.goto('/drives');
    await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
    expect(await widthOfMenu(page), String(width)).toBe(64);
    const saved = page.waitForResponse((res) => new URL(res.url()).pathname === '/menu-size');
    await page.getByRole('button', { name: 'Show the full menu' }).click();
    await saved;
    await expect.poll(() => widthOfMenu(page), String(width)).toBe(240);
    await page.reload();
    expect(await widthOfMenu(page), `${String(width)} after a reload`).toBe(240);
    await expect(page.getByRole('button', { name: 'Make the menu small' })).toBeVisible();
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over, `${String(width)} sideways scroll`).toBeLessThanOrEqual(0);
  }
});

test('TC-R1-161-10 Escape hides the name of an icon of the small menu', async ({ page, world }) => {
  await world.seed('SA1');
  await world.logIn(page, 'SA1');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/drives');
  await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
  const link = page
    .getByRole('navigation', { name: 'Console' })
    .getByRole('link', { name: 'Audit log' });
  const shown = async (): Promise<boolean> =>
    ((await link.locator('span').boundingBox())?.width ?? 0) > 20;
  await link.hover();
  await expect.poll(shown).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(shown).toBe(false);
});

test('TC-R1-161-15 with no JavaScript the menu, its size and the display settings work', async ({
  browser,
  page,
  world,
}) => {
  await world.seed('SA1');
  await world.logIn(page, 'SA1');
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    javaScriptEnabled: false,
    viewport: LAPTOP,
  });
  try {
    await context.addCookies(await page.context().cookies());
    const plain = await context.newPage();
    await plain.goto('/drives');
    await plain.getByRole('button', { name: 'Make the menu small' }).click();
    await expect(plain).toHaveURL(`${E2E_ORIGIN}/drives`);
    expect(await widthOfMenu(plain)).toBe(64);
    await plain.getByRole('button', { name: 'Show the full menu' }).click();
    expect(await widthOfMenu(plain)).toBe(240);
    await openDisplaySettings(plain);
    await plain.getByRole('button', { name: 'Dark' }).click();
    await expect(plain.locator('html')).toHaveAttribute('data-theme', 'dark');

    // On a phone the menu is open above the page, and there is no button that does nothing.
    await plain.setViewportSize(V390);
    await plain.goto('/drives');
    await expect(plain.getByRole('button', { name: 'Menu', exact: true })).toBeHidden();
    const nav = plain.getByRole('navigation', { name: 'Console' });
    await nav.getByRole('link', { name: 'Audit log' }).click();
    await expect(plain).toHaveURL(/\/audit-log/);
  } finally {
    await context.close();
  }
});

test('TC-R1-161-15 (phone) the drawer opens a page and has "Sign out"', async ({ page, world }) => {
  await world.seed('SA1');
  await world.logIn(page, 'SA1');
  await page.setViewportSize(V390);
  await page.goto('/drives');
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await menu.click();
  const drawer = page.getByRole('region', { name: 'Menu' });
  await expect(drawer.getByRole('link', { name: 'Sign out' })).toBeVisible();
  // A press beside the drawer closes it.
  await page.mouse.click(380, 500);
  await expect(drawer).toBeHidden();
  await menu.click();
  await drawer.getByRole('link', { name: 'Staff accounts' }).click();
  await expect(page).toHaveURL(/\/staff$/);
  await expect(drawer).toBeHidden();
});
