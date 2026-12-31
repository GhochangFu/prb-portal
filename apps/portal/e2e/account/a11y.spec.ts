// The accessibility of all account pages (R1-44 Task 11): axe on each page and state in the 3
// themes (TC-R1-44-79), the keyboard only (TC-R1-44-80), and 320 px and 200 % zoom (TC-R1-44-82).
// The states that need an answer of a service that the test cannot make on demand (an OTP error,
// the bot check, a done text) come from page.route; the other states use the real services.
import { findReflowProblems } from '@prb/ui/testing';
import type { BrowserContext, Page, Route } from '@playwright/test';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import { axeViolations, setDisplayCookies, THEMES, V1280, V320, type ThemeName } from '../helpers';
import { A1, ORIGIN } from '../profile/world';
import { fillBirthDate, otpBoxes } from './flows';
import { codeFor, expect, firstNumberToday, N1, test } from './support';

type Lang = 'en' | 'bn';
type Key = keyof typeof en;

const OTP_REQUEST = '/candidate/v1/otp/request';
const OTP_VERIFY = '/candidate/v1/otp/verify';
const CHALLENGE = '/candidate/v1/bot-check/challenge';
const RESET_OTP = '/candidate/v1/password-reset/otp';
const RESET_VERIFY = '/candidate/v1/password-reset/verify';
const RESET_COMPLETE = '/candidate/v1/password-reset/complete';
const CONTACT_OTP = '/candidate/v1/account/contact-change/otp';
const CONTACT_VERIFY = '/candidate/v1/account/contact-change/verify';
const CONTACT_CHANGE = '/candidate/v1/account/contact-change';
const SESSION = '/candidate/v1/session';
const SENT = { expiresInSeconds: 600, resendAfterSeconds: 60 };
const VERIFIED = { verified: true, verificationToken: 'token-of-the-a11y-test' };

function t(lang: Lang, key: Key): string {
  return (lang === 'bn' ? bn : en)[key];
}

// The text of a wrong SMS code before the number of the tries left.
function wrongCodeText(lang: Lang): string {
  return t(lang, 'account.error.otpWrongSms').split('{n}')[0] ?? '';
}

function path(lang: Lang, route: string): string {
  return lang === 'bn' ? `/bn${route}` : route;
}

function mainButton(page: Page, lang: Lang, key: Key) {
  return page.getByRole('main').getByRole('button', { name: t(lang, key), exact: true });
}

// Answers each request of the path with the status and the JSON body.
async function answer(page: Page, route: string, status: number, body?: unknown): Promise<void> {
  await page.route(`**${route}`, (r: Route) =>
    r.fulfill({
      status,
      contentType: 'application/json',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

// Holds each request of the path: no answer comes.
async function hold(page: Page, route: string): Promise<void> {
  await page.route(`**${route}`, () => undefined);
}

async function fillDetails(page: Page): Promise<void> {
  const main = page.getByRole('main');
  await main.locator('#name').fill(N1.name);
  await main.locator('#dob-day').fill('20');
  await main.locator('#dob-month').fill('05');
  await main.locator('#dob-year').fill('2004');
  await main.locator('#mobile').fill(N1.mobile);
}

async function typeCode(page: Page, code: string): Promise<void> {
  await otpBoxes(page).first().click();
  await page.keyboard.type(code);
}

// The error summary of the page (role alert with a heading).
async function expectSummary(page: Page): Promise<void> {
  await expect(page.getByRole('main').getByRole('alert').first()).toBeVisible();
}

type Check = (state: string) => Promise<void>;

// The states of the pages with no session, in the page `page`.
async function pagesWithNoSession(page: Page, lang: Lang, check: Check): Promise<void> {
  const signUp = path(lang, '/sign-up');

  // The registration: empty, the error summary, the OTP boxes with the countdown, an OTP error.
  await page.goto(signUp);
  await check(`${signUp} empty`);
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expectSummary(page);
  await check(`${signUp} with the error summary`);
  await page.goto(signUp);
  await answer(page, OTP_REQUEST, 202, SENT);
  await answer(page, OTP_VERIFY, 422, { error: 'otp_invalid', requestId: 'r' });
  await fillDetails(page);
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await check(`${signUp} with the OTP boxes and the countdown`);
  await typeCode(page, '123456');
  await mainButton(page, lang, 'account.action.verify').click();
  await expect(page.getByRole('main')).toContainText(wrongCodeText(lang));
  await check(`${signUp} with an OTP error`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  // The bot check status: 428, then the challenge has no answer.
  await page.goto(signUp);
  await answer(page, OTP_REQUEST, 428, { error: 'bot_check_required', requestId: 'r' });
  await hold(page, CHALLENGE);
  await fillDetails(page);
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expect(page.getByRole('main')).toContainText(t(lang, 'account.status.botCheck'));
  await check(`${signUp} with the bot check status`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  // The log-in: empty and the error summary.
  const logIn = path(lang, '/log-in');
  await page.goto(logIn);
  await check(`${logIn} empty`);
  await mainButton(page, lang, 'account.logIn.submit').click();
  await expectSummary(page);
  await check(`${logIn} with the error summary`);

  // The reset: empty, the error summary, the OTP boxes, an OTP error, the done text.
  const reset = path(lang, '/reset-password');
  await page.goto(reset);
  await check(`${reset} empty`);
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expectSummary(page);
  await check(`${reset} with the error summary`);
  await page.goto(reset);
  await answer(page, RESET_OTP, 202, SENT);
  await page.route(`**${RESET_VERIFY}`, async (r) => {
    const body = JSON.parse(r.request().postData() ?? '{}') as { code?: string };
    await r.fulfill({
      status: body.code === '123456' ? 422 : 200,
      contentType: 'application/json',
      body: JSON.stringify(
        body.code === '123456' ? { error: 'otp_invalid', requestId: 'r' } : VERIFIED,
      ),
    });
  });
  await answer(page, RESET_COMPLETE, 204);
  await page.getByRole('main').locator('#login').fill(A1.mobile);
  await fillBirthDate(page, A1.dateOfBirth);
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await check(`${reset} with the OTP boxes and the countdown`);
  await typeCode(page, '123456');
  await mainButton(page, lang, 'account.action.verify').click();
  await expect(page.getByRole('main')).toContainText(wrongCodeText(lang));
  await check(`${reset} with an OTP error`);
  await typeCode(page, '654321');
  await mainButton(page, lang, 'account.action.verify').click();
  await page.getByRole('main').locator('#password').fill('Monsoon-Window-88');
  await page.getByRole('main').locator('#confirm').fill('Monsoon-Window-88');
  await mainButton(page, lang, 'account.reset.submit').click();
  await expect(page.getByRole('main')).toContainText(t(lang, 'account.reset.done'));
  await check(`${reset} with the done text`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
}

// The states of the pages with the session of A1, in the page `page`.
async function pagesWithSession(page: Page, lang: Lang, check: Check): Promise<void> {
  const done = path(lang, '/sign-up/done');
  await page.goto(done);
  await expect(page.getByRole('main')).toContainText('WBPRB26R0000001');
  await check(`${done} with the done text`);

  const logOut = path(lang, '/log-out');
  await page.goto(logOut);
  await check(`${logOut} empty`);

  const email = path(lang, '/account/change-email');
  await page.goto(email);
  await check(`${email} empty`);

  const mobile = path(lang, '/account/change-mobile');
  await page.goto(mobile);
  await check(`${mobile} empty`);
  await mainButton(page, lang, 'account.action.continue').click();
  await expectSummary(page);
  await check(`${mobile} with the error summary`);
  await page.goto(mobile);
  await answer(page, CONTACT_OTP, 202, SENT);
  let verifies = 0;
  await page.route(`**${CONTACT_VERIFY}`, async (r) => {
    verifies += 1;
    const wrong = verifies === 1;
    await r.fulfill({
      status: wrong ? 422 : 200,
      contentType: 'application/json',
      body: JSON.stringify(wrong ? { error: 'otp_invalid', requestId: 'r' } : VERIFIED),
    });
  });
  await answer(page, CONTACT_CHANGE, 204);
  await page.getByRole('main').locator('#new-value').fill('9876500021');
  await mainButton(page, lang, 'account.action.continue').click();
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await check(`${mobile} with the OTP boxes and the countdown`);
  await typeCode(page, '123456');
  await mainButton(page, lang, 'account.action.verify').click();
  await expect(page.getByRole('main')).toContainText(wrongCodeText(lang));
  await check(`${mobile} with an OTP error`);
  await typeCode(page, '654321');
  await mainButton(page, lang, 'account.action.verify').click();
  await expect(
    page.getByRole('main').getByRole('heading', { name: t(lang, 'account.contact.step2Mobile') }),
  ).toBeVisible();
  await mainButton(page, lang, 'account.action.sendOtp').click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await typeCode(page, '654321');
  await mainButton(page, lang, 'account.action.verify').click();
  await mainButton(page, lang, 'account.contact.changeMobile').click();
  await expect(page.getByRole('main')).toContainText(t(lang, 'account.contact.doneMobile'));
  // The done step reads the account again (router.refresh()): the page keeps its title.
  await expect(page).toHaveTitle(`${t(lang, 'account.contact.changeMobile')} – WBPRB`);
  await check(`${mobile} with the done text`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  // The session dialog: the server has 100 s left, so the warning opens at once.
  await page.route(`**${SESSION}`, async (r) => {
    if (r.request().method() !== 'GET') {
      await r.continue();
      return;
    }
    await r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ idleExpiresInSeconds: 100, absoluteExpiresInSeconds: 1000 }),
    });
  });
  await page.goto(email);
  await expect(page.locator('dialog[open]')).toContainText(t(lang, 'account.session.title'));
  await check(`${email} with the session dialog`);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
}

async function newPage(browser: { newContext: (o: object) => Promise<BrowserContext> }) {
  const context = await browser.newContext({ baseURL: ORIGIN, viewport: V1280 });
  return { context, page: await context.newPage() };
}

test.describe('the accessibility of the account pages', () => {
  for (const theme of THEMES) {
    test(`TC-R1-44-79 no axe violation on each page and state (${theme})`, async ({
      page,
      context,
      browser,
      world,
    }) => {
      test.setTimeout(240_000);
      await world.seedAccount(A1);
      await world.logIn(page, A1);
      await setDisplayCookies(context, { theme }, ORIGIN);
      const other = await newPage(browser);
      await setDisplayCookies(other.context, { theme }, ORIGIN);
      const checkIn =
        (target: Page): Check =>
        async (state) => {
          await expectTheme(target, theme);
          await transitionsEnded(target);
          await expect(target).toHaveTitle(/WBPRB$/);
          expect.soft(await axeViolations(target), `${theme} ${state}`).toEqual([]);
        };
      for (const lang of ['en', 'bn'] as const) {
        await pagesWithNoSession(other.page, lang, checkIn(other.page));
        await pagesWithSession(page, lang, checkIn(page));
      }
      await other.context.close();
    });
  }

  test('TC-R1-44-80 the registration, the log-out and the log-in work with the keyboard only', async ({
    page,
    world,
  }) => {
    test.setTimeout(90_000);
    const keyboard = page.keyboard;

    // Tab (or Shift+Tab) until the focus is on the element of the selector. After each key the
    // focus is not on body and has the outline of 3 px.
    async function tabTo(selector: string, back = false): Promise<void> {
      for (let index = 0; index < 40; index += 1) {
        await keyboard.press(back ? 'Shift+Tab' : 'Tab');
        const focus = await page.evaluate((sel) => {
          const active = document.activeElement;
          if (active === null || active === document.body) return null;
          return {
            matches: active.matches(sel),
            outline: getComputedStyle(active).outlineWidth,
            name: `${active.tagName.toLowerCase()}#${active.id}`,
          };
        }, selector);
        expect(focus, `the focus after Tab ${String(index + 1)} to ${selector}`).not.toBeNull();
        expect(focus?.outline, focus?.name).toBe('3px');
        if (focus?.matches === true) return;
      }
      throw new Error(`the focus did not reach ${selector}`);
    }

    async function expectFirstTabToSkipLink(): Promise<void> {
      await keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveText('Skip to main content');
      const outline = await page.evaluate(
        () => getComputedStyle(document.activeElement ?? document.body).outlineWidth,
      );
      expect(outline).toBe('3px');
    }

    // The submit button is disabled until the script of the page runs, and Tab goes past a disabled
    // button: the keys start when the button is on.
    async function pageReady(): Promise<void> {
      await expect(page.locator('main button[type="submit"]')).toBeEnabled();
    }

    async function expectFocusOnHeading(name: string): Promise<void> {
      const heading = page.getByRole('main').getByRole('heading', { level: 2, name });
      await expect(heading).toBeFocused();
    }

    // Types the code in the 6 boxes: each digit moves the focus forward. Before that, a wrong
    // digit and Backspace in an empty box show the focus moving back.
    async function typeCodeByKeyboard(code: string): Promise<void> {
      const boxes = otpBoxes(page);
      await expect(boxes.first()).toBeFocused();
      await keyboard.type(code.slice(0, 2));
      await expect(boxes.nth(2)).toBeFocused();
      await keyboard.press('Backspace');
      await expect(boxes.nth(1)).toBeFocused();
      await keyboard.press('Backspace');
      await expect(boxes.nth(1)).toHaveValue('');
      await keyboard.type(code.slice(1));
      for (let index = 0; index < 6; index += 1) {
        await expect(boxes.nth(index)).toHaveValue(code[index] ?? '');
      }
    }

    // The registration of N1.
    await page.goto('/sign-up');
    await pageReady();
    await expectFirstTabToSkipLink();
    await tabTo('#name');
    await keyboard.type(N1.name);
    await tabTo('#dob-day');
    await keyboard.type('20');
    await tabTo('#dob-month');
    await keyboard.type('05');
    await tabTo('#dob-year');
    await keyboard.type('2004');
    await tabTo('#mobile');
    await keyboard.type(N1.mobile);
    let before = (await world.messages()).length;
    await tabTo('main form button[type="submit"]');
    await keyboard.press('Enter');
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeCodeByKeyboard(await codeFor(world, `+91${N1.mobile}`, before));
    await tabTo('main form:has(.rb-otp) button[type="submit"]');
    await keyboard.press('Space');
    await expectFocusOnHeading(en['account.signUp.email.h2']);

    await tabTo('#email');
    await keyboard.type(N1.email);
    before = (await world.messages()).length;
    await keyboard.press('Enter');
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeCodeByKeyboard(await codeFor(world, N1.email, before));
    await keyboard.press('Enter');
    await expectFocusOnHeading(en['account.signUp.password.h2']);

    await tabTo('#password');
    await keyboard.type(N1.password);
    await tabTo('#confirm');
    await keyboard.type(N1.password);
    await keyboard.press('Enter');
    await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
    await expect(page.getByRole('main')).toContainText(firstNumberToday());

    // The log-out: the header link, then the button of /log-out.
    await expectFirstTabToSkipLink();
    await tabTo('header a[href="/log-out"]');
    await keyboard.press('Enter');
    await expect(page).toHaveURL(`${ORIGIN}/log-out`);
    await pageReady();
    await expectFirstTabToSkipLink();
    await tabTo('main button[type="submit"]');
    await keyboard.press('Enter');
    await expect(page).toHaveURL(`${ORIGIN}/log-in?notice=logged-out`);

    // The log-in.
    await pageReady();
    await expectFirstTabToSkipLink();
    await tabTo('#login');
    await keyboard.type(N1.mobile);
    await tabTo('#password');
    await keyboard.type(N1.password);
    // Shift+Tab goes back to the log-in field.
    await tabTo('#login', true);
    await tabTo('#password');
    await keyboard.press('Enter');
    await expect(page).toHaveURL(`${ORIGIN}/profile`);
    await expect(page.getByRole('banner').getByRole('link', { name: 'Log out' })).toBeVisible();
  });

  test('TC-R1-44-82 the pages fit 320 px and 200 % zoom', async ({
    page,
    context,
    browser,
    world,
  }) => {
    test.setTimeout(120_000);
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const other = await newPage(browser);
    for (const ctx of [context, other.context]) {
      await setDisplayCookies(ctx, { theme: 'light', size: '120' }, ORIGIN);
    }

    // The checks of 1 state: no horizontal scroll, no cut text at 320 px, the OTP boxes on the
    // screen, and each control of main 48 px high or more.
    async function check(target: Page, state: string, width: number, zoom: boolean): Promise<void> {
      const result = await target.evaluate(() => {
        const fits = document.documentElement.scrollWidth <= window.innerWidth;
        const boxes = [...document.querySelectorAll('.rb-otp input')].map((box) => {
          const rect = box.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= window.innerWidth;
        });
        const low = [...document.querySelectorAll('main button, main a.rb-btn, main input')]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 1 && rect.height > 1 && rect.height < 48;
          })
          .map((element) => `${element.tagName.toLowerCase()}#${element.id}`);
        return { fits, boxes, low };
      });
      const problems = zoom ? [] : await target.evaluate(findReflowProblems, width);
      expect.soft(result.fits, `${state}: scrollWidth`).toBe(true);
      expect.soft(result.boxes.every(Boolean), `${state}: the OTP boxes on the screen`).toBe(true);
      expect.soft(result.low, `${state}: controls below 48 px`).toEqual([]);
      expect.soft(problems, `${state}: reflow`).toEqual([]);
    }

    for (const zoom of [false, true]) {
      const viewport = zoom ? V1280 : V320;
      for (const target of [page, other.page]) {
        await target.setViewportSize(viewport);
      }
      const setZoom = async (target: Page): Promise<void> => {
        if (!zoom) return;
        await target.evaluate(() => {
          document.documentElement.style.zoom = '2';
        });
      };
      const name = (state: string) => `${zoom ? 'V1280 zoom 200 %' : 'V320 text 120 %'} ${state}`;

      // The registration: the error summary, then the OTP boxes.
      await other.page.goto('/sign-up');
      await setZoom(other.page);
      await mainButton(other.page, 'en', 'account.action.sendOtp').click();
      await expectSummary(other.page);
      await check(other.page, name('/sign-up with the error summary'), viewport.width, zoom);
      await answer(other.page, OTP_REQUEST, 202, SENT);
      await fillDetails(other.page);
      await mainButton(other.page, 'en', 'account.action.sendOtp').click();
      await expect(otpBoxes(other.page)).toHaveCount(6);
      await check(other.page, name('/sign-up with the OTP boxes'), viewport.width, zoom);
      await other.page.unrouteAll({ behavior: 'ignoreErrors' });

      // The log-in and the reset with the error summary; the reset with the OTP boxes.
      await other.page.goto('/log-in');
      await setZoom(other.page);
      await mainButton(other.page, 'en', 'account.logIn.submit').click();
      await expectSummary(other.page);
      await check(other.page, name('/log-in with the error summary'), viewport.width, zoom);
      await other.page.goto('/reset-password');
      await setZoom(other.page);
      await mainButton(other.page, 'en', 'account.action.sendOtp').click();
      await expectSummary(other.page);
      await check(other.page, name('/reset-password with the error summary'), viewport.width, zoom);
      await answer(other.page, RESET_OTP, 202, SENT);
      await other.page.getByRole('main').locator('#login').fill(A1.mobile);
      await fillBirthDate(other.page, A1.dateOfBirth);
      await mainButton(other.page, 'en', 'account.action.sendOtp').click();
      await expect(otpBoxes(other.page)).toHaveCount(6);
      await check(other.page, name('/reset-password with the OTP boxes'), viewport.width, zoom);
      await other.page.unrouteAll({ behavior: 'ignoreErrors' });

      // The pages with the session.
      for (const route of ['/sign-up/done', '/log-out', '/account/change-email']) {
        await page.goto(route);
        await setZoom(page);
        await check(page, name(route), viewport.width, zoom);
      }
      await page.goto('/account/change-mobile');
      await setZoom(page);
      await mainButton(page, 'en', 'account.action.continue').click();
      await expectSummary(page);
      await check(
        page,
        name('/account/change-mobile with the error summary'),
        viewport.width,
        zoom,
      );
      await answer(page, CONTACT_OTP, 202, SENT);
      await page.getByRole('main').locator('#new-value').fill('9876500021');
      await mainButton(page, 'en', 'account.action.continue').click();
      await mainButton(page, 'en', 'account.action.sendOtp').click();
      await expect(otpBoxes(page)).toHaveCount(6);
      await check(page, name('/account/change-mobile with the OTP boxes'), viewport.width, zoom);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
    await other.context.close();
  });
});

// A button that changes its colours (enabled after the hydration, or primary to secondary) has a
// CSS transition: axe reads the colours after its end.
async function transitionsEnded(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition)),
  );
}

async function expectTheme(page: Page, theme: ThemeName): Promise<void> {
  if (theme === 'light') {
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
  } else {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  }
}
