// The screenshots of the application form in layout A for the pull request (R1-59, Task 10). The
// test opens each page of the table of docs/ux/screens/r1-59/README.md in its theme, width and
// language and checks its h1. It writes the PNG files only when R1_59_SCREENS is 1, so a normal run
// changes no file. The accounts are the synthetic accounts of the e2e world.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import { THEMES, type ThemeName, V1280, V390, setDisplayCookies } from '../../helpers';
import type { AccountInput, World } from '../world';
import { ORIGIN } from '../world';
import { type Apply, P1, P6, T1, expect, test } from './apply-world';
import type { Drives } from './drives-world';
import { W, draftD1, draftD2, fillHG8, started, stepCard } from './layout-world';

const WRITE = process.env.R1_59_SCREENS === '1';
const OUT = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-59/', import.meta.url));

type PageName = 'start' | 'step1' | 'step2' | 'step3';
type Lang = 'en' | 'bn';
type Width = 'desktop' | 'phone';

interface Shot {
  readonly file: string;
  readonly page: PageName;
  readonly theme: ThemeName;
  readonly width: Width;
  readonly lang: Lang;
  readonly errors: boolean;
}

const SHOTS: readonly Shot[] = [
  ...(['start', 'step1', 'step2', 'step3'] as const).flatMap((page) =>
    THEMES.flatMap((theme) =>
      (['desktop', 'phone'] as const).map((width) => ({
        file: `${page}-${theme}-${width}.png`,
        page,
        theme,
        width,
        lang: 'en' as const,
        errors: false,
      })),
    ),
  ),
  {
    file: 'step2-bn-light-desktop.png',
    page: 'step2',
    theme: 'light',
    width: 'desktop',
    lang: 'bn',
    errors: false,
  },
  {
    file: 'step2-errors-light-desktop.png',
    page: 'step2',
    theme: 'light',
    width: 'desktop',
    lang: 'en',
    errors: true,
  },
];

/** The account of the page: start (P1, no draft), step 1 (P6), step 2 (D1), step 3 (D2). */
async function account(
  page: Page,
  drives: Drives,
  apply: Apply,
  name: PageName,
): Promise<AccountInput> {
  switch (name) {
    case 'start':
      return drives.cand(page, P1);
    case 'step1':
      return started(page, drives, apply, P6);
    case 'step2':
      return draftD1(page, drives, apply);
    case 'step3':
      return draftD2(page, drives, apply);
  }
}

/** HG8 by the values of the radios (each language). */
async function fillHG8ByValue(page: Page): Promise<void> {
  await page.locator('input[name="service_group"][value="H"]').check();
  await page.locator('input[name="msp"][value="true"]').check();
  await expect(page.locator('#msp_to-day')).toBeVisible();
}

/** The 5 errors of TC-R1-59-37. */
async function fiveErrors(page: Page): Promise<void> {
  await page.locator('input[name="service_group"][value="H"]').check();
  await page.locator('#service_years').fill('41');
  await stepCard(page).locator('.rb-stepcard-foot button[type="submit"]').click();
  await expect(page.getByRole('main').locator('.rb-errsum')).toBeFocused();
}

async function take(browser: Browser, world: World, input: AccountInput, shot: Shot) {
  const context = await browser.newContext({
    viewport: shot.width === 'desktop' ? V1280 : V390,
    deviceScaleFactor: 2,
    baseURL: ORIGIN,
  });
  try {
    const page = await context.newPage();
    await world.logIn(page, input);
    await setDisplayCookies(context, { theme: shot.theme }, ORIGIN);
    const prefix = shot.lang === 'bn' ? '/bn' : '';
    const query = shot.page === 'step2' ? '?section=service' : '';
    await page.goto(`${prefix}${W}${query}`);
    // The standard theme has no attribute.
    if (shot.theme === 'light')
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    else await expect(page.locator('html')).toHaveAttribute('data-theme', shot.theme);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (shot.page === 'start') {
      await expect(page.getByRole('main').getByRole('button').first()).toBeEnabled();
    }
    if (shot.page === 'step2') {
      if (shot.errors) await fiveErrors(page);
      else if (shot.lang === 'bn') await fillHG8ByValue(page);
      else await fillHG8(page);
    }
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    if (WRITE) await page.screenshot({ path: join(OUT, shot.file), fullPage: true });
  } finally {
    await context.close();
  }
}

test.describe('the screenshots of layout A', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-59-47 (screens) each page of the screenshots opens in each theme', async ({
    page,
    browser,
    world,
    drives,
    apply,
  }) => {
    test.setTimeout(240_000);
    if (WRITE) await mkdir(OUT, { recursive: true });
    const accounts = new Map<PageName, AccountInput>();
    for (const name of ['start', 'step1', 'step2', 'step3'] as const) {
      accounts.set(name, await account(page, drives, apply, name));
    }
    for (const shot of SHOTS) {
      const input = accounts.get(shot.page);
      if (input === undefined) throw new Error(shot.page);
      await test.step(shot.file, () => take(browser, world, input, shot));
    }
  });
});
