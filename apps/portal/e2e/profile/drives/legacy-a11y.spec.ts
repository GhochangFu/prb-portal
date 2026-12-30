// R1-60 in the browser: the accessibility of the upload step with the legacy content (revamp §2
// anti-goals 1 and 4, ux §10): axe in Standard, Dark and High contrast for each state, the text
// contrast of the warning, the cautions, the chips, the status texts and the hint; 320 px with
// 120 % text (the document table as stacked rows); the keyboard order of the step; the Bengali
// page; and no candidate value, file key or link in the browser log. Group K of the test-case file.
import { t } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  THEMES,
  V1280,
  V320,
  V390,
  axeViolations,
  backgroundOf,
  setDisplayCookies,
} from '../../helpers';
import { ORIGIN } from '../world';
import type { Apply } from './apply-world';
import type { Drives } from './drives-world';
import { cutTexts, draftD3 } from './layout-world';
import {
  U,
  UD,
  card,
  closeRules,
  declarationBox,
  docsDraft,
  draftD3F,
  openRules,
  quartersPng,
  tickByApi,
} from './legacy-world';
import {
  DOCS,
  P1,
  P7,
  SVC_H,
  T1,
  T_DOCS,
  expect,
  pdfFile,
  test,
  type Upload,
} from './upload-world';
import { J } from '@prb/files/test-support';

type Lang = 'en' | 'bn';

const SVC_N = { service_group: 'N', nco: false, msp: false };
const SVC_E = { ...SVC_H(5, 0, 0), service_group: 'E' };

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

function main(page: Page): Locator {
  return page.getByRole('main');
}

function cropDialog(page: Page, kind: 'photo' | 'signature', lang: Lang): Locator {
  const key = kind === 'photo' ? 'upload.crop.title' : 'upload.crop.titleSignature';
  return page.getByRole('dialog', { name: t(lang, key), exact: true });
}

async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** The levels of the headings of main, in the order of the page, that have a skip. */
async function headingSkips(page: Page): Promise<string[]> {
  return main(page).evaluate((root) => {
    const skips: string[] = [];
    let last = 0;
    for (const heading of Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
      if (heading.closest('dialog') !== null && heading.closest('dialog[open]') === null) continue;
      const level = Number(heading.tagName.slice(1));
      if (level > last + 1) skips.push(`${heading.tagName} ${heading.textContent}`);
      last = level;
    }
    return skips;
  });
}

/** The text contrast of the first element of the selector (its colour on its background). */
async function contrastOf(page: Page, selector: string): Promise<number> {
  const element = main(page).locator(selector).first();
  await expect(element, selector).toBeVisible();
  const fg = await element.evaluate((el) => getComputedStyle(el).color);
  const bg = await element.evaluate(backgroundOf);
  return contrastRatio(fg, bg);
}

/** Waits for the 2 cards of the step. */
async function cardsShown(page: Page, lang: Lang): Promise<void> {
  await expect(card(page, 'photo', lang)).toBeVisible();
  await expect(card(page, 'signature', lang)).toBeVisible();
}

/** Opens the crop dialog of a kind with PNG1000. */
async function openCrop(page: Page, kind: 'photo' | 'signature', lang: Lang): Promise<Locator> {
  await card(page, kind, lang).locator('input[type="file"]').setInputFiles(quartersPng());
  const dialog = cropDialog(page, kind, lang);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Uploads PDF200 (caste.pdf) for the caste certificate in the table. */
async function uploadCaste(page: Page): Promise<void> {
  const row = main(page)
    .locator('table.rb-doctable tbody tr')
    .filter({ has: page.getByRole('rowheader', { name: 'Caste certificate', exact: true }) });
  await row.locator('input[type="file"]').setInputFiles(pdfFile(204800, 'caste.pdf'));
  await expect(row).toContainText('Uploaded', { timeout: 30_000 });
}

interface State {
  name: string;
  /** The clock of the state. */
  clock: string;
  /** Makes the draft of the state (1 time). */
  setUp(page: Page, drives: Drives, apply: Apply, upload: Upload): Promise<void>;
  /** Opens the page of the state in the language and brings it into the state. */
  open(page: Page, lang: Lang): Promise<void>;
  /** The contrast checks of the state (selectors in main). */
  contrast: readonly string[];
}

const STATES: readonly State[] = [
  {
    name: 'D3 with both checkboxes disabled',
    clock: T1,
    setUp: async (page, drives, apply) => {
      await draftD3(page, drives, apply);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${U}`);
      await cardsShown(page, lang);
      await expect(declarationBox(page, 'photo')).toBeDisabled();
      await expect(declarationBox(page, 'signature')).toBeDisabled();
    },
    contrast: [
      '.rb-stepcard-body > .rb-notice-danger p, .rb-stepcard-body > .rb-notice-danger div',
      '#rb-upload-photo-caution',
      '#rb-upload-signature-caution',
      '.rb-chip',
      '#rb-upload-photo-hint',
    ],
  },
  {
    name: 'the rules window on the photo tab',
    clock: T1,
    setUp: async (page, drives, apply) => {
      await draftD3(page, drives, apply);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${U}`);
      await cardsShown(page, lang);
      await openRules(page, 'photo', lang);
    },
    contrast: [],
  },
  {
    name: 'the rules window on the signature tab',
    clock: T1,
    setUp: async (page, drives, apply) => {
      await draftD3(page, drives, apply);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${U}`);
      await cardsShown(page, lang);
      await openRules(page, 'signature', lang);
    },
    contrast: [],
  },
  {
    name: 'the crop dialog of the photo, rotated',
    clock: T1,
    setUp: async (page, drives, apply) => {
      await draftD3(page, drives, apply);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${U}`);
      await cardsShown(page, lang);
      const dialog = await openCrop(page, 'photo', lang);
      await dialog
        .getByRole('button', { name: t(lang, 'upload.crop.rotateRight'), exact: true })
        .click();
    },
    contrast: [],
  },
  {
    name: 'the crop dialog of the signature',
    clock: T1,
    setUp: async (page, drives, apply) => {
      await draftD3(page, drives, apply);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${U}`);
      await cardsShown(page, lang);
      await openCrop(page, 'signature', lang);
    },
    contrast: [],
  },
  {
    name: 'D3F with the error summary',
    clock: T1,
    setUp: async (page, drives, apply, upload) => {
      await draftD3F(page, drives, apply, upload);
      expect((await tickByApi(page, 'photo')).status()).toBe(200);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${U}`);
      await cardsShown(page, lang);
      await openRules(page, 'signature', lang);
      await closeRules(page, lang);
      await expect(declarationBox(page, 'signature')).toBeEnabled();
      await main(page)
        .getByRole('button', { name: t(lang, 'apply.saveContinue'), exact: true })
        .click();
      await expect(page.locator('.rb-errsum')).toBeFocused();
    },
    contrast: [],
  },
  {
    name: 'the document table with an uploaded document',
    clock: T_DOCS,
    setUp: async (page, drives, apply, upload) => {
      await docsDraft(page, drives, apply, upload, P7, SVC_E);
      await page.goto(UD);
      await uploadCaste(page);
    },
    open: async (page, lang) => {
      await page.goto(`${prefix(lang)}${UD}`);
      await expect(main(page).locator('table.rb-doctable')).toBeVisible();
    },
    contrast: ['.rb-doctable tbody td:nth-of-type(3)', '.rb-doctable caption'],
  },
];

test.describe('R1-60 accessibility of the upload step', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(V1280);
  });

  for (const state of STATES) {
    test(`TC-R1-60-61 (${state.name}) axe in Standard, Dark and High contrast`, async ({
      page,
      context,
      drives,
      apply,
      upload,
    }) => {
      test.setTimeout(120_000);
      await drives.setClock(state.clock);
      await state.setUp(page, drives, apply, upload);
      for (const theme of THEMES) {
        await setDisplayCookies(context, { theme }, ORIGIN);
        for (const lang of ['en', 'bn'] as const) {
          for (const viewport of [V1280, V390]) {
            const label = `${theme} ${lang} ${String(viewport.width)}`;
            await page.setViewportSize(viewport);
            await state.open(page, lang);
            await settled(page);
            expect.soft(await axeViolations(page), label).toStrictEqual([]);
            expect.soft(await headingSkips(page), label).toStrictEqual([]);
            for (const selector of state.contrast) {
              expect
                .soft(await contrastOf(page, selector), `${label} ${selector}`)
                .toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      }
    });
  }

  test('TC-R1-60-62 320 px with 120 % text', async ({ page, context, drives, apply, upload }) => {
    test.setTimeout(120_000);
    const pages = [
      { name: 'D3', state: STATES[0] },
      { name: 'error summary', state: STATES[5] },
      { name: 'documents', state: STATES[6] },
    ];
    for (const { name, state } of pages) {
      if (state === undefined) throw new Error(name);
      await context.clearCookies();
      await page.setViewportSize(V1280);
      await drives.setClock(state.clock);
      await state.setUp(page, drives, apply, upload);
      await setDisplayCookies(context, { size: '120' }, ORIGIN);
      await page.setViewportSize(V320);
      for (const lang of ['en', 'bn'] as const) {
        const label = `${name} ${lang}`;
        await state.open(page, lang);
        await settled(page);
        expect.soft(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
        expect
          .soft(await page.evaluate(() => document.documentElement.scrollWidth), label)
          .toBe(320);
        expect
          .soft(
            await cutTexts(
              page,
              '.rb-doctable td, .rb-doctable tbody th, .rb-chip, .rb-upload-card li, .rb-choice span',
            ),
            label,
          )
          .toEqual([]);
        if (name !== 'documents') continue;
        // Each cell with content is a block with its column name shown; an empty action cell
        // (a document that is not needed) shows nothing.
        const tds = await main(page)
          .locator('.rb-doctable tbody td')
          .evaluateAll((cells) =>
            cells.map((cell) => ({
              empty: cell.childNodes.length === 0,
              display: getComputedStyle(cell).display,
              before: getComputedStyle(cell, '::before').content,
              label: cell.getAttribute('data-label'),
            })),
          );
        expect(tds.length, label).toBe(16);
        for (const td of tds) {
          const what = `${label} ${String(td.label)}`;
          if (td.empty) {
            expect.soft(td.display, what).toBe('none');
            continue;
          }
          expect.soft(td.display, what).toMatch(/^(block|grid|flex)$/);
          expect.soft(td.before, what).toBe(`"${String(td.label)}"`);
        }
        // The column heads are only for a screen reader.
        const heads = await main(page)
          .locator('.rb-doctable thead th')
          .evaluateAll((cells) =>
            cells.map((cell) => {
              const box = cell.getBoundingClientRect();
              return box.width <= 1 && box.height <= 1;
            }),
          );
        expect.soft(heads, label).toEqual([true, true, true, true, true]);
      }
    }
  });

  test('TC-R1-60-63 the keyboard order of the step', async ({ page, drives, apply, upload }) => {
    test.setTimeout(90_000);
    await drives.setClock(T_DOCS);
    await docsDraft(page, drives, apply, upload, P1, SVC_N);
    expect((await upload.apiUpload(page, 'photo', J(138, 177, 20480), DOCS)).status()).toBe(200);
    expect((await upload.apiUpload(page, 'signature', J(350, 90, 15360), DOCS)).status()).toBe(200);
    await page.goto(UD);
    const madhyamik = main(page)
      .locator('table.rb-doctable tbody tr')
      .filter({ has: page.getByRole('rowheader', { name: 'Madhyamik admit card' }) });
    await madhyamik.locator('input[type="file"]').setInputFiles(pdfFile(153600, 'admit.pdf'));
    await expect(madhyamik).toContainText('Uploaded', { timeout: 30_000 });
    await page.reload();
    await cardsShown(page, 'en');
    await openRules(page, 'photo');
    await closeRules(page);
    await expect(declarationBox(page, 'photo')).toBeEnabled();

    // The first element of the step card body takes the focus; then Tab.
    await page.locator('main .rb-stepcard-body').evaluate((body) => {
      body.setAttribute('tabindex', '-1');
      body.focus();
      body.removeAttribute('tabindex');
    });
    const stops: string[] = [];
    for (let index = 0; index < 30; index += 1) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (element === null || element.closest('main') === null) return null;
        const ringed = element.matches('input[type="file"]')
          ? (element.closest('label') ?? element)
          : element;
        const style = getComputedStyle(ringed);
        const text = (
          element.matches('input[type="file"]')
            ? (element.closest('label')?.textContent ?? '')
            : element.textContent
        )
          .replace(/\s+/g, ' ')
          .trim();
        let what: string;
        if (element.matches('input[type="checkbox"]')) what = `checkbox:#${element.id}`;
        else if (element.matches('input[type="file"]')) what = `file:${text}`;
        else {
          // The small picture of a document has no text, only a label (R1-153).
          const name = text === '' ? (element.getAttribute('aria-label') ?? '') : text;
          what = `${element.tagName.toLowerCase()}:${name}`;
        }
        return { what, outline: style.outlineWidth };
      });
      if (stop === null) break;
      stops.push(stop.what);
      expect.soft(stop.outline, stop.what).toBe('3px');
      if (stop.what === 'button:Save and continue') break;
    }
    expect(stops).toEqual([
      'file:Replace photo',
      'button:See the rules and samples',
      'checkbox:#rb-upload-photo-declaration',
      'summary:Photo rules',
      'file:Replace signature',
      'button:See the rules and samples',
      'summary:Signature rules',
      'button:Show a larger view of Madhyamik admit card',
      'button:Download Madhyamik admit card',
      'file:Replace Madhyamik admit card',
      'button:Save and continue',
    ]);

    // Space on the photo checkbox ticks it.
    const box = declarationBox(page, 'photo');
    await box.focus();
    const answer = page.waitForResponse(
      (res) => res.request().method() === 'PUT' && res.url().includes('/declarations/photo'),
    );
    await page.keyboard.press('Space');
    expect((await answer).status()).toBe(200);
    await expect(box).toBeChecked();
  });

  test('TC-R1-60-65 the Bengali page', async ({ page, context, drives, apply, upload }) => {
    test.setTimeout(120_000);
    await drives.setClock(T1);
    await draftD3F(page, drives, apply, upload);
    const sizes = [
      { viewport: V1280, size: '100' as const },
      { viewport: V390, size: '100' as const },
      { viewport: V1280, size: '120' as const },
    ];
    for (const { viewport, size } of sizes) {
      const label = `${String(viewport.width)} ${size}`;
      await setDisplayCookies(context, { size }, ORIGIN);
      await page.setViewportSize(viewport);
      await page.goto(`/bn${U}`);
      await cardsShown(page, 'bn');
      await expect(page.locator('html'), label).toHaveAttribute('lang', 'bn');
      await expect(
        main(page).locator('.rb-stepcard-body > .rb-notice-danger'),
        label,
      ).toContainText(t('bn', 'upload.warning.recentPhoto'));
      for (const kind of ['photo', 'signature'] as const) {
        const box = card(page, kind, 'bn');
        await expect(box.locator('h3'), `${label} ${kind}`).toContainText(
          t('bn', kind === 'photo' ? 'upload.photo.title' : 'upload.signature.title'),
        );
        const chips = await box.locator('.rb-chip').allInnerTexts();
        expect(chips.length, `${label} ${kind} chips`).toBe(4);
        for (const chip of chips) {
          expect.soft(chip, `${label} ${kind} chip`).not.toMatch(/[0-9]/);
        }
        expect.soft(chips.join(' '), `${label} ${kind} chip digits`).toMatch(/[০-৯]/);
        await expect(box, `${label} ${kind} caution`).toContainText(t('bn', 'upload.caution.lead'));
        await expect(box, `${label} ${kind} declaration`).toContainText(
          t('bn', kind === 'photo' ? 'upload.declaration.photo' : 'upload.declaration.signature'),
        );
        await expect(box, `${label} ${kind} rules`).toContainText(
          t('bn', kind === 'photo' ? 'upload.photo.rule1' : 'upload.signature.rule'),
        );
        // No 2 chips overlap.
        const overlaps = await box.locator('.rb-chips').evaluate((list) => {
          const boxes = Array.from(list.children).map((chip) => chip.getBoundingClientRect());
          let count = 0;
          for (const [i, a] of boxes.entries()) {
            for (const b of boxes.slice(i + 1)) {
              if (
                a.left < b.right - 0.5 &&
                b.left < a.right - 0.5 &&
                a.top < b.bottom - 0.5 &&
                b.top < a.bottom - 0.5
              )
                count += 1;
            }
          }
          return count;
        });
        expect.soft(overlaps, `${label} ${kind} overlaps`).toBe(0);
      }
      expect
        .soft(
          await cutTexts(
            page,
            '.rb-chip, .rb-upload-card li, .rb-choice span, .rb-upload-card h3, .rb-upload-card .rb-btn, .rb-notice',
          ),
          label,
        )
        .toEqual([]);
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth), label)
        .toBe(viewport.width);

      // The rules window and the crop dialog.
      await openRules(page, 'photo', 'bn');
      await expect(page.getByRole('tab', { name: t('bn', 'upload.rules.tabPhoto') })).toBeVisible();
      await closeRules(page, 'bn');
      const dialog = await openCrop(page, 'photo', 'bn');
      await expect(dialog, label).toContainText(t('bn', 'upload.crop.helpPhoto'));
      await expect(dialog, label).toContainText(t('bn', 'upload.crop.printPreview'));
      expect.soft(await cutTexts(page, 'dialog[open] button, dialog[open] p'), label).toEqual([]);
      await dialog
        .getByRole('button', { name: t('bn', 'upload.crop.cancel'), exact: true })
        .click();
      await expect(dialog).toBeHidden();
    }

    // The table heads and the status texts of the document table.
    await context.clearCookies();
    await page.setViewportSize(V1280);
    await drives.setClock(T_DOCS);
    await docsDraft(page, drives, apply, upload, P1, SVC_N);
    await page.goto(`/bn${UD}`);
    const table = main(page).locator('table.rb-doctable');
    await expect(table.locator('caption')).toHaveText(t('bn', 'upload.docs.caption'));
    await expect(table.locator('thead th')).toHaveText([
      t('bn', 'upload.docs.colDocument'),
      t('bn', 'upload.docs.colNeeded'),
      t('bn', 'upload.docs.colRules'),
      t('bn', 'upload.docs.colStatus'),
      t('bn', 'upload.docs.colAction'),
    ]);
    await expect(table.locator('tbody td:nth-of-type(3)')).toHaveText([
      t('bn', 'upload.docs.notUploaded'),
      t('bn', 'upload.docs.notNeeded'),
      t('bn', 'upload.docs.notNeeded'),
      t('bn', 'upload.docs.notNeeded'),
    ]);
    expect(await cutTexts(page, '.rb-doctable td, .rb-doctable th')).toEqual([]);
  });

  test('TC-R1-60-67 no candidate value, file key or link in the browser log', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    const messages: string[] = [];
    page.on('console', (message) => {
      messages.push(message.text());
    });
    page.on('pageerror', (error) => {
      messages.push(`${error.name}: ${error.message}\n${error.stack ?? ''}`);
    });

    // TC-R1-60-22: a tick.
    await drives.setClock(T1);
    await draftD3F(page, drives, apply, upload);
    await page.goto(U);
    await cardsShown(page, 'en');
    await openRules(page, 'photo');
    await closeRules(page);
    const ticked = page.waitForResponse((res) => res.url().includes('/declarations/photo'));
    await declarationBox(page, 'photo').check();
    expect((await ticked).status()).toBe(200);

    // TC-R1-60-27: "Save and continue" refuses the missing signature declaration.
    await main(page).getByRole('button', { name: 'Save and continue', exact: true }).click();
    await expect(page.locator('.rb-errsum')).toBeFocused();

    // TC-R1-60-29: a rotated photo.
    const dialog = await openCrop(page, 'photo', 'en');
    await dialog.getByRole('button', { name: 'Rotate right', exact: true }).click();
    const confirm = page.waitForResponse((res) => /\/confirm$/.test(res.url()), {
      timeout: 30_000,
    });
    await dialog.getByRole('button', { name: 'Use this photo', exact: true }).click();
    expect((await confirm).status()).toBe(200);

    // TC-R1-60-40: Download of a document.
    await newAccount(context);
    await drives.setClock(T_DOCS);
    await docsDraft(page, drives, apply, upload, P7, SVC_N);
    await page.goto(UD);
    await uploadCaste(page);
    await Promise.all([
      page.waitForEvent('download'),
      main(page).getByRole('button', { name: 'Download Caste certificate' }).click(),
    ]);

    for (const word of ['ANANYA', 'MONDAL', '1995', 'caste.pdf', 'files/', 'X-Amz-', '"ticked"']) {
      expect(
        messages.filter((message) => message.includes(word)),
        word,
      ).toEqual([]);
    }
  });
});

async function newAccount(context: BrowserContext): Promise<void> {
  await context.clearCookies();
}
