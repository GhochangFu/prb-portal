// The screenshots of the other candidate screens in layout A for the pull request (R1-62, Task 8)
// and of the pair Category of the start page (R1-67). The test opens each page of the table of
// docs/ux/screens/r1-62/README.md in its theme, width and language and checks its h1. It writes
// the PNG files only when R1_62_SCREENS is 1, so a normal run changes no file. The accounts are the
// synthetic accounts of the e2e world.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from '@playwright/test';
import { type ThemeName, V1280, V390, setDisplayCookies } from '../../helpers';
import { P1, T1, expect, test, withRows } from '../applications/applications-world';
import { P2 } from '../drives/drives-world';
import type { AccountInput, World } from '../world';
import { ORIGIN } from '../world';

const WRITE = process.env.R1_62_SCREENS === '1';
const OUT = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-62/', import.meta.url));

/** The account of a page: none (an account page with no session), P1, P2 or P1 with 3 rows. */
type Who = 'none' | 'p1' | 'p2' | 'rows';
type Width = 'desktop' | 'phone';
type Lang = 'en' | 'bn';

interface Shot {
  readonly file: string;
  readonly path: string;
  readonly who: Who;
  readonly width: Width;
  readonly theme: ThemeName;
  readonly lang: Lang;
}

function shot(
  file: string,
  path: string,
  who: Who,
  width: Width,
  theme: ThemeName = 'light',
  lang: Lang = 'en',
): Shot {
  return { file, path, who, width, theme, lang };
}

const SHOTS: readonly Shot[] = [
  shot('drives-light-desktop.png', '/drives', 'p1', 'desktop'),
  shot('drives-light-phone.png', '/drives', 'p1', 'phone'),
  shot('drives-dark-desktop.png', '/drives', 'p1', 'desktop', 'dark'),
  shot('drives-contrast-desktop.png', '/drives', 'p1', 'desktop', 'contrast'),
  shot('drives-cannot-light-desktop.png', '/drives', 'p2', 'desktop'),
  shot('drives-bn-light-desktop.png', '/drives', 'p1', 'desktop', 'light', 'bn'),
  shot('dashboard-light-desktop.png', '/dashboard', 'p1', 'desktop'),
  shot('dashboard-light-phone.png', '/dashboard', 'p1', 'phone'),
  shot('dashboard-bn-light-phone.png', '/dashboard', 'p1', 'phone', 'light', 'bn'),
  shot('log-in-light-desktop.png', '/log-in', 'none', 'desktop'),
  shot('log-in-light-phone.png', '/log-in', 'none', 'phone'),
  shot('sign-up-light-desktop.png', '/sign-up', 'none', 'desktop'),
  shot('sign-up-light-phone.png', '/sign-up', 'none', 'phone'),
  shot('reset-light-desktop.png', '/reset-password', 'none', 'desktop'),
  shot('log-out-light-desktop.png', '/log-out', 'p1', 'desktop'),
  shot('sign-up-done-light-desktop.png', '/sign-up/done', 'p1', 'desktop'),
  shot('change-mobile-light-desktop.png', '/account/change-mobile', 'p1', 'desktop'),
  shot('change-email-light-desktop.png', '/account/change-email', 'p1', 'desktop'),
  shot('applications-light-desktop.png', '/applications', 'rows', 'desktop'),
  shot('applications-light-phone.png', '/applications', 'rows', 'phone'),
  shot('admit-cards-light-desktop.png', '/admit-cards', 'p1', 'desktop'),
  shot('admit-cards-light-phone.png', '/admit-cards', 'p1', 'phone'),
  shot('start-category-light-desktop.png', '/drives/wbp_cons_2024/apply', 'p1', 'desktop'),
  shot('start-category-light-phone.png', '/drives/wbp_cons_2024/apply', 'p1', 'phone'),
];

async function take(
  browser: Browser,
  world: World,
  input: AccountInput | undefined,
  item: Shot,
): Promise<void> {
  const context = await browser.newContext({
    viewport: item.width === 'desktop' ? V1280 : V390,
    deviceScaleFactor: 2,
    baseURL: ORIGIN,
  });
  try {
    const page = await context.newPage();
    if (input !== undefined) await world.logIn(page, input);
    await setDisplayCookies(context, { theme: item.theme }, ORIGIN);
    await page.goto(item.lang === 'bn' ? `/bn${item.path}` : item.path);
    // The standard theme has no attribute.
    if (item.theme === 'light')
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    else await expect(page.locator('html')).toHaveAttribute('data-theme', item.theme);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
    if (item.path.endsWith('/apply')) {
      await expect(page.getByRole('main').locator('dl.rb-strip > div')).toHaveCount(4);
    }
    if (item.path === '/applications') {
      await expect(page.locator('main article')).toHaveCount(3);
    }
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    if (WRITE) await page.screenshot({ path: join(OUT, item.file), fullPage: true });
  } finally {
    await context.close();
  }
}

test.describe('the screenshots of the other screens in layout A', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-62-32 (screens) each page of the screenshots opens', async ({
    page,
    browser,
    world,
    drives,
    apps,
  }) => {
    test.setTimeout(300_000);
    if (WRITE) await mkdir(OUT, { recursive: true });
    const accounts = new Map<Who, AccountInput>([
      ['p1', await drives.cand(page, P1)],
      ['p2', await drives.cand(page, P2)],
      ['rows', (await withRows(page, drives, apps, P1)).input],
    ]);
    for (const item of SHOTS) {
      const input = item.who === 'none' ? undefined : accounts.get(item.who);
      if (item.who !== 'none' && input === undefined) throw new Error(item.who);
      await test.step(item.file, () => take(browser, world, input, item));
    }
  });
});
