// The screenshots of the pages of the configuration drafts for the pull requests (R1-108 Tasks 8 and
// 23), in Light and Dark, at 1366 px and 375 px. The test runs only with R1_108_SCREENS, and it is not a
// pixel baseline. The data is synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { displayCookies } from '../helpers';
import {
  acceptByApi,
  type DraftPaths,
  makeCodesOld,
  makeDrafts,
  makeSendDrafts,
  makeSentDrafts,
  openCodeNeeded,
  openConflict,
  openRefused,
  type SendPaths,
  type SentPaths,
} from './draft-pages';
import { DRAFTS, draftWorld, R } from './draft-world';
import { expect, test } from './fixtures';
import { E2E_ORIGIN } from './ports';
import type { World } from './world';

const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-108/', import.meta.url));

type Paths = DraftPaths & SendPaths & SentPaths;
type Open = (page: Page, paths: Paths, other: Page) => Promise<unknown>;
// The plain pages of the route handlers have no console frame.
const PLAIN = ['refused', 'conflict', 'send-code'];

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
  ['seat-list', (page) => page.goto('/seat-matrix')],
  ['seat-matrix', (page, { good }) => page.goto(`${good}/seat-matrix`)],
  // An empty row for a new kind, and the open tables with an error.
  ['seat-matrix-errors', (page, { matrix }) => page.goto(`${matrix}/seat-matrix?check=1&rows=3`)],
  ['results', (page, { results }) => page.goto(`${results}/results`)],
  ['send', (page, { send }) => page.goto(`${send}/send`)],
  ['send-code', (page, { send }) => openCodeNeeded(page, send)],
  ['send-waits', (page, { queued }) => page.goto(`${queued}?notice=send-saved`)],
  ['send-refused', (page, { refused }) => page.goto(refused)],
];
const READER: typeof WRITER = [
  ['read-only', (page, { good }) => page.goto(good)],
  ['seat-matrix-read-only', (page, { good }) => page.goto(`${good}/seat-matrix`)],
];
// A super admin who changed the draft of the version.
const APPROVER: typeof WRITER = [
  ['version-changed-draft', (page, { changedVersion }) => page.goto(changedVersion)],
  ['version-old-source', (page, { oldSourceVersion }) => page.goto(oldSourceVersion)],
];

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
    test.setTimeout(600_000);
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
    const third = await signedIn('SA3');
    const paths: Paths = {
      ...(await makeDrafts(writer.page, drafts)),
      ...(await makeSendDrafts(writer.page, drafts)),
      ...(await makeSentDrafts([writer.page, second.page, third.page], drafts)),
    };
    await third.context.close();
    // A short list: 4 of the 150 results are left.
    await acceptByApi(writer.page, paths.results, 146);
    await makeCodesOld();
    const people = [
      { cookies: await writer.context.cookies(), shots: WRITER },
      { cookies: await reader.context.cookies(), shots: READER },
      { cookies: await second.context.cookies(), shots: APPROVER },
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
              if (!PLAIN.includes(name)) {
                await page.locator('.rb-console[data-ready]').waitFor({ state: 'attached' });
              }
              await page.evaluate(() => document.fonts.ready.then(() => undefined));
              const file = `${name}-${theme}-${String(viewport.width)}.png`;
              // The version page to its files: the tables below them are of R1-29 and R1-11.
              const end = page.locator('[id="candidates-heading"]');
              const box = name.startsWith('version-') ? await end.boundingBox() : null;
              const clip = box && { x: 0, y: 0, width: viewport.width, height: Math.floor(box.y) };
              await page.screenshot({
                path: join(OUT, file),
                fullPage: true,
                ...(clip === null ? {} : { clip }),
              });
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
