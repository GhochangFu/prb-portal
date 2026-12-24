// The screenshots of the small points of the portal (R1-121 and R1-95). Each page opens in Light and
// Dark, at 1366 px and at 375 px, and shows its h1. The test writes the PNG files only when
// R1_121_SCREENS gives the folder (`before` or `after`), so a normal run changes no file. The
// accounts and the data are synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { type ThemeName, V375, setDisplayCookies } from '../../helpers';
import { T2 } from '../drives/drives-world';
import { DE, E1, E_SUBMIT, expect, test } from '../drives/edit-world';
import { W, draftD2 } from '../drives/layout-world';
import { P1, T1 } from '../drives/upload-world';
import { fullA1 } from '../layout-a/world-a';
import { A1, ORIGIN, type AccountInput } from '../world';

const FOLDER = process.env.R1_121_SCREENS;
const WRITE = FOLDER === 'before' || FOLDER === 'after';
const OUT = fileURLToPath(
  new URL(`../../../../../docs/ux/screens/r1-121/${FOLDER ?? 'after'}/`, import.meta.url),
);
const V1366 = { width: 1366, height: 768 };
const THEMES: readonly ThemeName[] = ['light', 'dark'];
const KP_SI = 'kp_si_2023';

test('TC-R1-121-14 (screens) each changed page in Light and Dark', async ({
  page,
  browser,
  world,
  drives,
  apply,
  edit,
}) => {
  test.setTimeout(300_000);
  if (WRITE) await mkdir(OUT, { recursive: true });

  const take = async (
    name: string,
    path: string,
    input: AccountInput,
    ready: (shown: Page) => Promise<void>,
  ): Promise<void> => {
    for (const theme of THEMES) {
      const context = await browser.newContext({
        viewport: V1366,
        deviceScaleFactor: 2,
        baseURL: ORIGIN,
      });
      try {
        await setDisplayCookies(context, { theme }, ORIGIN);
        const shown = await context.newPage();
        await world.logIn(shown, input);
        for (const viewport of [V1366, V375]) {
          await shown.setViewportSize(viewport);
          await shown.goto(path);
          await shown.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
          await expect(shown.getByRole('heading', { level: 1 })).toBeVisible();
          await ready(shown);
          await shown.evaluate(() => document.fonts.ready.then(() => undefined));
          await expect.poll(() => shown.evaluate(() => document.getAnimations().length)).toBe(0);
          const file = `${name}-${theme}-${String(viewport.width)}.png`;
          if (WRITE) await shown.screenshot({ path: join(OUT, file), fullPage: true });
        }
      } finally {
        await context.close();
      }
    }
  };
  const shows = (selector: string) => (shown: Page) =>
    expect(shown.locator(`main ${selector}`).first()).toBeVisible();

  await drives.seedD4();
  await drives.setClock(T1);
  const ews = await drives.cand(page, { ...P1, category: 'EWS' });
  await take('advertisements-ews', '/drives', ews, shows('article'));
  await take('drive-closed', `/drives/${KP_SI}/apply`, ews, shows('.rb-inner-head'));
  const draft = await draftD2(page, drives, apply);
  await take('step-service', `${W}?section=service`, draft, shows('.rb-choices-inline'));

  await drives.setClock(T2);
  const post = await drives.cand(page, { ...P1, dob: '2000-06-15' });
  expect((await apply.draft(page, KP_SI)).status()).toBe(201);
  expect((await apply.save(page, 'personal', 1, {}, KP_SI)).status()).toBe(200);
  await take('step-post', `/drives/${KP_SI}/apply?section=post`, post, shows('.rb-choices-inline'));

  await fullA1(page, world);
  await take('profile', '/profile', A1, shows('.rb-profile-meter'));

  await drives.setClock(E_SUBMIT);
  await edit.drive(DE);
  const done = await edit.submitted(page, E1);
  await take('submitted', `/drives/${DE}/apply`, done, shows('.rb-submitted a[data-ready="true"]'));
});
