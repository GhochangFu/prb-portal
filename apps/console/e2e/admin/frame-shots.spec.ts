// The screenshots of R1-161 (the new frame) for the pull request. It runs only with
// R1_161_SCREENS=<directory>. It also fails when a page scrolls sideways.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';
import { displayCookies } from '../helpers';

const OUT = process.env.R1_161_SCREENS ?? '';
const PAGES: readonly (readonly [string, string])[] = [
  ['dashboard', '/dashboard?drive=kpsi26'],
  ['drives', '/drives'],
  ['drive', '/drives/kp_cons_2024'],
  ['version', '/drives/kp_cons_2024/versions/1'],
  ['staff', '/staff'],
  ['staff-new', '/staff/new'],
  ['audit-log', '/audit-log'],
  ['duplicates', '/duplicates'],
  ['helpdesk', '/helpdesk'],
  ['holds', '/holds'],
  ['contact-requests', '/contact-changes/requests'],
  ['messages', '/messages'],
  ['master-data', '/master-data'],
  ['sign-out', '/sign-out'],
];

if (OUT !== '') {
  test('TC-R1-161-16 (screens) the screenshots of the frame', async ({ browser, world }) => {
    test.setTimeout(600_000);
    await mkdir(OUT, { recursive: true });
    await world.seedST();
    await world.seed('SA1');
    // 1 login for all pictures: a one-time code is good for 1 login only.
    const signedIn = await browser.newContext({ baseURL: E2E_ORIGIN });
    await world.logIn(await signedIn.newPage(), 'SA1');
    const cookies = await signedIn.cookies();
    await signedIn.close();
    const wide: string[] = [];
    for (const [width, height, theme, size] of [
      [1440, 900, 'light', '100'],
      [1440, 900, 'dark', '100'],
      [1024, 768, 'light', '100'],
      [1024, 768, 'contrast', '120'],
      [390, 844, 'light', '100'],
      [390, 844, 'dark', '100'],
      [320, 640, 'light', '120'],
    ] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        baseURL: E2E_ORIGIN,
        // No picture in the middle of a change of colour.
        reducedMotion: 'reduce',
      });
      try {
        await context.addCookies([...cookies, ...displayCookies({ theme, size })]);
        const page = await context.newPage();
        for (const [name, path] of PAGES) {
          await page.goto(path);
          await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const file = `${name}-${String(width)}-${theme}-${size}.png`;
          const extra = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          if (extra > 0) wide.push(`${file}: ${String(extra)} px`);
          await page.screenshot({ path: join(OUT, file) });
        }
      } finally {
        await context.close();
      }
    }
    expect(wide).toEqual([]);
  });
}
