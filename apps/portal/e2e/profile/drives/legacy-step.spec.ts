// R1-60 in the browser: the upload step in the R1-59 step card (revamp §6.2 item 4, §6.3), the
// danger warning of the 3-month photo (§8.3), the photo card (§8.1) and the signature card (§8.2)
// with their content in order, their sizes on a desktop and a phone, and the applicant name beside
// the signature preview. Groups A to D of the test-case file.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { V1280, V320, V390, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { SAVED, boxOf, cutTexts, draftD3, stepCard, visibleCount } from './layout-world';
import {
  DP,
  DS,
  PL,
  PM,
  U,
  card,
  closeRules,
  declarationBox,
  draftD3F,
  openRules,
  quartersPng,
} from './legacy-world';
import { P1, T1, expect, test } from './upload-world';

type Lang = 'en' | 'bn';

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

/** Opens U and waits for the 2 cards. */
async function openStep(page: Page, lang: Lang = 'en'): Promise<void> {
  await page.goto(`${prefix(lang)}${U}`);
  await expect(card(page, 'photo', lang)).toBeVisible();
  await expect(card(page, 'signature', lang)).toBeVisible();
}

/** True when the elements are in this DOM order. */
async function inOrder(page: Page, locators: readonly Locator[]): Promise<boolean> {
  const handles = await Promise.all(locators.map((locator) => locator.elementHandle()));
  return page.evaluate(
    (elements) =>
      elements.every(
        (element, index) =>
          index === 0 ||
          ((elements[index - 1] as Node).compareDocumentPosition(element as Node) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
            0,
      ),
    handles,
  );
}

/** Chooses PNG1000 for the photo, crops it with the defaults and waits for the upload. */
async function uploadPhoto(page: Page): Promise<void> {
  const photo = card(page, 'photo');
  await photo.locator('input[type="file"]').setInputFiles(quartersPng());
  const dialog = page.getByRole('dialog', { name: 'Crop the photo' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Use this photo' }).click();
  await expect(dialog).toBeHidden();
  await expect(photo.locator('.rb-upload')).toHaveAttribute('data-state', 'done', {
    timeout: 30_000,
  });
}

/** The px value of a computed style. */
function px(value: string): number {
  return Number.parseFloat(value);
}

async function newAccountContext(context: BrowserContext): Promise<void> {
  await context.clearCookies();
}

test.describe('R1-60 the upload step and its cards', () => {
  test.beforeEach(async ({ drives, page }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-60-01 the upload body in the step card at 1280 px', async ({
    page,
    drives,
    apply,
  }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    const section = page.getByRole('main').getByRole('region', {
      name: 'Photo, signature and documents',
      exact: true,
    });
    await expect(section).toHaveCount(1);
    await expect(section).toHaveClass(/\brb-stepcard\b/);
    await expect(section).toHaveClass(/\brb-compact\b/);
    expect(await section.evaluate((el) => el.tagName)).toBe('SECTION');
    await expect(section.locator('.rb-stepcard-step')).toHaveText('Step 4 of 5');
    const head = section.locator('.rb-stepcard-head');
    const saved = section.locator('.rb-stepcard-saved');
    await expect(saved).toHaveText(SAVED);
    const headBox = await boxOf(head);
    const savedBox = await boxOf(saved);
    expect(headBox.right - savedBox.right).toBeLessThanOrEqual(20);
    expect(headBox.right - savedBox.right).toBeGreaterThanOrEqual(0);

    const body = section.locator('.rb-stepcard-body');
    const first = body.locator(':scope > :first-child');
    await expect(first).toHaveClass(/\brb-notice-danger\b/);
    expect(
      await inOrder(page, [first, card(page, 'photo'), card(page, 'signature')]),
      'warning, photo card, signature card',
    ).toBe(true);
    await expect(body.locator('table')).toHaveCount(0);

    const foot = section.locator('.rb-stepcard-foot');
    await expect(foot.locator('.rb-btn-primary')).toHaveCount(1);
    await expect(foot.getByRole('button', { name: 'Save and continue', exact: true })).toHaveClass(
      /\brb-btn-primary\b/,
    );
    await expect(foot).toContainText('Fields marked * are required.');
    await expect(page.locator('.rb-form-section')).toHaveCount(0);
    expect(await visibleCount(page, SAVED)).toBe(1);
  });

  test('TC-R1-60-02 the saved text follows each change', async ({ page, drives, apply, world }) => {
    test.setTimeout(90_000);
    const input = await draftD3(page, drives, apply);
    await drives.setClock('2024-03-10T06:35:00.000Z');
    await world.logIn(page, input);
    await openStep(page);
    const saved = stepCard(page).locator('.rb-stepcard-saved');
    const check = async (label: string, later: string): Promise<void> => {
      await expect(saved, label).toHaveText(later);
      expect(await visibleCount(page, later), label).toBe(1);
      const holders = await page.evaluate(
        (text) =>
          Array.from(document.querySelectorAll('[role="status"], [aria-live]')).filter((el) =>
            el.textContent.includes(text),
          ).length,
        later,
      );
      expect(holders, label).toBe(1);
      await expect(page.locator('.rb-notice', { hasText: 'Draft saved' }), label).toHaveCount(0);
    };

    // (a) an upload of the photo
    await uploadPhoto(page);
    await check('(a)', 'Draft saved at 12:05 pm');
    // (b) a tick of the photo declaration after the rules window
    await openRules(page, 'photo');
    await closeRules(page);
    // A later clock (lead review): (b) passes only if the tick gives a new saved time.
    await drives.setClock('2024-03-10T06:40:00.000Z');
    const answer = page.waitForResponse(
      (res) => res.request().method() === 'PUT' && res.url().includes('/declarations/photo'),
    );
    await declarationBox(page, 'photo').check();
    expect((await answer).status()).toBe(200);
    await check('(b)', 'Draft saved at 12:10 pm');
  });

  test('TC-R1-60-03 the card sizes are rb-compact', async ({ page, drives, apply }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    for (const viewport of [V1280, V390]) {
      for (const lang of ['en', 'bn'] as const) {
        const where = `${String(viewport.width)} ${lang}`;
        await page.setViewportSize(viewport);
        await openStep(page, lang);
        const plus = lang === 'bn' ? 1 : 0;
        for (const kind of ['photo', 'signature'] as const) {
          const box = card(page, kind, lang);
          const label = `${where} ${kind}`;
          expect(
            await box.evaluate((el) => el.closest('.rb-compact')?.closest('.rb-portal') !== null),
            `${label}: inside .rb-compact inside .rb-portal`,
          ).toBe(true);
          const values = await box.evaluate((el) => {
            const style = getComputedStyle(el);
            const body = el.closest('.rb-stepcard-body') as HTMLElement;
            const bodyStyle = getComputedStyle(body);
            const content =
              body.clientWidth -
              Number.parseFloat(bodyStyle.paddingLeft) -
              Number.parseFloat(bodyStyle.paddingRight);
            const chip = el.querySelector('.rb-chip') as HTMLElement;
            const label = el.querySelector('label.rb-choice span') as HTMLElement;
            return {
              padding: [
                style.paddingTop,
                style.paddingRight,
                style.paddingBottom,
                style.paddingLeft,
              ],
              width: el.getBoundingClientRect().width,
              content,
              body: getComputedStyle(label).fontSize,
              help: getComputedStyle(chip).fontSize,
            };
          });
          for (const pad of values.padding) {
            expect(px(pad), `${label}: card padding`).toBeGreaterThanOrEqual(12);
            expect(px(pad), `${label}: card padding`).toBeLessThanOrEqual(16);
          }
          expect(Math.abs(values.width - values.content), `${label}: full row`).toBeLessThanOrEqual(
            1,
          );
          if (viewport === V1280) {
            expect(px(values.body), `${label}: body text`).toBeCloseTo(14 + plus, 1);
            expect(px(values.help), `${label}: help text`).toBeCloseTo(11.5 + plus, 1);
          } else {
            expect(px(values.body), `${label}: body text`).toBeCloseTo(16 + plus, 1);
          }
          const min = viewport === V1280 ? 24 : 44;
          const targets = await box
            .locator('button, a, label.rb-btn, label.rb-choice, summary')
            .evaluateAll((elements) =>
              elements
                .filter((el) => el.getClientRects().length > 0)
                .map((el) => {
                  const r = el.getBoundingClientRect();
                  return { text: el.textContent.trim(), w: r.width, h: r.height };
                }),
            );
          expect(targets.length, `${label}: targets`).toBeGreaterThanOrEqual(3);
          for (const target of targets) {
            expect(target.w, `${label}: ${target.text} width`).toBeGreaterThanOrEqual(min - 0.5);
            expect(target.h, `${label}: ${target.text} height`).toBeGreaterThanOrEqual(min - 0.5);
          }
        }
      }
    }
  });

  test('TC-R1-60-05 the danger warning about the 3-month photo', async ({
    page,
    drives,
    apply,
  }) => {
    await draftD3(page, drives, apply);
    for (const lang of ['en', 'bn'] as const) {
      await openStep(page, lang);
      const first = stepCard(page).locator('.rb-stepcard-body > :first-child');
      await expect(first, lang).toHaveClass(/\brb-notice-danger\b/);
      await expect(first, lang).toHaveText(t(lang, 'upload.warning.recentPhoto'));
      await expect(first.locator('svg[aria-hidden="true"]'), lang).toHaveCount(1);
      await expect(first, lang).not.toHaveAttribute('role');
      await expect(first, lang).not.toHaveAttribute('aria-live');
      expect(await inOrder(page, [first, card(page, 'photo', lang)]), lang).toBe(true);
      if (lang === 'en') {
        for (const fact of ['3 months', 'compares', 'rejected']) {
          await expect(first).toContainText(fact);
        }
      } else {
        const text = await first.innerText();
        expect(text).toContain('৩');
        expect(text).not.toMatch(/[0-9]/);
      }
    }
  });

  test('TC-R1-60-06 the photo card content in order', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    const photo = card(page, 'photo');
    const heading = photo.getByRole('heading', {
      level: 3,
      name: 'Photograph (required)',
      exact: true,
    });
    await expect(heading).toBeVisible();
    await expect(heading.locator('.rb-req')).toHaveAttribute('aria-hidden', 'true');
    const alt = photo.locator('.rb-upload-card-alt');
    await expect(alt).toHaveText('ছবি');
    await expect(alt).toHaveAttribute('lang', 'bn');
    const chips = photo.locator('.rb-chip');
    await expect(chips).toHaveText([
      'JPEG',
      '10 KB to 50 KB',
      '138 × 177 pixels',
      '3.5 cm × 4.5 cm',
    ]);
    const line = photo.getByText(
      'Face forward, eyes open, no head covering, no dark glasses, background in clear contrast.',
      { exact: true },
    );
    await expect(line).toBeVisible();
    const choose = photo.locator('label.rb-btn', { hasText: 'Choose photo' });
    await expect(choose).toBeVisible();
    const rules = photo.getByRole('button', { name: 'See the rules and samples', exact: true });
    await expect(rules).toBeVisible();
    const box = photo.getByRole('checkbox', { name: DP, exact: true });
    await expect(box).not.toBeChecked();
    await expect(box).toBeDisabled();
    const details = photo.locator('details');
    await expect(details).toHaveAttribute('open', '');
    await expect(details.locator('summary')).toHaveText('Photo rules');
    await expect(details.locator('li')).toHaveCount(9);
    const caution = photo.locator('.rb-notice-warning');
    await expect(caution.locator('strong')).toHaveText('Caution:');
    expect(
      await inOrder(page, [
        heading,
        alt,
        chips.first(),
        line,
        choose,
        rules,
        box,
        details,
        caution,
      ]),
    ).toBe(true);
  });

  test('TC-R1-60-11 the signature card content in order', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    const sign = card(page, 'signature');
    const heading = sign.getByRole('heading', {
      level: 3,
      name: 'Full signature in longhand (required)',
      exact: true,
    });
    await expect(heading).toBeVisible();
    const alt = sign.locator('.rb-upload-card-alt');
    await expect(alt).toHaveText(t('bn', 'upload.signature.title'));
    const chips = sign.locator('.rb-chip');
    await expect(chips).toHaveText([
      'JPEG',
      '10 KB to 30 KB',
      '350 × 90 pixels',
      '9.2 cm × 2.4 cm',
    ]);
    const choose = sign.locator('label.rb-btn', { hasText: 'Choose signature' });
    await expect(choose).toBeVisible();
    const rules = sign.getByRole('button', { name: 'See the rules and samples', exact: true });
    const box = sign.getByRole('checkbox', { name: DS, exact: true });
    await expect(box).not.toBeChecked();
    await expect(box).toBeDisabled();
    const details = sign.locator('details');
    await expect(details).toHaveAttribute('open', '');
    await expect(details.locator('summary')).toHaveText('Signature rules');
    await expect(details.locator('li')).toHaveCount(2);
    const caution = sign.locator('.rb-notice-warning');
    await expect(caution.locator('strong')).toHaveText('Caution:');
    expect(
      await inOrder(page, [heading, alt, chips.first(), choose, rules, box, details, caution]),
    ).toBe(true);
  });

  test('TC-R1-60-09 "Choose photo" becomes "Replace photo"', async ({ page, drives, apply }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    await openStep(page);
    await uploadPhoto(page);
    const photo = card(page, 'photo');
    const img = photo.locator('img.rb-file-preview');
    await expect(img).toHaveAttribute('width', '138');
    await expect(img).toHaveAttribute('height', '177');
    await expect(photo.locator('.rb-upload-file')).toBeVisible();
    const replace = photo.locator('label.rb-btn', { hasText: 'Replace photo' });
    await expect(replace).toBeVisible();
    await expect(photo.locator('label.rb-btn', { hasText: 'Choose photo' })).toHaveCount(0);
    await expect(photo.getByRole('button', { name: 'Remove' })).toHaveCount(0);
    expect(
      await inOrder(page, [
        photo.getByRole('heading', { level: 3 }),
        photo.locator('.rb-chip').first(),
        replace,
        photo.getByRole('button', { name: 'See the rules and samples', exact: true }),
        declarationBox(page, 'photo'),
        photo.locator('details'),
        photo.locator('.rb-notice-warning'),
      ]),
    ).toBe(true);
  });

  test('TC-R1-60-10 the photo card on a phone and at 320 px with A+', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    const cases = [
      { label: '(a) 390', viewport: V390, size: undefined },
      { label: '(b) 320 A+', viewport: V320, size: '120' as const },
    ];
    for (const { label, viewport, size } of cases) {
      if (size !== undefined) await setDisplayCookies(context, { size }, ORIGIN);
      await page.setViewportSize(viewport);
      for (const lang of ['en', 'bn'] as const) {
        const where = `${label} ${lang}`;
        await openStep(page, lang);
        expect(await cutTexts(page, '.rb-chip'), `${where}: cut chips`).toEqual([]);
        const photo = card(page, 'photo', lang);
        const choose = await boxOf(
          photo.locator('label.rb-btn', { hasText: t(lang, 'upload.choosePhoto') }),
        );
        expect(choose.width, `${where}: choose`).toBeGreaterThanOrEqual(43.5);
        expect(choose.height, `${where}: choose`).toBeGreaterThanOrEqual(43.5);
        const target = await boxOf(photo.locator('label.rb-choice'));
        expect(target.width, `${where}: checkbox target`).toBeGreaterThanOrEqual(43.5);
        expect(target.height, `${where}: checkbox target`).toBeGreaterThanOrEqual(43.5);
        expect(await page.evaluate(findReflowProblems, viewport.width), `${where}: reflow`).toEqual(
          [],
        );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${where}: scroll width`,
        ).toBe(viewport.width);
      }
    }
  });

  test('TC-R1-60-14 the applicant name beside the signature preview', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    const note = 'Check that the signature matches the name in your application.';
    const nameOf = (): Locator => card(page, 'signature').locator('.rb-upload-namecheck');

    // (a) P1 with D3F: the name and the note beside the preview
    await draftD3F(page, drives, apply, upload);
    await openStep(page);
    await expect(nameOf()).toContainText('Applicant name: ANANYA MONDAL');
    await expect(nameOf()).toContainText(note);
    const preview = card(page, 'signature').locator('.rb-upload-thumb');
    await expect(preview.locator('img')).toBeVisible();
    const thumb = await boxOf(preview);
    const name = await boxOf(nameOf());
    expect(name.left, '(a) the name is at the right of the preview').toBeGreaterThanOrEqual(
      thumb.right,
    );
    expect(name.top, '(a) the name is beside the preview').toBeLessThan(thumb.bottom);

    // (b) PM with a checked signature
    await newAccountContext(context);
    await draftD3F(page, drives, apply, upload, PM);
    await openStep(page);
    await expect(nameOf().locator('.rb-upload-name')).toHaveText('Applicant name: MD. ABC DEF');

    // (c) PL at 320 px with A+
    await newAccountContext(context);
    await draftD3F(page, drives, apply, upload, PL);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    await page.setViewportSize(V320);
    await openStep(page);
    await expect(nameOf().locator('.rb-upload-name')).toHaveText(
      `Applicant name: ${String(PL.name)}`,
    );
    expect(await cutTexts(page, '.rb-upload-name'), '(c) cut').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), '(c)').toBe(320);

    // (d) P1 with D3: the name and the note show with no preview
    await newAccountContext(context);
    await page.setViewportSize(V1280);
    await draftD3(page, drives, apply, P1);
    await openStep(page);
    await expect(card(page, 'signature').locator('img')).toHaveCount(0);
    await expect(nameOf()).toContainText('Applicant name: ANANYA MONDAL');
    await expect(nameOf()).toContainText(note);
  });
});
