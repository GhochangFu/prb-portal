// The screenshots of the upload step with the legacy content for the pull request (R1-60, Task 12).
// The test opens each state of the table of docs/ux/screens/r1-60/README.md in its theme, width and
// language and checks that it shows. It writes the PNG files only when R1_60_SCREENS is 1, so a
// normal run changes no file. The accounts are the synthetic accounts of the e2e world, and the
// pictures are the generated test pictures (no photo or signature of a real person).
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from '@prb/ui';
import type { Browser, Locator, Page } from '@playwright/test';
import { THEMES, type ThemeName, V1280, V390, setDisplayCookies } from '../../helpers';
import type { AccountInput, World } from '../world';
import { ORIGIN } from '../world';
import { draftD3 } from './layout-world';
import {
  U,
  UD,
  card,
  declarationBox,
  docsDraft,
  draftD3F,
  openRules,
  quartersPng,
  rulesWindow,
  tickByApi,
} from './legacy-world';
import { P1, P7, T1, T_DOCS, expect, pdfFile, test } from './upload-world';

const WRITE = process.env.R1_60_SCREENS === '1';
const OUT = fileURLToPath(new URL('../../../../../docs/ux/screens/r1-60/', import.meta.url));

type State = 'step' | 'rules-photo' | 'rules-signature' | 'crop-photo' | 'crop-signature' | 'docs';
type Lang = 'en' | 'bn';
type Width = 'desktop' | 'phone';

interface Shot {
  readonly file: string;
  readonly state: State;
  readonly theme: ThemeName;
  readonly width: Width;
  readonly lang: Lang;
}

const one = (file: string, state: State, width: Width = 'desktop', lang: Lang = 'en'): Shot => ({
  file,
  state,
  theme: 'light',
  width,
  lang,
});

const STEP_SHOTS: readonly Shot[] = [
  ...THEMES.flatMap((theme) =>
    (['desktop', 'phone'] as const).map((width) => ({
      file: `step-${theme}-${width}.png`,
      state: 'step' as const,
      theme,
      width,
      lang: 'en' as const,
    })),
  ),
  one('step-bn-light-desktop.png', 'step', 'desktop', 'bn'),
];

const WINDOW_SHOTS: readonly Shot[] = [
  one('rules-photo-light-desktop.png', 'rules-photo'),
  one('rules-signature-light-desktop.png', 'rules-signature'),
  one('crop-photo-rotated-light-desktop.png', 'crop-photo'),
  one('crop-signature-light-desktop.png', 'crop-signature'),
];

const DOCS_SHOTS: readonly Shot[] = [
  one('docs-light-desktop.png', 'docs'),
  one('docs-light-phone.png', 'docs', 'phone'),
];

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

/** The crop dialog of a kind, by its name. */
function cropDialog(page: Page, kind: 'photo' | 'signature', lang: Lang): Locator {
  const key = kind === 'photo' ? 'upload.crop.title' : 'upload.crop.titleSignature';
  return page.getByRole('dialog', { name: t(lang, key), exact: true });
}

/** Opens the page of the shot and brings it into its state. */
async function open(page: Page, shot: Shot): Promise<void> {
  const lang = shot.lang;
  if (shot.state === 'docs') {
    await page.goto(`${prefix(lang)}${UD}`);
    const table = page.getByRole('main').locator('table.rb-doctable');
    await expect(table).toBeVisible();
    await expect(
      table.getByRole('button', { name: 'Download Caste certificate', exact: true }),
    ).toBeVisible();
    await expect(table).toContainText('Not needed');
    return;
  }
  await page.goto(`${prefix(lang)}${U}`);
  await expect(card(page, 'photo', lang)).toBeVisible();
  await expect(card(page, 'signature', lang)).toBeVisible();
  switch (shot.state) {
    case 'step':
      await expect(declarationBox(page, 'photo')).toBeChecked();
      await expect(declarationBox(page, 'signature')).toBeChecked();
      return;
    case 'rules-photo':
      await openRules(page, 'photo', lang);
      return;
    case 'rules-signature':
      await openRules(page, 'signature', lang);
      await expect(rulesWindow(page, lang)).toBeVisible();
      return;
    case 'crop-photo': {
      await card(page, 'photo', lang).locator('input[type="file"]').setInputFiles(quartersPng());
      const dialog = cropDialog(page, 'photo', lang);
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole('button', { name: t(lang, 'upload.crop.rotateRight'), exact: true })
        .click();
      await expect(dialog.getByText(t(lang, 'upload.crop.printPreview'))).toBeVisible();
      return;
    }
    case 'crop-signature': {
      await card(page, 'signature', lang)
        .locator('input[type="file"]')
        .setInputFiles(quartersPng());
      const dialog = cropDialog(page, 'signature', lang);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(t(lang, 'upload.crop.printPreview'))).toBeVisible();
      return;
    }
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
    await open(page, shot);
    // The standard theme has no attribute.
    if (shot.theme === 'light')
      await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    else await expect(page.locator('html')).toHaveAttribute('data-theme', shot.theme);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
    // A window is shown as the screen shows it; a page in full.
    const isWindow = shot.state !== 'step' && shot.state !== 'docs';
    if (WRITE) await page.screenshot({ path: join(OUT, shot.file), fullPage: !isWindow });
  } finally {
    await context.close();
  }
}

test.describe('the screenshots of the upload step with the legacy content', () => {
  test('TC-R1-60-61 (screens) each state of the screenshots opens', async ({
    page,
    browser,
    world,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(300_000);
    if (WRITE) await mkdir(OUT, { recursive: true });

    // D3F with the 2 ticks, and D3 for the windows (clock T1).
    await drives.setClock(T1);
    const ticked = await draftD3F(page, drives, apply, upload);
    expect((await tickByApi(page, 'photo')).status()).toBe(200);
    expect((await tickByApi(page, 'signature')).status()).toBe(200);
    for (const shot of STEP_SHOTS) {
      await test.step(shot.file, () => take(browser, world, ticked, shot));
    }
    const fresh = await draftD3(page, drives, apply, P1);
    for (const shot of WINDOW_SHOTS) {
      await test.step(shot.file, () => take(browser, world, fresh, shot));
    }

    // t_docs_2024 (clock T_DOCS): P7 (OBC) with the caste certificate uploaded; MSP not needed.
    await drives.setClock(T_DOCS);
    const docs = await docsDraft(page, drives, apply, upload, P7, {
      service_group: 'N',
      nco: false,
      msp: false,
    });
    await page.goto(UD);
    const caste = page
      .getByRole('main')
      .locator('table.rb-doctable tbody tr')
      .filter({ has: page.getByRole('rowheader', { name: 'Caste certificate', exact: true }) });
    await caste.locator('input[type="file"]').setInputFiles(pdfFile(204800, 'caste.pdf'));
    await expect(caste).toContainText('Uploaded', { timeout: 30_000 });
    for (const shot of DOCS_SHOTS) {
      await test.step(shot.file, () => take(browser, world, docs, shot));
    }
  });
});
