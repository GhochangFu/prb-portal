// The screenshots of the console in the orange and navy look for the pull request (R1-96): the
// sign-in page and the dashboard in Light and Dark, at 1366 px and at 375 px. The test writes the
// PNG files only when R1_96_SCREENS gives the folder (`before` or `after`). The data is synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';

const FOLDER = process.env.R1_96_SCREENS;
const WRITE = FOLDER === 'before' || FOLDER === 'after';
const OUT = fileURLToPath(
  new URL(`../../../../docs/ux/screens/r1-96/${FOLDER ?? 'after'}/`, import.meta.url),
);

test('TC-R1-96-43 (console screens) each page of the screenshots opens', async ({
  browser,
  world,
}) => {
  test.setTimeout(180_000);
  if (WRITE) await mkdir(OUT, { recursive: true });
  await world.seedST();
  await world.setStatistics('kpsi26', [], {
    calculatedAt: new Date(Date.now() - 30_000).toISOString(),
    applications: 165,
    groups: 4,
  });
  await world.seed('PA1');
  // 1 login for all pictures: a one-time code is good for 1 login only.
  const signedIn = await browser.newContext({ baseURL: E2E_ORIGIN });
  await world.logIn(await signedIn.newPage(), 'PA1');
  const cookies = await signedIn.cookies();
  await signedIn.close();
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 375, height: 812 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 2,
        baseURL: E2E_ORIGIN,
      });
      try {
        const page = await context.newPage();
        await context.addCookies([{ name: 'prb_theme', value: theme, url: E2E_ORIGIN }]);
        for (const [name, path] of [
          ['console-sign-in', '/sign-in'],
          ['console-dashboard', '/dashboard?drive=kpsi26'],
        ] as const) {
          if (name === 'console-dashboard') await context.addCookies(cookies);
          await page.goto(path);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const file = `${name}-${theme}-${String(viewport.width)}.png`;
          if (WRITE) await page.screenshot({ path: join(OUT, file), fullPage: true });
        }
      } finally {
        await context.close();
      }
    }
  }
});
