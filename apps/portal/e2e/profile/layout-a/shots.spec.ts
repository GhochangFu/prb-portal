// The screenshots of the profile in layout A for the pull request (R1-78, Task 6). The test opens
// each page of the table of docs/ux/screens/r1-78/README.md in its theme, width and language and
// checks its h1. It writes the PNG files only when R1_78_SCREENS is 1, so a normal run changes no
// file. The accounts are the synthetic accounts of the e2e world.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from '@prb/ui';
import type { Browser, Page } from '@playwright/test';
import { type ThemeName, V1280, V375, setDisplayCookies } from '../../helpers';
import { expect, test } from '../fixtures';
import { A1, A2, ORIGIN, type AccountInput, type World } from '../world';
import { emptyA2, fullA1, langPath, loaded, oldA1 } from './world-a';

const WRITE = process.env.R1_78_SCREENS === '1';
const OUT = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-78/', import.meta.url));

type Width = 'desktop' | 'phone';
type Lang = 'en' | 'bn';
/** What the test does on the page before the picture. */
type Action = 'none' | 'marriedOthers' | 'errors' | 'addressNo';

interface Shot {
  readonly file: string;
  readonly path: string;
  readonly width: Width;
  readonly theme: ThemeName;
  readonly lang: Lang;
  readonly action: Action;
}

function shot(
  file: string,
  path: string,
  width: Width,
  options: { theme?: ThemeName; lang?: Lang; action?: Action } = {},
): Shot {
  return {
    file,
    path,
    width,
    theme: options.theme ?? 'light',
    lang: options.lang ?? 'en',
    action: options.action ?? 'none',
  };
}

/** FULL (A1). */
const FULL_SHOTS: readonly Shot[] = [
  shot('profile-light-desktop.png', '/profile', 'desktop'),
  shot('profile-light-phone.png', '/profile', 'phone'),
  shot('profile-dark-desktop.png', '/profile', 'desktop', { theme: 'dark' }),
  shot('profile-contrast-desktop.png', '/profile', 'desktop', { theme: 'contrast' }),
  shot('profile-bn-light-desktop.png', '/profile', 'desktop', { lang: 'bn' }),
  shot('profile-bn-light-phone.png', '/profile', 'phone', { lang: 'bn' }),
  shot('profile-saved-light-desktop.png', '/profile?saved=personal#personal', 'desktop'),
  shot('personal-form-light-desktop.png', '/profile?edit=personal', 'desktop', {
    action: 'marriedOthers',
  }),
  shot('personal-form-light-phone.png', '/profile?edit=personal', 'phone', {
    action: 'marriedOthers',
  }),
  shot('personal-form-bn-light-desktop.png', '/profile?edit=personal', 'desktop', {
    lang: 'bn',
    action: 'marriedOthers',
  }),
  shot('address-form-light-desktop.png', '/profile?edit=address', 'desktop', {
    action: 'addressNo',
  }),
  shot('address-form-light-phone.png', '/profile?edit=address', 'phone', { action: 'addressNo' }),
  shot('education-form-light-desktop.png', '/profile?edit=education', 'desktop'),
  shot('languages-form-light-desktop.png', '/profile?edit=languages', 'desktop'),
  shot('aadhaar-form-light-desktop.png', '/profile?edit=aadhaar', 'desktop'),
  shot('aadhaar-remove-light-desktop.png', '/profile?edit=aadhaar&remove=1', 'desktop'),
];

/** EMPTY (A2). */
const EMPTY_SHOTS: readonly Shot[] = [
  shot('personal-form-errors-light-desktop.png', '/profile?edit=personal', 'desktop', {
    action: 'errors',
  }),
];

/** OLD (A1, the 2 notices). */
const OLD_SHOTS: readonly Shot[] = [shot('profile-old-light-desktop.png', '/profile', 'desktop')];

async function act(page: Page, item: Shot): Promise<void> {
  if (item.action === 'marriedOthers' || item.action === 'errors') {
    await page.locator('#maritalStatus').selectOption('married');
    await expect(page.locator('#husbandName')).toBeVisible();
    await page.locator('#religion').selectOption('other');
    await expect(page.locator('#religionOther')).toBeVisible();
  }
  if (item.action === 'errors') {
    await page.locator('main').getByRole('button', { name: 'Save', exact: true }).click();
    // R1-93: the state of permanent residence of the empty profile is the 6th error.
    await expect(page.locator('main [role="alert"] a')).toHaveCount(6);
  }
  if (item.action === 'addressNo') {
    const question = page.getByRole('group', { name: t('en', 'profile.communicationSame') });
    await question.getByLabel('No', { exact: true }).check();
    await expect(
      page.getByRole('group', { name: 'Address for communication', exact: true }),
    ).toBeVisible();
  }
}

async function take(browser: Browser, world: World, input: AccountInput, item: Shot) {
  const context = await browser.newContext({
    viewport: item.width === 'desktop' ? V1280 : V375,
    deviceScaleFactor: 1,
    baseURL: ORIGIN,
  });
  try {
    const page = await context.newPage();
    await world.logIn(page, input);
    await setDisplayCookies(context, { theme: item.theme }, ORIGIN);
    await page.goto(langPath(item.path, item.lang));
    // The standard theme has no attribute.
    if (item.theme === 'light')
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    else await expect(page.locator('html')).toHaveAttribute('data-theme', item.theme);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await loaded(page);
    await act(page, item);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    // The section list is sticky: from the top of the page it stays beside the first card.
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    if (WRITE) await page.screenshot({ path: join(OUT, item.file), fullPage: true });
  } finally {
    await context.close();
  }
}

test.describe('the screenshots of the profile in layout A', () => {
  test('TC-R1-78-40 (screens) each page of the screenshots opens', async ({
    page,
    browser,
    world,
  }) => {
    test.setTimeout(300_000);
    if (WRITE) await mkdir(OUT, { recursive: true });
    await fullA1(page, world);
    await emptyA2(page, world);
    for (const item of FULL_SHOTS) {
      await test.step(item.file, () => take(browser, world, A1, item));
    }
    for (const item of EMPTY_SHOTS) {
      await test.step(item.file, () => take(browser, world, A2, item));
    }
    // OLD is a second state of A1: a new world.
    await world.reset();
    await oldA1(page, world);
    for (const item of OLD_SHOTS) {
      await test.step(item.file, () => take(browser, world, A1, item));
    }
  });
});
