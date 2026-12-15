// R1-60 in the browser: the rules and samples window (revamp §8.4, lead decision L7): the tab of
// its card, the samples and the applicant name, the inert page behind it, the focus trap, Escape
// only for its own dialog, the window on a phone in Bengali with A+, and the declaration checkbox
// that is disabled until the window closed (§8.1, L5). Groups E and F of the test-case file.
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V1280, V320, V390, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { boxOf, cutTexts, draftD3 } from './layout-world';
import {
  U,
  card,
  closeRules,
  declarationBox,
  declarationPuts,
  draftD3F,
  openRules,
  rulesWindow,
} from './legacy-world';
import { T1, expect, test } from './upload-world';

type Lang = 'en' | 'bn';

const PHOTO_RULES = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
  t('en', `upload.photo.rule${n as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`),
);

async function openStep(page: Page, lang: Lang = 'en'): Promise<void> {
  await page.goto(`${lang === 'bn' ? '/bn' : ''}${U}`);
  await expect(card(page, 'photo', lang)).toBeVisible();
}

/** The visible tab panel of the window. */
function panel(dialog: Locator): Locator {
  return dialog.locator('[role="tabpanel"]:not([hidden])');
}

test.describe('R1-60 the rules and samples window', () => {
  test.beforeEach(async ({ drives, page }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-60-15 the window opens on the tab of its card', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    const save = page.getByRole('button', { name: 'Save and continue', exact: true });
    await save.scrollIntoViewIfNeeded();
    const saveBox = await boxOf(save);

    // (a) the photo card
    await openRules(page, 'photo');
    const dialog = rulesWindow(page);
    await expect(dialog).toHaveCount(1);
    expect(await dialog.evaluate((el) => el.matches(':modal'))).toBe(true);
    const tabs = dialog.getByRole('tablist').getByRole('tab');
    await expect(tabs).toHaveText(['Photo', 'Signature']);
    await expect(dialog.getByRole('tab', { name: 'Photo' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const photo = panel(dialog);
    await expect(photo).toHaveCount(1);
    await expect(photo).toContainText(t('en', 'upload.photo.lead1'));
    await expect(photo).toContainText(t('en', 'upload.photo.lead2'));
    await expect(photo.locator('li')).toHaveText(PHOTO_RULES);
    await expect(
      photo.getByRole('img', { name: t('en', 'sample.photoCorrect.alt'), exact: true }),
    ).toBeVisible();
    await expect(
      photo.getByRole('img', { name: t('en', 'sample.photoMistakes.alt'), exact: true }),
    ).toBeVisible();
    await expect(photo).toContainText('Applicant name: ANANYA MONDAL');

    // The page behind is inert: a click at the place of "Save and continue" does nothing.
    expect(
      await page
        .locator('main')
        .evaluate(
          (el) =>
            el.closest('[inert]') !== null ||
            document.querySelector('dialog[open]')?.matches(':modal') === true,
        ),
    ).toBe(true);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/candidate/v1/')) requests.push(request.url());
    });
    await page.mouse.click(saveBox.left + saveBox.width / 2, saveBox.top + saveBox.height / 2);
    await expect(dialog).toBeVisible();
    await expect(page.locator('.rb-errsum')).toHaveCount(0);
    expect(requests).toEqual([]);

    // (b) close
    await closeRules(page);

    // (c) the signature card
    await openRules(page, 'signature');
    await expect(dialog.getByRole('tab', { name: 'Signature' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const sign = panel(dialog);
    await expect(sign).toContainText(t('en', 'upload.signature.lead1'));
    await expect(sign).toContainText(t('en', 'upload.signature.rule'));
    await expect(sign.locator('li')).toHaveText([
      t('en', 'upload.signature.exampleA'),
      t('en', 'upload.signature.exampleB'),
    ]);
    await expect(
      sign.getByRole('img', { name: t('en', 'sample.signatureCorrect.alt'), exact: true }),
    ).toBeVisible();
    await expect(
      sign.getByRole('img', { name: t('en', 'sample.signatureWrong.alt'), exact: true }),
    ).toBeVisible();
    await expect(sign).toContainText('Applicant name: ANANYA MONDAL');
  });

  test('TC-R1-60-17 the focus trap, Escape and the return of the focus', async ({
    page,
    drives,
    apply,
  }) => {
    await draftD3(page, drives, apply);
    await openStep(page);
    await openRules(page, 'photo');
    const dialog = rulesWindow(page);
    await expect(dialog.getByRole('tab', { name: 'Photo' })).toBeFocused();
    const inside = (): Promise<boolean> =>
      page.evaluate(
        () => document.querySelector('dialog[open]')?.contains(document.activeElement) === true,
      );
    for (let index = 0; index < 20; index += 1) {
      await page.keyboard.press('Tab');
      expect(await inside(), `Tab ${String(index + 1)}`).toBe(true);
    }
    for (let index = 0; index < 20; index += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside(), `Shift+Tab ${String(index + 1)}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const link = page.locator('#rb-upload-photo-rules');
    await expect(link).toBeFocused();
    await expect(link).toHaveCSS('outline-width', '3px');
  });

  test('TC-R1-60-18 Escape acts only for its own dialog', async ({ page, drives, apply }) => {
    await draftD3(page, drives, apply);
    await page.setViewportSize(V390);
    await openStep(page);
    const toggle = page.getByRole('button', { name: 'All steps', exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const url = page.url();
    await openRules(page, 'photo');
    await page.keyboard.press('Escape');
    await expect(rulesWindow(page)).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(page.url()).toBe(url);
    await toggle.focus();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('TC-R1-60-19 the window on a phone, in Bengali, with A+', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD3(page, drives, apply);
    const cases = [
      { label: '390', viewport: V390, size: undefined },
      { label: '320 A+', viewport: V320, size: '120' as const },
    ];
    for (const { label, viewport, size } of cases) {
      if (size !== undefined) await setDisplayCookies(context, { size }, ORIGIN);
      await page.setViewportSize(viewport);
      await openStep(page, 'bn');
      await openRules(page, 'photo', 'bn');
      const dialog = rulesWindow(page, 'bn');
      const box = await boxOf(dialog);
      expect(box.left, `${label}: left`).toBeGreaterThanOrEqual(0);
      expect(box.top, `${label}: top`).toBeGreaterThanOrEqual(0);
      expect(box.right, `${label}: right`).toBeLessThanOrEqual(viewport.width);
      expect(box.bottom, `${label}: bottom`).toBeLessThanOrEqual(viewport.height);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${label}: scroll width`,
      ).toBe(viewport.width);

      // The content scrolls inside the dialog, not the page.
      const body = dialog.locator('.rb-modal-body');
      const sizes = await body.evaluate((el) => [el.scrollHeight, el.clientHeight]);
      expect(sizes[0] ?? 0, `${label}: the body scrolls`).toBeGreaterThan(sizes[1] ?? 0);
      const pageY = await page.evaluate(() => window.scrollY);
      const bodyBox = await boxOf(body);
      await page.mouse.move(bodyBox.left + bodyBox.width / 2, bodyBox.top + bodyBox.height / 2);
      await page.mouse.wheel(0, 300);
      await expect.poll(() => body.evaluate((el) => el.scrollTop), label).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY), `${label}: page`).toBe(pageY);

      const close = await boxOf(
        dialog.getByRole('button', { name: t('bn', 'modal.close'), exact: true }),
      );
      expect(close.top, `${label}: close in view`).toBeGreaterThanOrEqual(0);
      expect(close.right, `${label}: close in view`).toBeLessThanOrEqual(viewport.width);
      expect(close.width, `${label}: close`).toBeGreaterThanOrEqual(43.5);
      expect(close.height, `${label}: close`).toBeGreaterThanOrEqual(43.5);

      await expect(dialog.getByRole('tab')).toHaveText([
        t('bn', 'upload.rules.tabPhoto'),
        t('bn', 'upload.rules.tabSignature'),
      ]);
      for (const tab of ['photo', 'signature'] as const) {
        const where = `${label} ${tab}`;
        await dialog
          .getByRole('tab', {
            name: t('bn', tab === 'photo' ? 'upload.rules.tabPhoto' : 'upload.rules.tabSignature'),
          })
          .click();
        const shown = panel(dialog);
        await expect(shown, where).toContainText(t('bn', `upload.${tab}.lead1`));
        await expect(shown, where).toContainText(t('bn', `upload.${tab}.lead2`));
        await expect(shown.locator('.rb-ruleswin-name'), where).toHaveText(
          t('bn', 'upload.applicantName', { name: 'ANANYA MONDAL' }),
        );
        expect(
          await cutTexts(page, '.rb-ruleswin :is(p, li, [role="tab"], h2)'),
          `${where}: cut`,
        ).toEqual([]);
        const samples = await shown.locator('svg.rb-sample').evaluateAll((svgs) =>
          svgs.map((svg) => {
            const r = svg.getBoundingClientRect();
            const view = (svg as SVGSVGElement).viewBox.baseVal;
            const body = svg.closest('.rb-modal-body') as HTMLElement;
            return {
              width: r.width,
              ratio: r.width / r.height,
              viewRatio: view.width / view.height,
              body: body.clientWidth,
            };
          }),
        );
        expect(samples.length, where).toBe(2);
        for (const sample of samples) {
          expect(sample.width, `${where}: sample width`).toBeLessThanOrEqual(sample.body);
          expect(
            Math.abs(sample.ratio / sample.viewRatio - 1),
            `${where}: sample ratio`,
          ).toBeLessThanOrEqual(0.01);
        }
      }
      await closeRules(page, 'bn');
    }
  });

  test('TC-R1-60-21 the checkbox is disabled until the rules window closed', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    await draftD3F(page, drives, apply, upload);
    await openStep(page);
    const puts = declarationPuts(page);
    const photo = declarationBox(page, 'photo');
    const sign = declarationBox(page, 'signature');

    // (1) both disabled, each with a visible hint
    for (const box of [photo, sign]) {
      await expect(box).toBeDisabled();
      await expect(box).not.toBeChecked();
      const hint = await box.getAttribute('aria-describedby');
      expect(hint).not.toBeNull();
      await expect(page.locator(`#${String(hint)}`)).toBeVisible();
      await expect(page.locator(`#${String(hint)}`)).toHaveText(
        'Open "See the rules and samples" first.',
      );
    }
    await photo.click({ force: true });
    await expect(photo).not.toBeChecked();
    expect(puts).toHaveLength(0);

    // (2) open on Photo and close
    await openRules(page, 'photo');
    await closeRules(page);

    // (3) the photo box is enabled; the signature box stays disabled
    await expect(photo).toBeEnabled();
    await expect(photo).not.toBeChecked();
    await expect(page.locator('#rb-upload-photo-hint')).toHaveCount(0);
    await expect(sign).toBeDisabled();

    // The Signature tab shown before a close enables the signature box too.
    await openRules(page, 'photo');
    await rulesWindow(page).getByRole('tab', { name: 'Signature' }).click();
    await closeRules(page);
    await expect(photo).toBeEnabled();
    await expect(sign).toBeEnabled();
    expect(puts).toHaveLength(0);
  });
});
