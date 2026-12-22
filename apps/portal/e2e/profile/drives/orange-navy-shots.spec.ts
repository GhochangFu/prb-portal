// The screenshots of the orange and navy look for the pull request (R1-96). The test opens each
// page of docs/ux/screens/r1-96/README.md in Light and Dark, at 1366 px and at 375 px, and checks
// its h1. It writes the PNG files only when R1_96_SCREENS gives the folder (`before` or `after`), so
// a normal run changes no file. The accounts are the synthetic accounts of the e2e world.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import { type ThemeName, V375, setDisplayCookies } from '../../helpers';
import type { AccountInput, World } from '../world';
import { ORIGIN } from '../world';
import { fullA1 } from '../layout-a/world-a';
import { A1 } from '../world';
import { W, draftD3 } from './layout-world';
import { UD, docsDraft } from './legacy-world';
import { P1, P7, T1, T_DOCS, expect, test } from './upload-world';

const FOLDER = process.env.R1_96_SCREENS;
const WRITE = FOLDER === 'before' || FOLDER === 'after';
const OUT = fileURLToPath(
  new URL(`../../../../../docs/ux/screens/r1-96/${FOLDER ?? 'after'}/`, import.meta.url),
);

const V1366 = { width: 1366, height: 768 };
const THEMES: readonly ThemeName[] = ['light', 'dark'];

interface Shot {
  readonly name: string;
  readonly path: string;
  readonly input?: AccountInput;
  /** What the page must show before the picture. */
  readonly ready?: (page: Page) => Promise<void>;
}

async function take(browser: Browser, world: World, shot: Shot): Promise<void> {
  for (const viewport of [V1366, V375]) {
    for (const theme of THEMES) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 2, baseURL: ORIGIN });
      try {
        const page = await context.newPage();
        if (shot.input !== undefined) await world.logIn(page, shot.input);
        await setDisplayCookies(context, { theme }, ORIGIN);
        await page.goto(shot.path);
        if (theme === 'light') await expect(page.locator('html')).not.toHaveAttribute('data-theme');
        else await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
        await shot.ready?.(page);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
        const file = `${shot.name}-${theme}-${String(viewport.width)}.png`;
        if (WRITE) await page.screenshot({ path: join(OUT, file), fullPage: true });
      } finally {
        await context.close();
      }
    }
  }
}

test.describe('the screenshots of the orange and navy look', () => {
  test('TC-R1-96-43 (screens) each page of the screenshots opens', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(300_000);
    if (WRITE) await mkdir(OUT, { recursive: true });
    const shoot = (shot: Shot): Promise<void> =>
      test.step(shot.name, () => take(browser, world, shot));

    await drives.setClock(T1);
    await shoot({ name: 'home', path: '/' });
    await shoot({ name: 'log-in', path: '/log-in' });

    const draft = await draftD3(page, drives, apply, P1);
    await shoot({ name: 'dashboard', path: '/dashboard', input: draft });
    await shoot({ name: 'advertisements', path: '/drives', input: draft });
    await shoot({
      name: 'application-step-1',
      path: `${W}?section=personal`,
      input: draft,
      ready: async (shown) => {
        await expect(shown.locator('.rb-stepcard')).toBeVisible();
      },
    });

    await fullA1(page, world);
    await shoot({
      name: 'profile-edit',
      path: '/profile?edit=personal',
      input: A1,
      ready: async (shown) => {
        await expect(shown.locator('#fatherName')).toBeVisible();
      },
    });

    // The documents step: the drive t_docs_2024 at its own clock, with no document uploaded yet.
    await drives.setClock(T_DOCS);
    const docs = await docsDraft(page, drives, apply, upload, P7, {
      service_group: 'N',
      nco: false,
      msp: false,
    });
    await shoot({
      name: 'documents',
      path: UD,
      input: docs,
      ready: async (shown) => {
        await expect(shown.locator('table.rb-doctable')).toBeVisible();
      },
    });
  });
});
