// The screenshots of the page layouts for the pull requests of R1-97. There is 1 test for each
// package, so that a package can make its pictures alone: A (home page), B (dashboard), C (inner
// pages), D (password step). Each page opens in Light and Dark, at 1366 px and at 375 px, and shows
// its h1. A test writes the PNG files only when R1_97_SCREENS gives the folder (`before` or
// `after`), so a normal run changes no file. The accounts and the data are synthetic.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testPassword } from '@prb/testing';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { signUpToStep3 } from '../../account/flows';
import { type ThemeName, V375, setDisplayCookies } from '../../helpers';
import { NAMES, card, withRows } from '../applications/applications-world';
import { DE, E_NAME, E_SUBMIT, expect, test } from '../drives/edit-world';
import { SVC_H } from '../drives/apply-world';
import { EDUCATION, W, draftD3 } from '../drives/layout-world';
import { UD, docsDraft } from '../drives/legacy-world';
import {
  CONF,
  PREVIEW,
  V2_PERSONAL,
  bothFiles,
  checkboxes,
  draftD4,
  submitted,
} from '../drives/submit-world';
import { P1, P7, T1, T_DOCS } from '../drives/upload-world';
import { emptyA2, fullA1 } from '../layout-a/world-a';
import { A1, A2, ORIGIN, type AccountInput, type World } from '../world';

const FOLDER = process.env.R1_97_SCREENS;
const WRITE = FOLDER === 'before' || FOLDER === 'after';
const OUT = fileURLToPath(
  new URL(`../../../../../docs/ux/screens/r1-97/${FOLDER ?? 'after'}/`, import.meta.url),
);

const V1366 = { width: 1366, height: 768 };
const WIDTHS = [V1366, V375] as const;
const THEMES: readonly ThemeName[] = ['light', 'dark'];

// The clocks of the test-case file: 0, 1 and 2 drives of drives/ are open.
const C0 = '2025-01-01T06:30:00.000Z';
const C1 = '2024-04-06T06:30:00.000Z';
const C2 = '2024-04-01T06:30:00.000Z';

interface Shot {
  readonly name: string;
  readonly path: string;
  readonly input?: AccountInput;
  /** What the page must show before the picture. */
  readonly ready?: (page: Page) => Promise<void>;
}

async function openContext(browser: Browser, theme: ThemeName): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: V1366,
    deviceScaleFactor: 2,
    baseURL: ORIGIN,
  });
  await setDisplayCookies(context, { theme }, ORIGIN);
  return context;
}

/** Checks the theme and the h1, waits for the fonts and the motion, and writes the picture. */
async function picture(page: Page, name: string, theme: ThemeName): Promise<void> {
  if (theme === 'light') await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  else await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  const file = `${name}-${theme}-${String(page.viewportSize()?.width)}.png`;
  if (WRITE) await page.screenshot({ path: join(OUT, file), fullPage: true });
}

/** The 4 pictures of a page: Light and Dark at 1366 px and at 375 px. */
async function take(browser: Browser, world: World, shot: Shot): Promise<void> {
  await test.step(shot.name, async () => {
    for (const theme of THEMES) {
      const context = await openContext(browser, theme);
      try {
        const page = await context.newPage();
        if (shot.input !== undefined) await world.logIn(page, shot.input);
        for (const viewport of WIDTHS) {
          await page.setViewportSize(viewport);
          await page.goto(shot.path);
          await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
          await shot.ready?.(page);
          await picture(page, shot.name, theme);
        }
      } finally {
        await context.close();
      }
    }
  });
}

async function stepCardShown(page: Page): Promise<void> {
  await expect(page.locator('main .rb-stepcard')).toBeVisible();
}

async function checklistShown(page: Page): Promise<void> {
  await expect(checkboxes(page).first()).toBeVisible();
}

test.describe('the screenshots of the page layouts', () => {
  test.beforeEach(async ({ drives }) => {
    test.setTimeout(300_000);
    if (WRITE) await mkdir(OUT, { recursive: true });
    await drives.seedD4();
  });

  test('TC-R1-97-42 (screens) the home page with 0, 1 and 2 open drives', async ({
    page,
    browser,
    world,
    drives,
  }) => {
    for (const [name, clock] of [
      ['home-0-open', C0],
      ['home-1-open', C1],
      ['home-2-open', C2],
    ] as const) {
      await drives.setClock(clock);
      await take(browser, world, { name, path: '/' });
      await take(browser, world, { name: `${name}-bn`, path: '/bn' });
    }
    await emptyA2(page, world);
    await take(browser, world, { name: 'home-candidate', path: '/', input: A2 });
  });

  test('TC-R1-97-58 (screens) the dashboard: new candidate, draft and applications', async ({
    page,
    browser,
    world,
    drives,
    apply,
    apps,
  }) => {
    await drives.setClock(C0);
    await emptyA2(page, world);
    await take(browser, world, { name: 'dashboard-new', path: '/dashboard', input: A2 });
    await drives.setClock(T1);
    const draft = await draftD3(page, drives, apply, P1);
    // The copy job puts the draft in the summary, which "My applications" and the dashboard read.
    await apps.copy();
    await take(browser, world, { name: 'dashboard-draft', path: '/dashboard', input: draft });
    const { input } = await withRows(page, drives, apps, P1);
    // The draft of the row wbp_si_2024: the dashboard reads its steps.
    expect((await apply.draft(page, 'wbp_si_2024')).status()).toBe(201);
    await take(browser, world, { name: 'dashboard-applications', path: '/dashboard', input });
  });

  test('TC-R1-97-77 (screens) the profile, the advertisements and My applications', async ({
    page,
    browser,
    world,
    drives,
    apps,
  }) => {
    await drives.setClock(T1);
    const input = await drives.cand(page, P1);
    await take(browser, world, { name: 'advertisements', path: '/drives', input });
    await take(browser, world, { name: 'application-start', path: W, input });
    await take(browser, world, { name: 'applications-empty', path: '/applications', input });
    const rows = await withRows(page, drives, apps, P1);
    await take(browser, world, {
      name: 'applications',
      path: '/applications',
      input: rows.input,
      ready: (shown) => expect(card(shown, NAMES.wbp_cons_2024)).toBeVisible(),
    });
    await fullA1(page, world);
    await take(browser, world, { name: 'profile', path: '/profile', input: A1 });
    await take(browser, world, {
      name: 'profile-edit',
      path: '/profile?edit=personal',
      input: A1,
      ready: (shown) => expect(shown.locator('#fatherName')).toBeVisible(),
    });
  });

  test('TC-R1-97-77 (screens) the application steps, the preview and the submitted page', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
    edit,
  }) => {
    await drives.setClock(T1);
    const input = await draftD4(page, drives, apply, upload);
    await take(browser, world, {
      name: 'application-step-1',
      path: `${W}?section=personal`,
      input,
      ready: stepCardShown,
    });
    await take(browser, world, { name: 'preview', path: PREVIEW, input, ready: checklistShown });
    const done = await submitted(page, drives, apply, upload);
    await take(browser, world, { name: 'submitted', path: CONF, input: done });

    // The documents step: the drive t_docs_2024 at its own clock, with no document uploaded yet.
    await drives.setClock(T_DOCS);
    const service = { service_group: 'N', nco: false, msp: false };
    const docs = await docsDraft(page, drives, apply, upload, P7, service);
    await take(browser, world, {
      name: 'documents',
      path: UD,
      input: docs,
      ready: (shown) => expect(shown.locator('table.rb-doctable')).toBeVisible(),
    });

    // The preview of a drive with an edit window (owner answer Q10). The profile is saved at the
    // real time: its education years are after the window of the drive.
    await edit.drive(DE);
    await drives.setClock('');
    const person = await drives.cand(page, P1);
    await edit.moveTo(page, person, E_SUBMIT);
    expect((await apply.draft(page, DE)).status()).toBe(201);
    for (const [index, [section, values]] of (
      [
        ['personal', V2_PERSONAL],
        ['service', SVC_H(3, 0, 0)],
        ['education', EDUCATION],
      ] as const
    ).entries()) {
      const saved = await apply.save(page, section, index + 1, values, DE);
      expect(saved.status(), `${section}: ${await saved.text()}`).toBe(200);
    }
    await bothFiles(page, upload, DE);
    await take(browser, world, {
      name: 'preview-edit-window',
      path: `/drives/${DE}/apply?section=preview`,
      input: person,
      ready: async (shown) => {
        await checklistShown(shown);
        await expect(shown.getByRole('main')).toContainText(E_NAME);
      },
    });
  });

  test('TC-R1-97-86 (screens) the password step of the sign-up', async ({ browser, world }) => {
    for (const [index, theme] of THEMES.entries()) {
      const context = await openContext(browser, theme);
      try {
        const page = await context.newPage();
        await signUpToStep3(page, world, {
          name: 'RIYA DAS',
          dateOfBirth: '2004-05-20',
          mobile: `987662${String(index + 1).padStart(4, '0')}`,
          email: `shots${String(index + 1)}@example.test`,
          password: testPassword('candidate'),
        });
        const field = page.locator('main input[type="password"]').first();
        for (const [name, value] of [
          ['sign-up-password', ''],
          ['sign-up-password-typed', 'x'.repeat(12)],
        ] as const) {
          await field.fill(value);
          for (const viewport of WIDTHS) {
            await page.setViewportSize(viewport);
            await picture(page, name, theme);
          }
        }
      } finally {
        await context.close();
      }
    }
  });
});
