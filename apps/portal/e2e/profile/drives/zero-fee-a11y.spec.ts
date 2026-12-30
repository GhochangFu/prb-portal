// Accessibility of the zero-fee pages (R1-69): the Bengali pages of t_nofee_2024 (the
// confirmation, a step and the drive list) and axe in the 3 themes on the zero-fee confirmation,
// the fee confirmation of wbp_cons_2024, a step of t_nofee_2024 and the drive list with the
// zero-fee card. The test data is synthetic.
import { t } from '@prb/ui';
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { THEMES, V1280, V390, axeViolations, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { cutTexts } from './layout-world';
import { CONF, submitByRequest, submitted } from './submit-world';
import { P1, T1 } from './upload-world';
import {
  T_NOFEE,
  ZW,
  Z_CONF,
  Z_NAME_BN,
  Z_NUMBER,
  Z0,
  expect,
  feePair,
  noZeroRupee,
  test,
} from './zero-fee-world';

type Lang = 'en' | 'bn';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

function panel(page: Page, lang: Lang): Locator {
  return main(page).getByRole('region', { name: t(lang, 'submitted.title'), exact: true });
}

/** Waits until no CSS transition or animation of the page runs (axe reads the colours). */
async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** The headings of main, in the order of the page, whose level skips a level. */
async function headingSkips(page: Page): Promise<string[]> {
  return main(page).evaluate((root) => {
    const skips: string[] = [];
    let last = 0;
    for (const heading of Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
      const level = Number(heading.tagName.slice(1));
      if (level > last + 1) skips.push(`${heading.tagName} ${heading.textContent}`);
      last = level;
    }
    return skips;
  });
}

/** The checks of each Bengali page of TC-R1-69-33. */
async function pageChecks(page: Page, width: number, label: string): Promise<void> {
  await noZeroRupee(page, label);
  expect(await cutTexts(page, '.rb-strip-value, .rb-panel-body p, article p'), label).toEqual([]);
  expect(await page.evaluate(findReflowProblems, width), label).toEqual([]);
}

test.describe('accessibility of the zero-fee pages', () => {
  test.beforeEach(async ({ page, drives, zero }) => {
    await zero.drive();
    await drives.setClock(T_NOFEE);
    await page.setViewportSize(V1280);
  });

  for (const viewport of [V1280, V390]) {
    const width = viewport.width;

    test(`TC-R1-69-33 Bengali pages (${String(width)} px)`, async ({ page, zero }) => {
      await zero.draft(page);
      await submitByRequest(page, Z0);
      await page.setViewportSize(viewport);

      const conf = `/bn${Z_CONF}`;
      await page.goto(conf);
      const box = panel(page, 'bn');
      await expect(box.getByText(t('bn', 'submitted.complete'), { exact: true })).toBeVisible();
      await expect(box.locator('.rb-id')).toHaveText(Z_NUMBER);
      await expect(main(page).getByRole('button', { name: t('bn', 'submitted.pay') })).toHaveCount(
        0,
      );
      await expect(feePair(page)).toHaveCount(0);
      await pageChecks(page, width, conf);

      await page.goto('/bn/drives');
      const card = main(page)
        .locator('article')
        .filter({ has: page.getByRole('heading', { level: 2, name: Z_NAME_BN, exact: true }) });
      await expect(card).toBeVisible();
      await expect(card).not.toContainText(t('bn', 'drives.noFee'));
      await pageChecks(page, width, '/bn/drives');

      // A second account with a draft that is not submitted.
      await page.setViewportSize(V1280);
      await zero.draft(page);
      await page.setViewportSize(viewport);
      const step = `/bn${ZW}?section=personal`;
      await page.goto(step);
      await expect(main(page).locator('#rb-apply-section-title')).toBeVisible();
      await expect(feePair(page)).toHaveCount(0);
      await pageChecks(page, width, step);
    });
  }

  const PAGES = ['Z_CONF', 'CONF', 'Z_PERSONAL', 'DRIVES'] as const;
  for (const name of PAGES) {
    test(`TC-R1-69-34 axe in the 3 themes (${name})`, async ({
      page,
      context,
      drives,
      apply,
      upload,
      zero,
    }) => {
      test.setTimeout(90_000);
      let path: string;
      let ready: (lang: Lang) => Locator;
      switch (name) {
        case 'Z_CONF':
          await zero.draft(page);
          await submitByRequest(page, Z0);
          path = Z_CONF;
          ready = (lang) =>
            main(page)
              .locator('#rb-apply-section-title')
              .filter({
                hasText: t(lang, 'submitted.title'),
              });
          break;
        case 'CONF':
          await drives.setClock(T1);
          await submitted(page, drives, apply, upload);
          path = CONF;
          ready = (lang) =>
            main(page)
              .locator('#rb-apply-section-title')
              .filter({
                hasText: t(lang, 'submitted.title'),
              });
          break;
        case 'Z_PERSONAL':
          await zero.draft(page);
          path = `${ZW}?section=personal`;
          ready = () => main(page).locator('#rb-apply-section-title');
          break;
        case 'DRIVES':
          await drives.cand(page, P1);
          path = '/drives';
          ready = () => main(page).locator('article').first();
          break;
      }
      for (const theme of THEMES) {
        await setDisplayCookies(context, { theme }, ORIGIN);
        for (const lang of ['en', 'bn'] as const) {
          for (const viewport of [V1280, V390]) {
            const label = `${name} ${theme} ${lang} ${String(viewport.width)}`;
            await page.setViewportSize(viewport);
            await page.goto(`${prefix(lang)}${path}`);
            await expect(ready(lang), label).toBeVisible();
            if (theme === 'light') {
              await expect(page.locator('html'), label).not.toHaveAttribute('data-theme');
            } else {
              await expect(page.locator('html'), label).toHaveAttribute('data-theme', theme);
            }
            await settled(page);
            expect.soft(await axeViolations(page), label).toStrictEqual([]);
            await expect.soft(page.locator('h1'), label).toHaveCount(1);
            expect.soft(await headingSkips(page), label).toStrictEqual([]);
            if (name === 'Z_CONF') {
              // The complete text is plain text in a p (no icon and no colour alone).
              await expect
                .soft(
                  panel(page, lang).locator('p', { hasText: t(lang, 'submitted.complete') }),
                  label,
                )
                .toHaveText(t(lang, 'submitted.complete'));
              await expect
                .soft(main(page).getByRole('button', { name: t(lang, 'submitted.pay') }), label)
                .toHaveCount(0);
            }
          }
        }
      }
    });
  }
});
