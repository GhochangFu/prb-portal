// The account screens in layout A (R1-62, revamp §6.5): the new header and footer, and the form in
// 1 card of 480 px (30rem) in a centred column, on a desktop and on a phone, with A+ and at 320 px;
// the error summary of the log-in form inside the card. The account flows do not change
// (TC-R1-62-15: the other specs of this folder). Project `account` (needs the services).
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import { setDisplayCookies, V1280, V320, V390 } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import { fillBirthDate, fillSignUpDetails, otpBoxes } from './flows';
import { N1, expect, test } from './support';

type Lang = 'en' | 'bn';

/** The account pages with no session. */
const OPEN = ['/log-in', '/sign-up', '/reset-password'] as const;
/** The account pages with the session of A1. */
const SESSION = [
  '/sign-up/done',
  '/log-out',
  '/account/change-email',
  '/account/change-mobile',
] as const;

const SESSION_PATH = '/candidate/v1/session';

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

function card(page: Page): Locator {
  return page.locator('main .rb-account-card');
}

function langPath(path: string, lang: Lang): string {
  return lang === 'bn' ? `/bn${path}` : path;
}

async function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
    };
  });
}

/** The content box of the element (its border box less its borders and paddings). */
async function contentOf(
  locator: Locator,
): Promise<{ left: number; right: number; width: number }> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const left = r.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const right = r.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    return { left, right, width: right - left };
  });
}

function near(actual: number, expected: number, label: string, tolerance = 1): void {
  expect(
    Math.abs(actual - expected),
    `${label}: ${String(actual)} / ${String(expected)}`,
  ).toBeLessThanOrEqual(tolerance);
}

/** Waits for the hydration of the header and for the fonts. */
async function loaded(page: Page): Promise<void> {
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page).toHaveURL(`${ORIGIN}${path}`);
  await loaded(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** The card is centred in the content box of main (1 px). */
async function centred(page: Page, label: string): Promise<void> {
  const box = await boxOf(card(page));
  const main = await contentOf(page.locator('main'));
  near(box.left - main.left, main.right - box.right, `${label} centred`);
}

/** The visible controls of main that are not inside the card. */
async function controlsOutside(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('main input, main select, main button, main a.rb-btn'),
    )
      .filter((element) => element.getClientRects().length > 0)
      .filter((element) => getComputedStyle(element).visibility !== 'hidden')
      .filter((element) => element.closest('.rb-account-card') === null)
      .map((element) => `${element.tagName} ${element.textContent.trim()}`),
  );
}

/** The tops of the visible fields of the card (not the parts of a date of birth). */
async function fieldTops(page: Page): Promise<number[]> {
  return card(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>('.rb-field'))
      .filter((element) => element.getClientRects().length > 0)
      .filter((element) => element.parentElement?.closest('.rb-dob') == null)
      .map((element) => element.getBoundingClientRect().top),
  );
}

/** The texts of the elements of the selector in main that are cut. */
async function cutTexts(page: Page, selector: string): Promise<string[]> {
  return page.locator('main').evaluate((root, sel) => {
    const cut: string[] = [];
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(sel))) {
      if (element.getClientRects().length === 0) continue;
      if (
        element.scrollWidth > element.clientWidth + 1 ||
        element.scrollHeight > element.clientHeight + 1
      ) {
        cut.push(element.textContent.trim() || element.outerHTML.slice(0, 80));
      }
    }
    return cut;
  }, selector);
}

async function scrollWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

/** The frame and the card of 1 account page (TC-R1-62-13). */
async function checkPage(page: Page, path: string, lang: Lang, phone: boolean): Promise<void> {
  const label = `${path} ${lang} ${phone ? '390' : '1280'}`;
  await expect(page.getByRole('heading', { level: 1 }), label).toHaveCount(1);
  await expect(page.getByRole('banner'), label).toHaveCount(1);
  await expect(page.locator('main#main'), label).toHaveCount(1);
  await expect(page.getByRole('contentinfo'), label).toHaveCount(1);
  await expect(card(page), label).toHaveCount(1);
  expect(await controlsOutside(page), label).toEqual([]);
  const box = await boxOf(card(page));
  if (!phone) {
    near(box.width, 480, `${label} card width`, 0.5);
    await centred(page, label);
    const tops = await fieldTops(page);
    for (const [index, top] of tops.entries()) {
      for (const other of tops.slice(index + 1)) {
        expect(Math.abs(top - other), `${label} 2 fields on 1 row`).toBeGreaterThan(0.5);
      }
    }
  } else {
    near(box.width, 358, `${label} card width`, 0.5);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(
        await card(page).evaluate(
          (element, name) => getComputedStyle(element).getPropertyValue(`padding-${name}`),
          side,
        ),
        `${label} padding-${side}`,
      ).toBe('12px');
    }
    const heights = await page
      .locator('main input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
      .evaluateAll((inputs) =>
        inputs
          .filter((input) => input.getClientRects().length > 0)
          .map((input) => input.getBoundingClientRect().height),
      );
    for (const height of heights) {
      expect(height, `${label} input height`).toBeGreaterThanOrEqual(44 - 0.5);
    }
    expect(await scrollWidth(page), label).toBe(390);
  }
  const texts = lang === 'bn' ? bn : en;
  if (path === '/sign-up') {
    await expect(
      card(page).locator(`[aria-label="${texts['account.signUp.steps']}"]`),
      label,
    ).toHaveCount(1);
    await expect(card(page).locator('input[name="name"]'), label).toBeVisible();
  }
}

test.describe('the account screens in 1 card', () => {
  test('TC-R1-62-12 log-in in 1 card of 480 px', async ({ page }) => {
    await page.setViewportSize(V1280);
    await open(page, '/log-in');
    const banner = page.getByRole('banner');
    await expect(banner).toHaveCount(1);
    // R1-96: the navy row of 56 px and the orange line of 5 px (no menu bar on this page).
    near((await boxOf(page.locator('.rb-bar'))).height, 61, 'bar height', 0.5);
    await expect(page.locator('.rb-wave')).toHaveCount(0);
    await expect(banner.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
    const footer = page.getByRole('contentinfo');
    await expect(footer).toHaveCount(1);
    await expect(footer.locator('.rb-footer-row')).toHaveCount(2);

    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(card(page)).toHaveCount(1);
    await expect(card(page).locator('form')).toHaveCount(1);
    near((await boxOf(card(page))).width, 480, 'card width', 0.5);
    await centred(page, 'log-in');
    await expect(card(page).locator('#login')).toBeVisible();
    await expect(card(page).locator('label[for="login"]')).toContainText(
      'Mobile number or registration number',
    );
    await expect(card(page).locator('#password')).toBeVisible();
    await expect(card(page).locator('label[for="password"]')).toContainText('Password');
    await expect(card(page).getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
    const content = await contentOf(card(page));
    const fields = card(page).locator('.rb-field');
    await expect(fields).toHaveCount(2);
    for (const index of [0, 1]) {
      near((await boxOf(fields.nth(index))).left, content.left, `field ${String(index)}`, 0.5);
    }
    expect((await boxOf(fields.nth(0))).top).not.toBe((await boxOf(fields.nth(1))).top);
    await expect(card(page).getByRole('link', { name: 'Forgot your password?' })).toBeVisible();
    await expect(card(page)).toContainText(en['account.logIn.help']);
  });

  test('TC-R1-62-13 each account page in the card, desktop and phone', async ({ page, world }) => {
    test.setTimeout(180_000);
    const account = await world.seedAccount(A1);
    for (const lang of ['en', 'bn'] as const) {
      for (const path of OPEN) {
        for (const phone of [false, true]) {
          await page.setViewportSize(phone ? V390 : V1280);
          await open(page, langPath(path, lang));
          await checkPage(page, path, lang, phone);
        }
      }
    }
    await world.logIn(page, A1);
    for (const lang of ['en', 'bn'] as const) {
      for (const path of SESSION) {
        for (const phone of [false, true]) {
          await page.setViewportSize(phone ? V390 : V1280);
          await open(page, langPath(path, lang));
          await checkPage(page, path, lang, phone);
          if (path === '/sign-up/done') {
            await expect(card(page).locator('.rb-id')).toHaveText(account.registrationNo);
          }
        }
      }
    }
  });

  test('TC-R1-62-14 the card with A+ and at 320 px', async ({ page, context, world }) => {
    test.setTimeout(180_000);
    await world.seedAccount(A1);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    const check = async (path: string, lang: Lang): Promise<void> => {
      const label = `${path} ${lang}`;
      await page.setViewportSize(V1280);
      await open(page, langPath(path, lang));
      await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
      near((await boxOf(card(page))).width, 576, `${label} card width`, 0.5);
      expect(
        await cutTexts(page, 'main .rb-label, main .rb-hint, main button, main .rb-otp input'),
        label,
      ).toEqual([]);
      await page.setViewportSize(V320);
      await open(page, langPath(path, lang));
      const main = await contentOf(page.locator('main'));
      near((await boxOf(card(page))).width, main.width, `${label} card width 320`, 0.5);
      expect(await page.evaluate(findReflowProblems, 320), label).toEqual([]);
      expect(await scrollWidth(page), label).toBe(320);
    };
    for (const lang of ['en', 'bn'] as const) {
      for (const path of OPEN) await check(path, lang);
    }

    // The code step of the reset at 320 px: the 6 OTP boxes are on the screen and not cut.
    await page.setViewportSize(V320);
    await open(page, '/reset-password');
    await page.locator('#login').fill(A1.mobile);
    await fillBirthDate(page, A1.dateOfBirth);
    await card(page).getByRole('button', { name: en['account.action.sendOtp'] }).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    for (const box of await otpBoxes(page).all()) {
      const b = await boxOf(box);
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(320);
    }
    expect(await cutTexts(page, '.rb-otp input')).toEqual([]);

    await world.logIn(page, A1);
    for (const lang of ['en', 'bn'] as const) {
      for (const path of SESSION) await check(path, lang);
    }
  });

  test('TC-R1-96-30 TC-R1-96-31 the OTP boxes are 38 px on a desktop and 44 px on a phone', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await open(page, '/reset-password');
    await page.locator('#login').fill(A1.mobile);
    await fillBirthDate(page, A1.dateOfBirth);
    await card(page).getByRole('button', { name: en['account.action.sendOtp'] }).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    for (const [viewport, height] of [
      [V1280, 38],
      [{ width: 768, height: 1024 }, 38],
      [{ width: 767, height: 1024 }, 44],
      [{ width: 375, height: 812 }, 44],
      [V320, 44],
    ] as const) {
      await page.setViewportSize(viewport);
      const label = String(viewport.width);
      for (const box of await otpBoxes(page).all()) {
        const b = await boxOf(box);
        near(b.height, height, `${label} height`, 0.5);
        if (height === 38) near(b.width, 42, `${label} width`, 0.5);
        expect(b.width, label).toBeGreaterThanOrEqual(24);
        await expect(box).toHaveCSS('font-size', '19px');
      }
      expect(await cutTexts(page, '.rb-otp input'), label).toEqual([]);
    }
  });

  test('TC-R1-96-46 the date of birth of the sign-up is locked with the other fields', async ({
    page,
  }) => {
    await fillSignUpDetails(page, N1);
    await card(page).getByRole('button', { name: en['account.action.sendOtp'] }).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    const date = page.locator('.rb-dob');
    for (const part of ['day', 'month', 'year'])
      await expect(page.locator(`#dob-${part}`)).toHaveAttribute('readonly', '');
    await expect(date.locator('.rb-ctl-mark')).toHaveCount(1);
    await expect(page.locator('#dob-year')).toHaveCSS('border-style', 'dashed');
    const year = await page.locator('#dob-year').inputValue();
    expect(year).toMatch(/^\d{4}$/);
    await page.getByRole('button', { name: en['account.action.changeDetails'] }).click();
    await expect(date.locator('.rb-ctl-mark, input[readonly]')).toHaveCount(0);
    await expect(page.locator('#dob-year')).toHaveValue(year);
  });

  test('TC-R1-62-16 error summary in the card; focus after an error', async ({ page }) => {
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === SESSION_PATH) {
        posts.push(request.url());
      }
    });
    for (const viewport of [V1280, V390]) {
      const label = `${String(viewport.width)} px`;
      await page.setViewportSize(viewport);
      await open(page, '/log-in');
      const submit = card(page).getByRole('button', { name: 'Log in', exact: true });
      await expect(submit, label).toBeEnabled();
      await submit.click();
      const summary = card(page).locator('.rb-errsum');
      await expect(summary, label).toBeVisible();
      await expect(summary, label).toBeFocused();
      const before = await summary.evaluate((element) => {
        const first = document.querySelector('#login');
        return first !== null && (element.compareDocumentPosition(first) & 4) !== 0;
      });
      expect(before, label).toBe(true);
      if (viewport === V1280) near((await boxOf(card(page))).width, 480, label, 0.5);
      const links = summary.getByRole('link');
      await expect(links, label).toHaveCount(2);
      for (const [index, id] of ['login', 'password'].entries()) {
        await links.nth(index).click();
        await expect(page.locator(`#${id}`), `${label} ${id}`).toBeFocused();
      }
      await expect(page, label).toHaveTitle(/^Error: /);
    }
    expect(posts).toEqual([]);
  });
});
