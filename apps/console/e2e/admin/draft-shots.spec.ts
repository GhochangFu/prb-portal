// The screenshots of the pages of the configuration drafts for the pull request (R1-108 Task 8), in
// Light and Dark, at 1366 px and 375 px. The test runs only with R1_108_SCREENS, and it is not a
// pixel baseline. The data is synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { displayCookies } from '../helpers';
import { type DraftPaths, makeDrafts, openConflict, openRefused } from './draft-pages';
import { DRAFTS, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';
import type { World } from './world';

const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-108/', import.meta.url));

type Open = (page: Page, paths: DraftPaths, other: Page) => Promise<unknown>;

const WRITER: readonly (readonly [name: string, open: Open])[] = [
  ['list', (page) => page.goto(DRAFTS)],
  ['start', (page) => page.goto(`${DRAFTS}/new?drive=${R.code}&version=${String(R.version)}`)],
  ['editor', (page, { good }) => page.goto(good)],
  ['editor-errors', (page, { wrong }) => page.goto(`${wrong}?check=1`)],
  ['check', (page, { good }) => page.goto(`${good}?check=1`)],
  ['other-parts', (page, { good }) => page.goto(`${good}/other-parts`)],
  ['discard', (page, { good }) => page.goto(`${good}/discard?error=reason_required`)],
  ['refused', (page, { wrong }) => openRefused(page, wrong)],
  ['conflict', (page, { wrong }, other) => openConflict(page, wrong, other)],
];
const READER: typeof WRITER = [['read-only', (page, { good }) => page.goto(good)]];

if ((process.env.R1_108_SCREENS ?? '') !== '') {
  test.beforeEach(async ({ world }) => {
    await draftWorld(world).reset();
  });
  test.afterEach(async ({ world }) => {
    await draftWorld(world).reset();
  });

  test('TC-R1-108-57 (screens) the screenshots of the configuration drafts', async ({
    browser,
    world,
  }) => {
    test.setTimeout(300_000);
    await mkdir(OUT, { recursive: true });
    const drafts = draftWorld(world);
    await drafts.open();
    // 1 login for all pictures of a person: a one-time code is good for 1 login only.
    const signedIn = async (name: Parameters<World['logIn']>[1]) => {
      const context = await browser.newContext({ baseURL: E2E_ORIGIN });
      const page = await context.newPage();
      await world.logIn(page, name);
      return { context, page };
    };
    const writer = await signedIn('SA1');
    const reader = await signedIn('PA1');
    // The other person of the conflict.
    const second = await signedIn('SA2');
    const paths = await makeDrafts(writer.page, drafts);
    const people = [
      { cookies: await writer.context.cookies(), shots: WRITER },
      { cookies: await reader.context.cookies(), shots: READER },
    ];
    await writer.context.close();
    await reader.context.close();

    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 375, height: 812 },
    ]) {
      for (const theme of ['light', 'dark'] as const) {
        for (const { cookies, shots } of people) {
          const context = await browser.newContext({ viewport, baseURL: E2E_ORIGIN });
          try {
            await context.addCookies([...cookies, ...displayCookies({ theme })]);
            const page = await context.newPage();
            for (const [name, open] of shots) {
              await open(page, paths, second.page);
              await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
              // The 2 plain pages have no console frame.
              if (name !== 'refused' && name !== 'conflict') {
                await page.locator('.rb-display[data-open]').waitFor({ state: 'attached' });
              }
              await page.evaluate(() => document.fonts.ready.then(() => undefined));
              const file = `${name}-${theme}-${String(viewport.width)}.png`;
              await page.screenshot({ path: join(OUT, file), fullPage: true });
            }
          } finally {
            await context.close();
          }
        }
      }
    }
    await second.context.close();
  });
}
