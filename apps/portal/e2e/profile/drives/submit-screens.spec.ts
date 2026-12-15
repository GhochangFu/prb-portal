// The screenshots of the preview and the final submit for the pull request (R1-16). The test opens
// each state of the table of docs/ux/screens/r1-16/README.md in its theme, width and language and
// checks it. It writes the PNG files only when R1_16_SCREENS is 1, so a normal run changes no file.
// The account is the synthetic account P1 of the e2e world (draft D4).
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from '@prb/ui';
import type { Browser, Locator, Page } from '@playwright/test';
import { THEMES, type ThemeName, V1280, V390, setDisplayCookies } from '../../helpers';
import type { AccountInput, World } from '../world';
import { ORIGIN } from '../world';
import { W } from './layout-world';
import {
  CONF,
  PAGES,
  type PageName,
  checkboxes,
  draftD4,
  fillPreview,
  openPreview,
  removeAddress,
  setAccountName,
  submitAndWait,
  submitButton,
  submitByRequest,
} from './submit-world';
import { T1, expect, test } from './upload-world';

const WRITE = process.env.R1_16_SCREENS === '1';
const OUT = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-16/', import.meta.url));

/** The pages of the a11y spec and the 409 profile_changed of TC-R1-16-36. */
type Screen = PageName | 'CHANGED';
type Lang = 'en' | 'bn';
type Width = 'desktop' | 'phone';

const SCREENS: readonly Screen[] = [...PAGES.slice(0, 3), 'CHANGED', ...PAGES.slice(3)];
const FILE: Record<Screen, string> = {
  PREVIEW: 'preview',
  ERRORS: 'errors',
  NOTICE: 'incomplete',
  CHANGED: 'changed',
  CONF: 'submitted',
  READONLY: 'readonly',
};
/** The screens before the submit; the others need the submitted application. */
const DRAFT: ReadonlySet<Screen> = new Set(['PREVIEW', 'ERRORS', 'NOTICE', 'CHANGED']);
/** The synthetic name of the account of P1, and its change by the support desk (TC-R1-16-36). */
const NAME = 'ANANYA MONDAL';
const CHANGED_NAME = 'ANANYA MONDAL DAS';

interface Shot {
  readonly file: string;
  readonly screen: Screen;
  readonly theme: ThemeName;
  readonly width: Width;
  readonly lang: Lang;
}

const SHOTS: readonly Shot[] = SCREENS.flatMap((screen) => [
  ...THEMES.flatMap((theme) =>
    (['desktop', 'phone'] as const).map((width) => ({
      file: `${FILE[screen]}-${theme}-${width}.png`,
      screen,
      theme,
      width,
      lang: 'en' as const,
    })),
  ),
  {
    file: `${FILE[screen]}-bn-light-desktop.png`,
    screen,
    theme: 'light' as const,
    width: 'desktop' as const,
    lang: 'bn' as const,
  },
]);

function main(page: Page): Locator {
  return page.getByRole('main');
}

/** Opens the state of the screen in the language and checks it. */
async function open(page: Page, screen: Screen, lang: Lang, input: AccountInput): Promise<void> {
  const prefix = lang === 'bn' ? '/bn' : '';
  const submit = t(lang, 'preview.submit');
  const place = lang === 'bn' ? 'কলকাতা' : 'Kolkata';
  switch (screen) {
    case 'PREVIEW':
      await openPreview(page, lang);
      await fillPreview(page, place);
      for (const box of await checkboxes(page).all()) await expect(box).toBeChecked();
      return;
    case 'ERRORS':
      // Nothing ticked and no place (TC-R1-16-17).
      await openPreview(page, lang);
      await submitButton(page, submit).click();
      await expect(main(page).locator('.rb-errsum')).toBeFocused();
      return;
    case 'NOTICE': {
      // D5: the profile has no address (profile_incomplete, TC-R1-16-51).
      await openPreview(page, lang);
      await fillPreview(page, place);
      const restore = await removeAddress(input.mobile);
      try {
        expect(await submitAndWait(page, submit)).toBe(409);
      } finally {
        await restore();
      }
      const notice = main(page).locator('div#rb-submit-notice');
      await expect(notice).toBeFocused();
      await expect(notice.getByRole('link')).toHaveAttribute('href', /\/profile$/);
      return;
    }
    case 'CHANGED': {
      // The name of the account changes after the preview was read: 409 profile_changed with the
      // digest of the checklist values, and the preview loads the new values (TC-R1-16-36).
      await openPreview(page, lang);
      await fillPreview(page, place);
      await setAccountName(input.mobile, CHANGED_NAME);
      try {
        expect(await submitAndWait(page, submit)).toBe(409);
        await expect(main(page).locator('#rb-apply-section-title')).toBeFocused();
        await expect(page.locator('#rb-apply-live')).toHaveText(
          t(lang, 'submit.error.profileChanged'),
        );
        // The message is also visible in the notice above the answers (review round 2 fix 1).
        await expect(main(page).locator('#rb-submit-notice')).toHaveText(
          t(lang, 'submit.error.profileChanged'),
        );
        await expect(main(page).locator('#preview-checklist label').first()).toContainText(
          CHANGED_NAME,
        );
        for (const box of await checkboxes(page).all()) await expect(box).not.toBeChecked();
      } finally {
        await setAccountName(input.mobile, NAME);
      }
      return;
    }
    case 'CONF':
      await page.goto(`${prefix}${CONF}`);
      await expect(main(page).locator('#rb-apply-section-title')).toHaveText(
        t(lang, 'submitted.title'),
      );
      return;
    case 'READONLY':
      await page.goto(`${prefix}${W}?section=service`);
      await expect(main(page).locator('#rb-apply-section-title')).toHaveText(
        t(lang, 'submitted.title'),
      );
      await expect(
        main(page).getByRole('button', { name: t(lang, 'submitted.pay') }),
      ).toBeVisible();
      return;
  }
}

async function take(browser: Browser, world: World, input: AccountInput, shot: Shot) {
  const context = await browser.newContext({
    viewport: shot.width === 'desktop' ? V1280 : V390,
    deviceScaleFactor: 2,
    baseURL: ORIGIN,
  });
  try {
    const page = await context.newPage();
    await world.logIn(page, input);
    await setDisplayCookies(context, { theme: shot.theme }, ORIGIN);
    await open(page, shot.screen, shot.lang, input);
    // The standard theme has no attribute.
    if (shot.theme === 'light')
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    else await expect(page.locator('html')).toHaveAttribute('data-theme', shot.theme);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    if (WRITE) await page.screenshot({ path: join(OUT, shot.file), fullPage: true });
  } finally {
    await context.close();
  }
}

test.describe('the screenshots of the preview and the submit', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-16-55 (screens) each state of the screenshots opens in each theme', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(600_000);
    if (WRITE) await mkdir(OUT, { recursive: true });
    const input = await draftD4(page, drives, apply, upload);
    // The screens of the draft first, then the submit, then the screens of the submitted form.
    for (const shot of SHOTS.filter((s) => DRAFT.has(s.screen))) {
      await test.step(shot.file, () => take(browser, world, input, shot));
    }
    await submitByRequest(page);
    for (const shot of SHOTS.filter((s) => !DRAFT.has(s.screen))) {
      await test.step(shot.file, () => take(browser, world, input, shot));
    }
  });
});
