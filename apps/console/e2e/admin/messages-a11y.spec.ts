// The accessibility and the screenshots of the page Messages (R1-114, TC-R1-114-40): axe and the
// reflow in Light and Dark at 1366 px and 375 px, a search with the keyboard only, and 1 picture of
// each state. The test writes the PNG files only when R1_114_SCREENS is set (with
// deviceScaleFactor 2). The data is synthetic.
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { findReflowProblems } from '@prb/ui/testing';
import { displayCookies, expectNoAxeViolations } from '../helpers';
import { press } from './contact-world';
import { expect, test } from './fixtures';
import { resultsHeading, search, signedIn, transitionsDone } from './helpdesk-pages';
import { EMAIL, ENDED, LIVE, MAIL, messageWorld, type MessageSeed } from './message-world';
import { E2E_ORIGIN, UA } from './ports';

const WRITE = (process.env.R1_114_SCREENS ?? '') !== '';
const OUT = fileURLToPath(new URL('../../../../docs/ux/screens/r1-114/', import.meta.url));
const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
];
const LINK: MessageSeed = {
  ...MAIL,
  seconds: -7200,
  subject: 'A long link',
  text: `See https://prb.example.test/${'long'.repeat(40)}`,
};

test.beforeEach(async ({ world }) => {
  await messageWorld(world).reset();
});
test.afterEach(async ({ world }) => {
  await messageWorld(world).reset();
});

// Each state after page.goto('/messages'). `full`: the picture has the whole page.
const STATES: readonly { name: string; open: (page: Page) => Promise<void>; full: boolean }[] = [
  { name: 'empty', open: () => Promise.resolve(), full: true },
  {
    name: 'errors',
    open: async (page) => {
      await press(page, 'Search');
      await expect(page.locator('.rb-errsum')).toBeFocused();
    },
    full: true,
  },
  {
    name: 'results',
    open: async (page) => {
      await search(page, 'Application number', 'KS26000001');
      await expect(page.locator('tbody tr')).toHaveCount(6);
    },
    full: true,
  },
  {
    name: 'no-application',
    open: async (page) => {
      await search(page, 'Application number', 'KS26000099');
      await expect(page.getByText('No application found')).toBeVisible();
    },
    full: true,
  },
  {
    name: 'more',
    open: async (page) => {
      await search(page, 'Mobile number', '9876500002');
      await expect(page.getByText('There are more messages.')).toBeVisible();
      await resultsHeading(page).evaluate((heading) => {
        heading.scrollIntoView({ block: 'start' });
      });
    },
    full: false,
  },
];

test('TC-R1-114-40 no axe violation and no horizontal scroll in each state', async ({
  browser,
  world,
}) => {
  test.setTimeout(300_000);
  if (WRITE) await mkdir(OUT, { recursive: true });
  const messages = messageWorld(world);
  await messages.candidate();
  await messages.save(
    LIVE,
    ENDED,
    MAIL,
    LINK,
    { channel: 'sms', template: 'otp_registration_sms', seconds: -86_400, text: null },
    { ...ENDED, seconds: -9000, status: 'failed', errorCode: 'provider_refused' },
  );
  await messages.many('9876500002', 101);
  const first = await signedIn(browser, world, 'PA1');
  const storageState = await first.context().storageState();
  await first.context().close();
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    storageState,
    deviceScaleFactor: WRITE ? 2 : 1,
  });
  const page = await context.newPage();
  try {
    for (const theme of ['light', 'dark'] as const) {
      await context.addCookies(displayCookies({ theme }));
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport);
        for (const { name, open, full } of STATES) {
          const label = `${name}-${theme}-${String(viewport.width)}`;
          await test.step(label, async () => {
            await page.goto('/messages');
            await open(page);
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            await transitionsDone(page);
            const wide = await page.evaluate(
              () => document.documentElement.scrollWidth > window.innerWidth,
            );
            expect.soft(wide, `${label}: a horizontal scroll`).toBe(false);
            expect.soft(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
            await expectNoAxeViolations(page);
            if (WRITE) {
              await page.screenshot({ path: join(OUT, `${label}.png`), fullPage: full });
            }
          });
        }
      }
    }
  } finally {
    await context.close();
  }
  // The README of the pictures names each file (with WRITE the pictures are new).
  if (WRITE) return;
  const pictures = (await readdir(OUT)).filter((file) => file.endsWith('.png'));
  expect(pictures).toHaveLength(2 * VIEWPORTS.length * STATES.length);
  const readme = await readFile(join(OUT, 'README.md'), 'utf8');
  for (const file of pictures) expect(readme, file).toContain(file);
});

test('TC-R1-114-40 (keyboard) a search with the keyboard only', async ({ browser, world }) => {
  test.setTimeout(90_000);
  await messageWorld(world).save(MAIL);
  const page = await signedIn(browser, world, 'PA1');
  const { keyboard } = page;
  // Tab to the element. Each element on the way has a visible outline.
  const tabTo = async (selector: string): Promise<void> => {
    for (let index = 0; index < 60; index += 1) {
      await keyboard.press('Tab');
      const focus = await page.evaluate((sel) => {
        const active = document.activeElement;
        if (active === null || active === document.body) return null;
        return { found: active.matches(sel), outline: getComputedStyle(active).outlineWidth };
      }, selector);
      expect(focus, `Tab ${String(index + 1)} to ${selector}`).not.toBeNull();
      expect(focus?.outline).not.toBe('0px');
      if (focus?.found === true) return;
    }
    throw new Error(`no focus on ${selector}`);
  };
  try {
    await page.goto('/messages');
    await expect(page.getByRole('main').getByRole('button', { name: 'Search' })).toBeEnabled();
    await tabTo('#message-kind');
    await keyboard.type('E-mail');
    await tabTo('#message-value');
    await keyboard.type(EMAIL);
    await keyboard.press('Enter');
    await expect(resultsHeading(page)).toBeFocused();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await keyboard.press('Tab');
    await expect(page.locator('.rb-table-wrap')).toBeFocused();
  } finally {
    await page.context().close();
  }
});
