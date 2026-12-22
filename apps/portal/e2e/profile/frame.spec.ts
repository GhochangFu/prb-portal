// R1-58: the new frame of the portal on a signed-in page (revamp §6.1): the skip link and the
// display controls (TC-R1-58-17), axe and the reflow (TC-R1-58-44 (b), TC-R1-58-45), and the fonts
// and files from the portal only (TC-R1-58-47 (a)). Project `profile` (needs the services).
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import {
  axeViolations,
  clickAndLoad,
  setDisplayCookies,
  THEMES,
  V1200,
  V1280,
  V320,
  V390,
} from '../helpers';
import { FILES_ORIGIN } from './proxy';
import { A1, ORIGIN } from './world';
import { expect, test } from './fixtures';

/** Opens the menu panel of the header and waits until it is open. */
async function openMenu(page: Page): Promise<void> {
  const menu = page.locator('header').getByRole('button', { name: 'Menu', exact: true });
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
}

/** Waits for the hydration of the header: then the menu panel has data-open. */
async function loaded(page: Page): Promise<void> {
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

test.describe('the frame of the portal, signed in', () => {
  test('TC-R1-58-17 skip link stays first; display controls still work', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A1);
    const REG = account.registrationNo;
    await world.logIn(page, A1);
    // R1-96: at 1200 px the header is a full bar at 100 % and in menu mode with A+.
    await page.setViewportSize(V1200);
    await page.goto('/profile');
    await loaded(page);

    // (1) The first Tab stop is the skip link; Enter moves the focus into main.
    await page.keyboard.press('Tab');
    const skip = page.locator(':focus');
    await expect(skip).toHaveText('Skip to main content');
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest('main#main') != null))
      .toBe(true);
    const user = page.locator('header .rb-bar-user');
    await expect(user).toBeVisible();
    await expect(user).toContainText(A1.name);
    await expect(user.locator('.rb-id')).toHaveText(REG);

    // (2) A+ 2 times: the size is 120 and the header is in menu mode, with each item on the screen.
    await clickAndLoad(page, page.getByRole('button', { name: 'A+ Larger text', exact: true }));
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    await loaded(page);
    await openMenu(page);
    await clickAndLoad(page, page.getByRole('button', { name: 'A+ Larger text', exact: true }));
    await loaded(page);
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-text-size', '120');
    expect(await html.evaluate((element) => getComputedStyle(element).fontSize)).toBe('19.2px');
    await expect(
      page.locator('header').getByRole('button', { name: 'Menu', exact: true }),
    ).toBeVisible();
    await openMenu(page);
    const outside = await page.locator('.rb-bar-panel').evaluate((panel) => {
      const width = document.documentElement.clientWidth;
      return [...panel.querySelectorAll('a, button, .rb-bar-user')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && (box.left < 0 || box.right > width);
        })
        .map((element) => element.textContent.trim());
    });
    expect(outside).toEqual([]);
    expect(await page.evaluate(findReflowProblems, 1200)).toEqual([]);
    await clickAndLoad(page, page.getByRole('button', { name: 'A Normal text size', exact: true }));
    await loaded(page);
    // At 100 % the server sets no data-text-size (display.ts), and the root size is 16 px.
    await expect(html).not.toHaveAttribute('data-text-size');
    expect(await html.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px');

    // (3) Dark: the header still shows the name and the registration number.
    await clickAndLoad(page, page.getByRole('button', { name: 'Dark', exact: true }));
    await loaded(page);
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(user).toContainText(A1.name);
    await expect(user.locator('.rb-id')).toHaveText(REG);

    // (4) বাংলা: the Bengali profile with the same name, number and the Bengali Log out.
    await clickAndLoad(page, page.locator('header').getByRole('link', { name: 'বাংলা' }));
    await loaded(page);
    await expect(page).toHaveURL(/\/bn\/profile$/);
    await expect(user).toContainText(A1.name);
    await expect(user.locator('.rb-id')).toHaveText(REG);
    await expect(
      page.locator('header').getByRole('link', { name: 'লগ আউট', exact: true }),
    ).toBeVisible();
  });

  test('TC-R1-58-44 (b), TC-R1-58-45 /profile with the new frame', async ({
    page,
    context,
    world,
  }) => {
    test.setTimeout(120_000);
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await world.api(page).full();

    for (const theme of THEMES) {
      await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
      for (const viewport of [V1280, V390]) {
        const label = `${theme} ${String(viewport.width)} px`;
        await page.setViewportSize(viewport);
        await page.goto('/profile');
        await loaded(page);
        if (viewport === V390) await openMenu(page);
        expect.soft(await axeViolations(page), label).toEqual([]);
        await expect(page.getByRole('banner'), label).toHaveCount(1);
        await expect(
          page.getByRole('navigation', { name: 'Main', exact: true }),
          label,
        ).toHaveCount(1);
        await expect(page.locator('main#main'), label).toHaveCount(1);
        await expect(page.getByRole('contentinfo'), label).toHaveCount(1);
      }
    }

    // 320 px with 120 % text, the menu closed and open.
    await setDisplayCookies(context, { theme: 'light', size: '120' }, ORIGIN);
    await page.setViewportSize(V320);
    await page.goto('/profile');
    await loaded(page);
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    expect(await page.evaluate(findReflowProblems, 320), 'closed').toEqual([]);
    await openMenu(page);
    expect(await page.evaluate(findReflowProblems, 320), 'open').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });

  test('TC-R1-58-47 (a) /profile loads fonts and files only from the portal', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await world.api(page).full();

    for (const viewport of [V1280, V390]) {
      const label = `${String(viewport.width)} px`;
      const requests: { url: string; type: string }[] = [];
      const fonts: { url: string; status: number }[] = [];
      const onRequest = (request: { url(): string; resourceType(): string }): void => {
        requests.push({ url: request.url(), type: request.resourceType() });
      };
      const onResponse = (response: {
        url(): string;
        status(): number;
        request(): { resourceType(): string };
      }): void => {
        if (response.request().resourceType() === 'font') {
          fonts.push({ url: response.url(), status: response.status() });
        }
      };
      page.on('request', onRequest);
      page.on('response', onResponse);
      await page.setViewportSize(viewport);
      await page.goto('/profile');
      await page.waitForLoadState('networkidle');
      page.off('request', onRequest);
      page.off('response', onResponse);

      expect(requests.length, label).toBeGreaterThan(1);
      // Each request goes to the portal; only an image can come from the file store.
      const foreign = requests.filter(({ url, type }) => {
        const origin = new URL(url).origin;
        if (origin === new URL(ORIGIN).origin) return false;
        return !(origin === new URL(FILES_ORIGIN).origin && type === 'image');
      });
      expect(foreign, label).toEqual([]);
      expect(
        requests.filter(({ url }) => /fonts\.(googleapis|gstatic)\.com/.test(url)),
        label,
      ).toEqual([]);
      expect(fonts.length, label).toBeGreaterThan(0);
      // The second width can get 304 for a file that the first width loaded: it still comes from
      // the portal (the origin check above).
      for (const font of fonts) expect([200, 304], font.url).toContain(font.status);
    }
  });
});
