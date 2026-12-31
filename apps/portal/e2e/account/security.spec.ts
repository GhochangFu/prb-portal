// The security checks of all account pages (R1-44 Task 11): no secret leaks in a full day of use
// (TC-R1-44-76), the pages are never kept (TC-R1-44-77), an error of a service shows no technical
// detail (TC-R1-44-78) and a value of the candidate shows as text (TC-R1-44-83).
import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import en from '../../i18n/account.en.json' with { type: 'json' };
import { collectCspMessages } from '../helpers';
import { PORTAL_LOG } from '../portal-server';
import { A1, ORIGIN, type World } from '../profile/world';
import { fillBirthDate, logInOnPage, otpBoxes, signUpToStep2, typeOtp } from './flows';
import { record } from './recorder';
import { codeFor, expect, N1, NEWPW, test, wrongCode } from './support';

const SESSION = '/candidate/v1/session';
const OTP_REQUEST = '/candidate/v1/otp/request';
const OTP_VERIFY = '/candidate/v1/otp/verify';
const SESSION_COOKIE = '__Host-prb_session';
const WRONG_PASSWORD = 'Wrong-Password-1';
const NEW_EMAIL = 'ananya.new@example.test';
const A1_SMS = `+91${A1.mobile}`;
const TRUST_COOKIE = '__Host-prb_trust';
// The cookies that a context of the portal can have: the session and the device of R1-06, the
// display cookies of R1-38 and the trusted device of R1-70.
const ALLOWED_COOKIES = [
  '__Host-prb_device',
  SESSION_COOKIE,
  TRUST_COOKIE,
  'prb_text_size',
  'prb_theme',
];
const CODE_IN_MESSAGE = /\b([0-9]{6})\b/;

function main(page: Page): Locator {
  return page.getByRole('main');
}

function mainButton(page: Page, name: string): Locator {
  return main(page).getByRole('button', { name, exact: true });
}

function pathOf(url: string): string {
  return new URL(url).pathname;
}

// The status of the next answer of the path, after the action.
async function statusOf(page: Page, path: string, action: () => Promise<void>): Promise<number> {
  const answer = page.waitForResponse((res) => pathOf(res.url()) === path);
  await action();
  return (await answer).status();
}

// Send OTP, a wrong code (422), then the code of the message of W to `to` (200).
async function sendWrongThenRight(
  page: Page,
  world: World,
  to: string,
  verifyPath: string,
): Promise<void> {
  const before = (await world.messages()).length;
  await mainButton(page, en['account.action.sendOtp']).click();
  await expect(otpBoxes(page)).toHaveCount(6);
  const code = await codeFor(world, to, before);
  await typeOtp(page, wrongCode(code));
  expect(
    await statusOf(page, verifyPath, () => mainButton(page, en['account.action.verify']).click()),
  ).toBe(422);
  await typeOtp(page, code);
  expect(
    await statusOf(page, verifyPath, () => mainButton(page, en['account.action.verify']).click()),
  ).toBe(200);
}

// The 6-digit codes of the messages of W after the first `after` messages.
async function sentCodes(world: World, after: number): Promise<string[]> {
  return (await world.messages())
    .slice(after)
    .map((message) => CODE_IN_MESSAGE.exec(message.text)?.[1])
    .filter((code): code is string => code !== undefined);
}

test.describe('the security of the account pages', () => {
  test('TC-R1-44-76 no secret leaks in the log-in, change and reset flows', async ({
    page,
    context,
    world,
    accounts,
  }) => {
    test.setTimeout(90_000);
    await world.seedAccount(A1);
    const sentBefore = (await world.messages()).length;
    const rec = record(context);
    const typed = [WRONG_PASSWORD, A1.password, NEWPW];
    for (const password of typed) rec.addSecret(password);

    // Log in, with 1 wrong password first.
    await logInOnPage(page, A1.mobile, WRONG_PASSWORD);
    await expect(main(page)).toContainText(en['account.error.loginFailed']);
    await logInOnPage(page, A1.mobile, A1.password);
    await expect(page).toHaveURL(`${ORIGIN}/profile`);

    // The email change of TC-R1-44-66, with 1 wrong code.
    const contactVerify = '/candidate/v1/account/contact-change/verify';
    await page.goto('/account/change-email');
    await main(page).locator('#new-value').fill(NEW_EMAIL);
    await mainButton(page, en['account.action.continue']).click();
    await sendWrongThenRight(page, world, A1.email, contactVerify);
    await expect(
      main(page).getByRole('heading', { name: en['account.contact.step2Email'] }),
    ).toBeVisible();
    const before = (await world.messages()).length;
    await mainButton(page, en['account.action.sendOtp']).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeOtp(page, await codeFor(world, NEW_EMAIL, before));
    await mainButton(page, en['account.action.verify']).click();
    await mainButton(page, en['account.contact.changeEmail']).click();
    await expect(main(page).getByRole('status').filter({ hasText: 'changed' })).toHaveText(
      en['account.contact.doneEmail'],
    );

    // Log out.
    await page
      .getByRole('banner')
      .getByRole('link', { name: en['account.session.logOut'] })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}/log-out`);
    await mainButton(page, en['account.logOut.submit']).click();
    await expect(page).toHaveURL(`${ORIGIN}/log-in?notice=logged-out`);

    // The reset of TC-R1-44-55, with 1 wrong code.
    await page.goto('/reset-password');
    await main(page).locator('#login').fill(A1.mobile);
    await fillBirthDate(page, A1.dateOfBirth);
    await sendWrongThenRight(page, world, A1_SMS, '/candidate/v1/password-reset/verify');
    await main(page).locator('#password').fill(NEWPW);
    await main(page).locator('#confirm').fill(NEWPW);
    expect(
      await statusOf(page, '/candidate/v1/password-reset/complete', () =>
        mainButton(page, en['account.reset.submit']).click(),
      ),
    ).toBe(204);

    // Log in with the new password.
    await logInOnPage(page, A1.mobile, NEWPW);
    await expect(page).toHaveURL(`${ORIGIN}/profile`);

    const codes = await sentCodes(world, sentBefore);
    // The 2 codes of the email change and the code of the reset.
    expect(codes).toHaveLength(3);
    // The wrong codes that the candidate typed (sendWrongThenRight) are secrets too.
    for (const code of codes) {
      rec.addSecret(code);
      rec.addSecret(wrongCode(code));
    }
    await rec.expectNoLeak(await accounts.logs());

    const cookies = await context.cookies();
    expect(
      cookies.map((cookie) => cookie.name).filter((n) => !ALLOWED_COOKIES.includes(n)),
    ).toEqual([]);
    const session = cookies.find((cookie) => cookie.name === SESSION_COOKIE);
    expect(session?.httpOnly).toBe(true);
    expect(cookies.find((cookie) => cookie.name === TRUST_COOKIE)?.httpOnly).toBe(true);
    for (const cookie of cookies) {
      if (cookie.name === SESSION_COOKIE) continue;
      for (const secret of [...typed, ...codes]) {
        expect(cookie.value.includes(secret), `cookie ${cookie.name}`).toBe(false);
      }
    }

    // The log of the portal has no request body.
    const portalLog = await readFile(PORTAL_LOG, 'utf8');
    expect(portalLog.includes('"password"'), 'the text "password" in the portal log').toBe(false);
    for (const secret of [...typed, ...codes]) {
      expect(portalLog.includes(secret), 'a secret in the portal log').toBe(false);
    }
  });

  test('TC-R1-44-77 the account pages are never kept', async ({ page, browser, world }) => {
    await world.seedAccount(A1);
    const fresh = await browser.newContext({ baseURL: ORIGIN });
    const freshPage = await fresh.newPage();

    // (a) The pages with no session.
    for (const path of ['/sign-up', '/log-in', '/reset-password', '/bn/sign-up']) {
      const answer = await freshPage.goto(path);
      const headers = answer?.headers() ?? {};
      expect(headers['cache-control'], path).toContain('no-store');
      expect(headers['content-security-policy'], path).toContain("'nonce-");
    }

    // (b) The pages with the session of A1.
    const pagesB = [
      '/sign-up/done',
      '/account/change-mobile',
      '/account/change-email',
      '/bn/account/change-mobile',
    ];
    await world.logIn(page, A1);
    for (const path of pagesB) {
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(200);
      const headers = answer?.headers() ?? {};
      expect(headers['cache-control'], path).toContain('no-store');
      expect(headers['content-security-policy'], path).toContain("'nonce-");
      await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', /noindex/);
    }

    // With no session, the first answer of each page of (b) has no data of A1.
    for (const path of pagesB) {
      const first = await fresh.request.get(path, { maxRedirects: 0 });
      const body = await first.text();
      for (const value of ['ANANYA', A1.mobile, 'WBPRB26R0000001']) {
        expect(body.includes(value), `${path}: ${value}`).toBe(false);
      }
    }
    await fresh.close();
  });

  test('TC-R1-44-78 an error of the service shows no technical detail', async ({ page, world }) => {
    await world.seedAccount(A1);

    // (a) 500 of the log-in.
    await page.route(
      `**${SESSION}`,
      async (route) => {
        if (route.request().method() !== 'POST') {
          await route.continue();
          return;
        }
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'internal_error', requestId: 'req-123' }),
        });
      },
      { times: 1 },
    );
    await logInOnPage(page, A1.mobile, A1.password);
    await expect(main(page)).toContainText(en['account.error.server']);
    const text = await main(page).innerText();
    for (const detail of ['req-123', '500', 'internal_error', ' at ']) {
      expect(text.includes(detail), detail).toBe(false);
    }
    expect(await page.content()).not.toContain('req-123');
    await expect(main(page).locator('#login')).toHaveValue(A1.mobile);
    await expect(main(page).locator('#password')).toHaveValue('');

    // (b) The request of Send OTP on /sign-up fails.
    await page.goto('/sign-up');
    await page.route(`**${OTP_REQUEST}`, (route) => route.abort('failed'), { times: 1 });
    const name = main(page).getByRole('textbox', { name: en['account.field.name'], exact: true });
    const date = main(page).getByRole('group', { name: en['account.field.dateOfBirth'] });
    const mobile = main(page).getByRole('textbox', {
      name: en['account.field.mobile'],
      exact: true,
    });
    await name.fill(N1.name);
    const [year = '', month = '', day = ''] = N1.dateOfBirth.split('-');
    await date.getByRole('textbox').nth(0).fill(day);
    await date.getByRole('textbox').nth(1).fill(month);
    await date.getByRole('textbox').nth(2).fill(year);
    await mobile.fill(N1.mobile);
    await mainButton(page, en['account.action.sendOtp']).click();
    await expect(main(page)).toContainText(en['account.error.server']);
    await expect(name).toHaveValue(N1.name);
    await expect(date.getByRole('textbox').nth(0)).toHaveValue(day);
    await expect(date.getByRole('textbox').nth(1)).toHaveValue(month);
    await expect(date.getByRole('textbox').nth(2)).toHaveValue(year);
    await expect(mobile).toHaveValue(N1.mobile);

    // (c) 403 of the verify.
    await page.route(
      `**${OTP_VERIFY}`,
      (route) =>
        route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'forbidden', requestId: 'r' }),
        }),
      { times: 1 },
    );
    const before = (await world.messages()).length;
    await mainButton(page, en['account.action.sendOtp']).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await typeOtp(page, await codeFor(world, `+91${N1.mobile}`, before));
    await mainButton(page, en['account.action.verify']).click();
    await expect(main(page)).toContainText(en['account.error.forbidden']);
  });

  test('TC-R1-44-83 a value of the candidate shows as text', async ({ page, world }) => {
    const csp = collectCspMessages(page);
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    const otpRequests: string[] = [];
    page.on('request', (req) => {
      if (pathOf(req.url()) === OTP_REQUEST) otpRequests.push(req.postData() ?? '');
    });
    await signUpToStep2(page, world, N1);
    const sentForMobile = otpRequests.length;
    const email = main(page).getByRole('textbox', {
      name: en['account.field.email'],
      exact: true,
    });

    // (a)
    await email.fill("o'brien+<b>x</b>@example.test");
    await mainButton(page, en['account.action.sendOtp']).click();
    await expect(page.locator('#email-error')).toHaveText(en['account.error.email']);
    expect(otpRequests.length).toBe(sentForMobile);
    await expect(page.locator('main b')).toHaveCount(0);

    // (b)
    await email.fill("o'brien@example.test");
    await mainButton(page, en['account.action.sendOtp']).click();
    await expect(otpBoxes(page)).toHaveCount(6);
    await expect(main(page)).toContainText("Sent to o'***@example.test");
    await expect(page.locator('main b')).toHaveCount(0);
    expect(dialogs).toEqual([]);
    expect(csp).toEqual([]);
  });
});
