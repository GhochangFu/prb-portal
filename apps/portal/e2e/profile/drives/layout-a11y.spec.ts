// Accessibility of the application screens in layout A (R1-59): axe in the 3 themes, 320 px with
// 120 % text, the keyboard order and the focus, the Bengali page, and no candidate value in the
// browser log and no request to another host.
import { t } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import {
  THEMES,
  V1200,
  V1280,
  V320,
  V390,
  axeViolations,
  backgroundOf,
  setDisplayCookies,
} from '../../helpers';
import { ORIGIN } from '../world';
import { type Apply, P1, P6, T1, expect, test } from './apply-world';
import type { Drives } from './drives-world';
import {
  NAME_BN,
  SAVED,
  W,
  cutTexts,
  draftD1,
  draftD2,
  fillService,
  started,
  stepCard,
  stepper,
} from './layout-world';

type Lang = 'en' | 'bn';
type PageName = 'START' | 'S1' | 'S2' | 'S2E' | 'S3';
const PAGES: readonly PageName[] = ['START', 'S1', 'S2', 'S2E', 'S3'];

function main(page: Page): Locator {
  return page.getByRole('main');
}

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
}

/** The account and the draft of the page (a new account, logged in on `page`). */
async function setUp(page: Page, drives: Drives, apply: Apply, name: PageName): Promise<void> {
  switch (name) {
    case 'START':
      await drives.cand(page, P1);
      return;
    case 'S1':
      await started(page, drives, apply, P6);
      return;
    case 'S2':
    case 'S2E':
      await draftD1(page, drives, apply);
      return;
    case 'S3':
      await draftD2(page, drives, apply);
      return;
  }
}

/** The 5 errors of TC-R1-59-37 (by the values of the controls, in each language). */
async function fiveErrors(page: Page): Promise<void> {
  await page.locator('input[name="service_group"][value="H"]').check();
  await page.locator('#service_years').fill('41');
  await stepCard(page).locator('.rb-stepcard-foot button[type="submit"]').click();
  await expect(main(page).locator('.rb-errsum')).toBeFocused();
}

/** HG8 by the values of the radios (each language). */
async function fillHG8ByValue(page: Page): Promise<void> {
  await page.locator('input[name="service_group"][value="H"]').check();
  await page.locator('input[name="msp"][value="true"]').check();
  await expect(page.locator('#msp_to-day')).toBeVisible();
}

/** Opens the page in the language; S2E gets its 5 errors. */
async function open(page: Page, name: PageName, lang: Lang): Promise<void> {
  await page.goto(`${prefix(lang)}${W}`);
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
  if (name === 'START') {
    // The button is enabled after the hydration; its colours then change in a transition.
    await expect(
      main(page).getByRole('button', { name: t(lang, 'apply.start.button') }),
    ).toBeEnabled();
  }
  if (name === 'S2E') await fiveErrors(page);
}

/** Waits until no CSS transition or animation of the page runs (axe reads the colours). */
async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** On a phone, opens the list of the stepper (not on the start page). */
async function openAllSteps(page: Page, name: PageName, lang: Lang): Promise<void> {
  if (name === 'START') return;
  const button = stepper(page, lang).getByRole('button', { name: t(lang, 'stepper.allSteps') });
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

/** The levels of the headings of main, in the order of the page, that have a skip. */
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

/** The labels of the grids that overlap a grid item of another column, and the cut labels. */
async function labelProblems(page: Page): Promise<string[]> {
  return stepCard(page)
    .locator('.rb-fieldgrid')
    .evaluateAll((grids) =>
      grids.flatMap((grid) => {
        const items = Array.from(grid.children);
        return Array.from(grid.querySelectorAll('.rb-label, .rb-legend')).flatMap((label) => {
          if (label.getClientRects().length === 0) return [];
          const box = label.getBoundingClientRect();
          const own = items.find((item) => item.contains(label));
          const problems: string[] = [];
          for (const item of items) {
            if (item === own) continue;
            const other = item.getBoundingClientRect();
            if (
              box.left < other.right - 0.5 &&
              other.left < box.right - 0.5 &&
              box.top < other.bottom - 0.5 &&
              other.top < box.bottom - 0.5
            ) {
              problems.push(`overlap ${label.textContent}`);
            }
          }
          return problems;
        });
      }),
    );
}

test.describe('accessibility of the application screens in layout A', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  for (const name of PAGES) {
    test(`TC-R1-59-47 axe in Standard, Dark and High contrast (${name})`, async ({
      page,
      context,
      drives,
      apply,
    }) => {
      test.setTimeout(240_000);
      await setUp(page, drives, apply, name);
      for (const theme of THEMES) {
        await setDisplayCookies(context, { theme }, ORIGIN);
        for (const lang of ['en', 'bn'] as const) {
          for (const viewport of [V1280, V390]) {
            const label = `${name} ${theme} ${lang} ${String(viewport.width)}`;
            await page.setViewportSize(viewport);
            await open(page, name, lang);
            // (review) The page has the theme of the cookie (light: no data-theme).
            if (theme === 'light') {
              await expect(page.locator('html'), label).not.toHaveAttribute('data-theme');
            } else {
              await expect(page.locator('html'), label).toHaveAttribute('data-theme', theme);
            }
            if (viewport === V390) await openAllSteps(page, name, lang);
            await settled(page);
            expect.soft(await axeViolations(page), label).toStrictEqual([]);
            await expect.soft(page.locator('h1'), label).toHaveCount(1);
            await expect.soft(page.locator('main#main'), label).toHaveCount(1);
            await expect.soft(page.getByRole('banner'), label).toHaveCount(1);
            await expect.soft(page.getByRole('contentinfo'), label).toHaveCount(1);
            expect.soft(await headingSkips(page), label).toStrictEqual([]);
            const last = main(page).locator('.rb-strip-warning dd');
            const colors = {
              fg: await last.evaluate((element) => getComputedStyle(element).color),
              bg: await last.evaluate(backgroundOf),
            };
            expect.soft(contrastRatio(colors.fg, colors.bg), label).toBeGreaterThanOrEqual(4.5);
            await expect
              .soft(
                main(page)
                  .locator('.rb-strip-warning dt')
                  .getByText(t(lang, 'strip.lastDate'), { exact: true }),
                label,
              )
              .toBeVisible();
          }
        }
      }
    });
  }

  test('TC-R1-59-48 320 px with 120 % text: no content lost, no horizontal scroll', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(240_000);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    for (const name of PAGES) {
      await page.setViewportSize(V1280);
      await setUp(page, drives, apply, name);
      await page.setViewportSize(V320);
      for (const lang of ['en', 'bn'] as const) {
        const label = `${name} ${lang}`;
        await open(page, name, lang);
        if (name === 'S2') await fillHG8ByValue(page);
        await openAllSteps(page, name, lang);
        expect.soft(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
        expect
          .soft(await page.evaluate(() => document.documentElement.scrollWidth), label)
          .toBe(320);
        expect
          .soft(
            await cutTexts(
              page,
              '.rb-label, .rb-legend, h1, h2, h3, button, .rb-strip dt, .rb-strip-value, .rb-hstep-name, .rb-error-msg, .rb-errsum a, .rb-badge',
            ),
            label,
          )
          .toEqual([]);
        const heights = await main(page)
          .locator('form input[type="text"]')
          .evaluateAll((inputs) =>
            inputs
              .filter((input) => input.getClientRects().length > 0)
              .map((input) => input.getBoundingClientRect().height),
          );
        for (const height of heights) expect.soft(height, label).toBeCloseTo(52.8, 0);
      }
    }
  });

  for (const viewport of [V1280, V390]) {
    test(`TC-R1-59-49 keyboard order and focus (${String(viewport.width)} px)`, async ({
      page,
      drives,
      apply,
    }) => {
      await draftD2(page, drives, apply);
      await page.setViewportSize(viewport);
      await page.goto(W);
      await expect(main(page).getByRole('heading', { level: 2, name: 'Education' })).toBeVisible();
      await page.locator('a.rb-skip').focus();
      await page.keyboard.press('Enter');
      const stops: string[] = [];
      for (let index = 0; index < 40; index += 1) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
          const element = document.activeElement as HTMLElement | null;
          if (element === null || element.closest('main') === null) return null;
          const style = getComputedStyle(element);
          const name = (element.querySelector('.rb-hstep-name')?.textContent ?? element.textContent)
            .replace(/\s+/g, ' ')
            .trim();
          const what =
            element.tagName === 'INPUT'
              ? `#${element.id}`
              : `${element.tagName === 'A' ? 'link' : 'button'}:${name}`;
          return { what, outline: `${style.outlineWidth} ${style.outlineStyle}` };
        });
        if (stop === null) break;
        stops.push(stop.what);
        expect.soft(stop.outline, stop.what).toBe('3px solid');
        // (review) The focused control is in the viewport.
        await expect.soft(page.locator(':focus'), stop.what).toBeInViewport();
      }
      const steps =
        viewport === V1280 ? ['link:Personal details', 'link:Service'] : ['button:All steps'];
      expect(stops).toEqual([
        'link:Advertisements',
        ...steps,
        'link:Edit profile',
        '#hs_passed',
        'button:Save and continue',
        'link:Information to applicants',
        'link:How to apply',
        'link:FAQ',
        'link:Raise a query',
      ]);
    });
  }

  test('TC-R1-59-51 Bengali: labels whole, Bengali digits, the right texts', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    await draftD1(page, drives, apply);
    const cases = [
      { viewport: V1280, size: '100' as const },
      { viewport: V1200, size: '120' as const },
      { viewport: V390, size: '100' as const },
    ];
    for (const { viewport, size } of cases) {
      const label = `${String(viewport.width)} ${size}`;
      await setDisplayCookies(context, { size }, ORIGIN);
      await page.setViewportSize(viewport);
      await page.goto(`/bn${W}`);
      await fillHG8ByValue(page);
      await expect(main(page).getByRole('heading', { level: 1 }), label).toHaveText(NAME_BN);
      await expect(stepCard(page).locator('h3'), label).toHaveText([
        t('bn', 'apply.group.advertisement'),
      ]);
      for (const text of [
        'পরিষেবা গোষ্ঠী',
        'পরিষেবা: বছর',
        'নন-কমিশন্ড অফিসার',
        'সামরিক পরিষেবা শুরুর তারিখ',
      ]) {
        // The label text, then the required mark.
        await expect(
          stepCard(page)
            .locator('.rb-label, .rb-legend')
            .filter({ hasText: new RegExp(`^${text}\\s*\\*?$`) }),
          `${label} ${text}`,
        ).toBeVisible();
      }
      const stepText =
        viewport === V390
          ? stepper(page, 'bn').locator('.rb-hstepper-line > span')
          : stepCard(page).locator('.rb-stepcard-step');
      await expect(stepText, label).toBeVisible();
      await expect(stepText, label).toContainText('২');
      await expect(stepText, label).toContainText('৫');
      await expect(stepText, label).not.toHaveText(/[0-9]/);
      const saved = stepCard(page).locator('.rb-stepcard-saved');
      await expect(saved, label).toContainText('১২:০০');
      await expect(saved, label).not.toHaveText(/[0-9]/);
      expect(
        await cutTexts(page, '.rb-label, .rb-legend, .rb-choice span, .rb-hstep-name, .rb-badge'),
        label,
      ).toEqual([]);
      expect(await labelProblems(page), label).toEqual([]);
      expect(await page.evaluate(findReflowProblems, viewport.width), label).toEqual([]);
    }
  });

  test('TC-R1-59-54 no candidate value in the browser log; no third-party request', async ({
    page,
    drives,
  }) => {
    const logs: string[] = [];
    const urls: string[] = [];
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`${error.name} ${error.message}`));
    page.on('request', (request) => urls.push(request.url()));

    const input = await drives.cand(page, P1);
    // TC-R1-59-03: the start goes to step 1.
    await page.goto(W);
    const start = main(page).getByRole('button', { name: 'Start application' });
    await expect(start).toBeEnabled();
    await start.click();
    await expect(page).toHaveURL(`${ORIGIN}${W}?section=personal`);
    await stepCard(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(main(page).getByRole('heading', { level: 2, name: 'Service' })).toBeFocused();
    // TC-R1-59-37: the errors of the check.
    await fiveErrors(page);
    // TC-R1-59-31: the save.
    await page.locator('#service_years').fill('');
    await fillService(page);
    await stepCard(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(main(page).getByRole('heading', { level: 2, name: 'Education' })).toBeFocused();
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);

    for (const word of [
      'ANANYA',
      '1995-06-15',
      '15 June 1995',
      input.mobile,
      '"service_years":3',
    ]) {
      expect(
        logs.filter((text) => text.includes(word)),
        word,
      ).toEqual([]);
    }
    for (const url of urls) {
      if (url.startsWith('data:') || url.startsWith('blob:')) continue;
      expect(new URL(url).origin, url).toBe(ORIGIN);
      expect(url).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
  });
});
