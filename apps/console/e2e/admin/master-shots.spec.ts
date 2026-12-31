// The screenshots of the master-data pages for the pull request (R1-107 Task 9): the list, the row,
// the add form with errors and the page "make inactive" in Light and Dark, at 1366 px and 375 px. The
// test runs only with R1_107_SCREENS, and it is not a pixel baseline. The data is synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayCookies } from '../helpers';
import { expect, test } from './fixtures';
import { hydrated, masterWorld } from './master-world';
import { E2E_ORIGIN } from './ports';

const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-107/', import.meta.url));

const PAGES: readonly { name: string; path: string; sendEmpty?: string }[] = [
  { name: 'list', path: '/master-data/police-stations?q=tp' },
  { name: 'row', path: '/master-data/police-stations/TP111' },
  { name: 'add-errors', path: '/master-data/police-stations/new', sendEmpty: 'Add police station' },
  { name: 'make-inactive', path: '/master-data/subdivisions/TS11/active' },
];

if ((process.env.R1_107_SCREENS ?? '') !== '') {
  const masters = masterWorld();
  test.beforeEach(() => masters.reset());
  test.afterEach(() => masters.reset());

  test('TC-R1-107-64 (screens) the screenshots of the master-data pages', async ({
    browser,
    world,
  }) => {
    test.setTimeout(180_000);
    await mkdir(OUT, { recursive: true });
    await masters.p127();
    await masters.use();
    await world.seed('SA1');
    // 1 login for all pictures: a one-time code is good for 1 login only.
    const signedIn = await browser.newContext({ baseURL: E2E_ORIGIN });
    await world.logIn(await signedIn.newPage(), 'SA1');
    const cookies = await signedIn.cookies();
    await signedIn.close();
    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 375, height: 812 },
    ]) {
      for (const theme of ['light', 'dark'] as const) {
        const context = await browser.newContext({ viewport, baseURL: E2E_ORIGIN });
        try {
          await context.addCookies([...cookies, ...displayCookies({ theme })]);
          const page = await context.newPage();
          for (const { name, path, sendEmpty } of PAGES) {
            await page.goto(path);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
            if (sendEmpty !== undefined) {
              await hydrated(page, sendEmpty);
              await page.getByRole('button', { name: sendEmpty, exact: true }).click();
              await expect(page.locator('.rb-errsum')).toBeFocused();
            }
            await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            const file = `${name}-${theme}-${String(viewport.width)}.png`;
            await page.screenshot({ path: join(OUT, file), fullPage: true });
          }
        } finally {
          await context.close();
        }
      }
    }
  });
}
