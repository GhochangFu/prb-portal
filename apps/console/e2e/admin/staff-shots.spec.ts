// The screenshots of the staff account pages for the pull request (R1-106 Task 6, TC-R1-106-38): 6
// pages in Light and Dark, at 1366 px and at 375 px. The test writes the PNG files only when
// R1_106_SCREENS is set. The data is synthetic, and a mask hides the first password.
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { displayCookies } from '../helpers';
import { expect, test } from './fixtures';
import {
  BUTTONS,
  NEW,
  REASON,
  REASON_FIELD,
  actionPath,
  countOf,
  createdBy,
  fillNew,
  openPage,
  staffPage,
  staffPath,
  submitNew,
} from './staff-pages';

const WRITE = (process.env.R1_106_SCREENS ?? '') !== '';
const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-106/', import.meta.url));
const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
];
const SHOT_THEMES = ['light', 'dark'] as const;

async function shot(page: Page, name: string, theme: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  if (!WRITE) return;
  const width = String(page.viewportSize()?.width);
  await page.screenshot({
    path: join(OUT, `${name}-${theme}-${width}.png`),
    fullPage: true,
    mask: [page.locator('main code')],
  });
}

test('TC-R1-106-38 each page of the screenshots opens', async ({ browser, world }) => {
  test.setTimeout(120_000);
  if (WRITE) await mkdir(OUT, { recursive: true });
  // SA1 is the only super admin: the list shows its warning.
  for (const name of ['SA1', 'PA1', 'PA2', 'PU1'] as const) await world.seed(name);
  const { id } = world.seeded('PU1');
  const pages: readonly [string, string, string][] = [
    ['list', '/staff', 'Only 1 super admin can sign in now.'],
    ['account', staffPath(id), BUTTONS.disable],
    ['grant', `${actionPath(id, 'grant')}?code=verification.work`, REASON_FIELD],
    ['confirm', actionPath(id, 'disable'), REASON_FIELD],
    ['new', '/staff/new', NEW.submit],
  ];
  const page = await staffPage(browser, world, 'SA1', { deviceScaleFactor: 2 });
  try {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of SHOT_THEMES) {
        await page.context().addCookies(displayCookies({ theme }));
        for (const [name, path, text] of pages) {
          await openPage(page, path);
          await expect(page.locator('main').getByText(text).first(), path).toBeVisible();
          await shot(page, name, theme);
        }
      }
    }

    // The page /staff/new is open: 1 create for the 4 pictures of the "created" screen.
    await fillNew(page, {
      name: 'NEW ONE',
      email: 'new.one@prb.example.test',
      role: 'prb_user',
      reason: REASON,
    });
    await createdBy(page, () => submitNew(page));
    // The mask of the first password needs this element.
    await countOf(page.locator('main code'), 1);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of SHOT_THEMES) {
        // A reload cannot show this screen again: the attribute of the root layout.
        await page.evaluate((value) => {
          if (value === 'light') document.documentElement.removeAttribute('data-theme');
          else document.documentElement.setAttribute('data-theme', value);
        }, theme);
        await shot(page, 'created', theme);
      }
    }
  } finally {
    await page.context().close();
  }

  // The README of the pictures names each file (when it is on, the pictures are new).
  if (WRITE) return;
  const pictures = (await readdir(OUT).catch(() => [])).filter((file) => file.endsWith('.png'));
  if (pictures.length === 0) return;
  expect(pictures).toHaveLength(24);
  const readme = await readFile(join(OUT, 'README.md'), 'utf8');
  for (const file of pictures) expect(readme, file).toContain(file);
});
