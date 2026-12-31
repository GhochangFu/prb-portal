// The password reset screen (R1-44 Task 9): /reset-password and /bn/reset-password with the OTP of
// R1-06, the same screen with and without an account (Review Focus 5), the tries, the rules of the
// new password, a token that is not valid, a double click and the Bengali page.
import type { Page, Request } from '@playwright/test';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import { A1, ORIGIN, type World } from '../profile/world';
import { fillBirthDate, logInOnPage, otpBoxes, sendAndVerify, typeOtp } from './flows';
import { record } from './recorder';
import { type AccountWorld, codeFor, expect, NEWPW, test, wrongCode } from './support';

type Texts = typeof en;
type Key = keyof Texts;

const RESET_OTP = '/candidate/v1/password-reset/otp';
const RESET_VERIFY = '/candidate/v1/password-reset/verify';
const RESET_COMPLETE = '/candidate/v1/password-reset/complete';
const SESSION = '/candidate/v1/session';
const SESSION_COOKIE = '__Host-prb_session';
const A1_SMS = `+91${A1.mobile}`;
const A1_NUMBER = 'WBPRB26R0000001';
const ALERT_DONE =
  'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB';
const MESSAGE_LIMIT_MS = 15_000;

function textsOf(lang: 'en' | 'bn'): Texts {
  return lang === 'bn' ? bn : en;
}

// at() of components/account/messages.ts: each {name} gets params.name.
function at(lang: 'en' | 'bn', key: Key, params: Record<string, string> = {}): string {
  return textsOf(lang)[key].replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

function mainButton(page: Page, name: string) {
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

function pathOf(url: string): string {
  return new URL(url).pathname;
}

// The answer of the next request to the path.
function answerOf(page: Page, path: string) {
  return page.waitForResponse((res) => pathOf(res.url()) === path);
}

async function sendOtp(
  page: Page,
  login: string,
  lang: 'en' | 'bn' = 'en',
  dateOfBirth = A1.dateOfBirth,
): Promise<number> {
  const t = textsOf(lang);
  await page.locator('#login').fill(login);
  await fillBirthDate(page, dateOfBirth);
  const answer = answerOf(page, RESET_OTP);
  await mainButton(page, t['account.action.sendOtp']).click();
  const status = (await answer).status();
  if (status === 202) await expect(otpBoxes(page)).toHaveCount(6);
  return status;
}

async function verify(page: Page, code: string, lang: 'en' | 'bn' = 'en'): Promise<number> {
  await typeOtp(page, code);
  const answer = answerOf(page, RESET_VERIFY);
  await mainButton(page, textsOf(lang)['account.action.verify']).click();
  return (await answer).status();
}

async function typeNewPassword(page: Page, password: string) {
  await page.locator('#password').fill(password);
  await page.locator('#confirm').fill(password);
}

async function resetPassword(page: Page, password: string, lang: 'en' | 'bn' = 'en') {
  await typeNewPassword(page, password);
  const answer = answerOf(page, RESET_COMPLETE);
  await mainButton(page, textsOf(lang)['account.reset.submit']).click();
  return (await answer).status();
}

// The code step and the verify of A1 on /reset-password: the page then shows the password step.
async function toPasswordStep(page: Page, world: World): Promise<string> {
  await page.goto('/reset-password');
  const before = (await world.messages()).length;
  expect(await sendOtp(page, A1.mobile)).toBe(202);
  const code = await codeFor(world, A1_SMS, before);
  expect(await verify(page, code)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.reset.password.h2'] })).toBeVisible();
  return code;
}

function isPost(req: Request, path: string): boolean {
  return req.method() === 'POST' && pathOf(req.url()) === path;
}

function isPostRecorded(req: { method: string; url: string }, path: string): boolean {
  return req.method === 'POST' && pathOf(req.url) === path;
}

// The HTML of main without the typed text and with the countdown as m:ss.
async function mainHtml(page: Page, typed: string): Promise<string> {
  const html = await page.getByRole('main').innerHTML();
  return html.replaceAll(typed, '').replace(/[0-9]:[0-9]{2}/g, 'm:ss');
}

// The events account.password_reset of the account (the audit table keeps the earlier tests).
async function resetEvents(accounts: AccountWorld, accountId: string) {
  const rows = await accounts.auditActions('account.password_reset');
  return rows.filter((row) => row.object_id === accountId);
}

async function sessionCookie(page: Page) {
  return (await page.context().cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
}

test('TC-R1-44-55 a candidate resets the password with an OTP', async ({
  page,
  browser,
  world,
  accounts,
}) => {
  const account = await world.seedAccount(A1);
  const x = await browser.newContext({ baseURL: ORIGIN });
  const xPage = await x.newPage();
  await world.logIn(xPage, A1);

  const rec = record(page.context());
  rec.addSecret(A1.password);
  rec.addSecret(NEWPW);
  await page.goto('/log-in');
  await page.getByRole('link', { name: en['account.logIn.forgot'] }).click();
  await expect(page).toHaveURL(/\/reset-password$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(en['account.reset.title']);
  await expect(page.getByRole('main')).toContainText(en['account.reset.help']);

  const before = (await world.messages()).length;
  expect(await sendOtp(page, A1.mobile)).toBe(202);
  const code = await codeFor(world, A1_SMS, before);
  rec.addSecret(code);
  expect(await verify(page, code)).toBe(200);
  expect(await resetPassword(page, NEWPW)).toBe(204);
  await expect(
    page.getByRole('status').filter({ hasText: en['account.reset.done'] }),
  ).toBeVisible();
  const logInLink = page.getByRole('main').getByRole('link', { name: en['account.action.logIn'] });
  await expect(logInLink).toHaveAttribute('href', '/log-in');
  expect(await sessionCookie(page)).toBeUndefined();

  const resetCalls = rec.requests.filter((req) => pathOf(req.url).startsWith('/candidate/v1/'));
  expect(resetCalls.map((req) => pathOf(req.url))).toEqual([
    RESET_OTP,
    RESET_VERIFY,
    RESET_COMPLETE,
  ]);

  await logInLink.click();
  const refused = answerOf(page, SESSION);
  await logInOnPage(page, A1.mobile, A1.password);
  expect((await refused).status()).toBe(401);
  const accepted = answerOf(page, SESSION);
  await logInOnPage(page, A1.mobile, NEWPW);
  expect((await accepted).status()).toBe(200);
  await expect(page).toHaveURL(/\/profile$/);

  await xPage.goto('/profile');
  await expect(xPage).toHaveURL(/\/log-in/);
  await x.close();

  expect(await resetEvents(accounts, account.id)).toHaveLength(1);
  await expect
    .poll(
      async () => {
        const sms = (await world.messages()).filter((m) => m.to === A1_SMS);
        const notice = `Your new password for the UID : ${account.registrationNo} is now active`;
        return sms.some((m) => m.text.includes(notice));
      },
      { timeout: MESSAGE_LIMIT_MS },
    )
    .toBe(true);
  await rec.expectNoLeak(await accounts.logs());
});

test('TC-R1-110-101 the code of the approved OTP text works, and each change sends its approved text', async ({
  page,
  world,
  accounts,
}) => {
  const { registrationNo } = await world.seedAccount(A1);
  // The recipients of the SMS with the text, after the first `after` messages.
  const recipientsOf = async (text: string, after: number) =>
    (await world.messages())
      .slice(after)
      .filter((m) => m.channel === 'sms' && m.text === text)
      .map((m) => m.to)
      .sort();

  const beforeReset = (await world.messages()).length;
  await toPasswordStep(page, world);
  expect(await resetPassword(page, NEWPW)).toBe(204);
  const passwordText = `Your new password for the UID : ${registrationNo} is now active for West Bengal Police Recruitment Board. Thank you.`;
  await expect
    .poll(() => recipientsOf(passwordText, beforeReset), { timeout: MESSAGE_LIMIT_MS })
    .toEqual([A1_SMS]);

  await logInOnPage(page, A1.mobile, NEWPW);
  await expect(page).toHaveURL(/\/profile$/);
  const beforeChange = (await world.messages()).length;
  await page.goto('/account/change-mobile');
  const main = page.getByRole('main');
  await main.locator('#new-value').fill('9876500021');
  await mainButton(page, en['account.action.continue']).click();
  // The resend cooldown of the number runs from the OTP of the reset.
  await accounts.clearOtpCooldowns();
  await sendAndVerify(page, world, A1_SMS);
  await expect(
    main.getByRole('heading', { name: en['account.contact.step2Mobile'] }),
  ).toBeVisible();
  await sendAndVerify(page, world, '+919876500021');
  await mainButton(page, 'Change mobile number').click();
  await expect(main.getByRole('status').filter({ hasText: 'changed' })).toBeVisible();
  await expect
    .poll(() => recipientsOf(ALERT_DONE, beforeChange), { timeout: MESSAGE_LIMIT_MS })
    .toEqual([A1_SMS, '+919876500021']);
  expect(await recipientsOf(passwordText, beforeReset)).toEqual([A1_SMS]);
});

test('TC-R1-44-56 the reset works with the registration number', async ({
  page,
  world,
  accounts,
}) => {
  const account = await world.seedAccount(A1);
  expect(account.registrationNo).toBe(A1_NUMBER);
  const rec = record(page.context());
  rec.addSecret(NEWPW);
  await page.goto('/reset-password');
  const before = (await world.messages()).length;
  expect(await sendOtp(page, A1_NUMBER)).toBe(202);
  const code = await codeFor(world, A1_SMS, before);
  rec.addSecret(code);
  expect(await verify(page, code)).toBe(200);
  expect(await resetPassword(page, NEWPW)).toBe(204);
  await expect(
    page.getByRole('status').filter({ hasText: en['account.reset.done'] }),
  ).toBeVisible();
  expect(await sessionCookie(page)).toBeUndefined();

  const otpBody = rec.requests.find((req) => isPostRecorded(req, RESET_OTP))?.body ?? '';
  expect(JSON.parse(otpBody)).toEqual({ login: A1_NUMBER });
  expect(await resetEvents(accounts, account.id)).toHaveLength(1);
  const fresh = await page.request.post(SESSION, {
    headers: { origin: ORIGIN },
    data: { login: A1.mobile, password: NEWPW },
  });
  expect(fresh.status()).toBe(200);
  await rec.expectNoLeak(await accounts.logs());
});

test('TC-R1-44-57 the reset screen is the same with and without an account', async ({
  page,
  browser,
  world,
}) => {
  await world.seedAccount(A1);
  // The message file of W keeps the messages of the earlier tests.
  const start = (await world.messages()).length;
  const pages: Page[] = [page];
  for (let index = 0; index < 2; index += 1) {
    const context = await browser.newContext({ baseURL: ORIGIN });
    pages.push(await context.newPage());
  }
  const [one, two, three] = pages as [Page, Page, Page];
  const cases: [Page, string][] = [
    [one, A1.mobile],
    [two, '9876500099'],
    [three, 'WBPRB26R0009999'],
  ];
  const htmls: string[] = [];
  for (const [p, login] of cases) {
    // The countdown stays at 1:00 while the test reads the page.
    await p.clock.install();
    await p.goto('/reset-password');
    await p.clock.pauseAt(Date.now() + 1_000);
    expect(await sendOtp(p, login)).toBe(202);
    const main = p.getByRole('main');
    await expect(main).toContainText(en['account.reset.sent']);
    await expect(main.getByRole('button', { name: /Resend OTP/ })).toHaveText('Resend OTP in 1:00');
    await expect(main).not.toContainText('Sent to');
    htmls.push(await mainHtml(p, login));
  }
  expect(htmls[1]).toBe(htmls[0]);
  expect(htmls[2]).toBe(htmls[0]);

  // (c) a code for the number with no account.
  expect(await verify(two, '123456')).toBe(422);
  await expect(two.getByRole('main')).toContainText(
    at('en', 'account.error.otpWrongSms', { n: '4' }),
  );

  for (const p of pages) {
    const text = (await p.getByRole('main').innerText()).toLowerCase();
    for (const words of ['no account', 'not registered', 'not found']) {
      expect(text).not.toContain(words);
    }
  }
  await expect
    .poll(async () => (await world.messages()).slice(start).filter((m) => m.to === A1_SMS).length, {
      timeout: MESSAGE_LIMIT_MS,
    })
    .toBe(1);
  const sms = (await world.messages()).slice(start).filter((m) => m.channel === 'sms');
  expect(sms).toHaveLength(1);
  for (const p of pages.slice(1)) await p.context().close();
});

test('TC-R1-44-58 5 wrong codes use up the code', async ({ page, world, accounts }) => {
  await world.seedAccount(A1);
  await page.clock.install();
  await page.goto('/reset-password');
  const before = (await world.messages()).length;
  expect(await sendOtp(page, A1.mobile)).toBe(202);
  const code = await codeFor(world, A1_SMS, before);
  const main = page.getByRole('main');
  for (const left of ['4', '3', '2', '1']) {
    expect(await verify(page, wrongCode(code))).toBe(422);
    await expect(main).toContainText(at('en', 'account.error.otpWrongSms', { n: left }));
  }
  expect(await verify(page, wrongCode(code))).toBe(422);
  await expect(main).toContainText(en['account.error.otpNoTries']);
  const verifyButton = mainButton(page, en['account.action.verify']);
  await expect(verifyButton).toHaveAttribute('aria-disabled', 'true');
  const reasonId = (await verifyButton.getAttribute('aria-describedby')) ?? '';
  await expect(page.locator(`[id="${reasonId}"]`)).toHaveText(en['account.error.otpNoTries']);

  await page.clock.runFor(60_000);
  await accounts.clearOtpCooldowns();
  const beforeResend = (await world.messages()).length;
  const resent = answerOf(page, RESET_OTP);
  await main.getByRole('button', { name: 'Resend OTP', exact: true }).click();
  expect((await resent).status()).toBe(202);
  const next = await codeFor(world, A1_SMS, beforeResend);
  expect(await verify(page, next)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.reset.password.h2'] })).toBeVisible();
});

test('TC-R1-44-59 the server refuses personal data in the new password', async ({
  page,
  world,
}) => {
  await world.seedAccount(A1);
  await toPasswordStep(page, world);
  const completes: Request[] = [];
  page.on('request', (req) => {
    if (isPost(req, RESET_COMPLETE)) completes.push(req);
  });
  const main = page.getByRole('main');
  const password = page.locator('#password');
  const confirm = page.locator('#confirm');

  // (a) a password of 9 characters: no request.
  await typeNewPassword(page, 'Abcdefgh1');
  await mainButton(page, en['account.reset.submit']).click();
  await expect(main).toContainText(en['account.error.passwordTooShort']);
  expect(completes).toHaveLength(0);

  // (b) the name and the date of birth of A1.
  expect(await resetPassword(page, 'Mondal-14082003')).toBe(422);
  const describedBy = (await password.getAttribute('aria-describedby')) ?? '';
  const errorId = describedBy.split(' ').find((id) => id.endsWith('-error')) ?? '';
  await expect(page.locator(`[id="${errorId}"]`)).toHaveText(
    en['account.error.passwordPersonalData'],
  );
  await expect(password).toHaveValue('');
  await expect(confirm).toHaveValue('');
  await expect(otpBoxes(page)).toHaveCount(0);

  // (c) the same token.
  expect(await resetPassword(page, NEWPW)).toBe(204);
  await expect(
    main.getByRole('status').filter({ hasText: en['account.reset.done'] }),
  ).toBeVisible();
  const tokens = completes.map(
    (req) =>
      (JSON.parse(req.postData() ?? '{}') as { verificationToken?: string }).verificationToken,
  );
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).toBeTruthy();
  expect(tokens[1]).toBe(tokens[0]);
});

test('TC-R1-44-60 a token that is not valid goes back to the code step', async ({
  page,
  world,
  accounts,
}) => {
  await world.seedAccount(A1);
  await toPasswordStep(page, world);
  await accounts.expireVerificationTokens();
  expect(await resetPassword(page, NEWPW)).toBe(422);
  const main = page.getByRole('main');
  await expect(main).toContainText(en['account.error.resetDetails']);
  await expect(page.locator('#login')).toHaveValue(A1.mobile);
  await expect(mainButton(page, en['account.action.sendOtp'])).toBeVisible();
  await expect(page.locator('#password')).toHaveCount(0);

  const old = await page.request.post(SESSION, {
    headers: { origin: ORIGIN },
    data: { login: A1.mobile, password: A1.password },
  });
  expect(old.status()).toBe(200);
});

test('TC-R1-159-07 a person who has the phone and a wrong date of birth cannot reset the password', async ({
  page,
  world,
  accounts,
}) => {
  const account = await world.seedAccount(A1);
  await page.goto('/reset-password');
  const main = page.getByRole('main');
  let before = (await world.messages()).length;
  expect(await sendOtp(page, A1.mobile, 'en', '1999-01-31')).toBe(202);
  expect(await verify(page, await codeFor(world, A1_SMS, before))).toBe(422);
  await expect(main.getByRole('alert')).toContainText(en['account.error.resetDetails']);
  await expect(page.locator('#password')).toHaveCount(0);
  expect(await resetEvents(accounts, account.id)).toHaveLength(0);

  // The candidate corrects the date on the same page.
  await accounts.clearOtpCooldowns();
  before = (await world.messages()).length;
  expect(await sendOtp(page, A1.mobile)).toBe(202);
  expect(await verify(page, await codeFor(world, A1_SMS, before))).toBe(200);
  expect(await resetPassword(page, NEWPW)).toBe(204);
  expect(await resetEvents(accounts, account.id)).toHaveLength(1);
});

test('TC-R1-44-61 a double click resets 1 time', async ({ page, world, accounts }) => {
  const account = await world.seedAccount(A1);
  await toPasswordStep(page, world);
  const completes: Request[] = [];
  page.on('request', (req) => {
    if (isPost(req, RESET_COMPLETE)) completes.push(req);
  });
  // The request waits 1 s before it goes to C: the page waits for its answer for that time.
  await page.route(`**${RESET_COMPLETE}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await typeNewPassword(page, NEWPW);
  const button = mainButton(page, en['account.reset.submit']);
  await button.dblclick();
  const main = page.getByRole('main');
  await expect(
    main.getByRole('status').filter({ hasText: en['account.reset.done'] }),
  ).toBeVisible();
  expect(completes).toHaveLength(1);
  expect(await resetEvents(accounts, account.id)).toHaveLength(1);
  await expect(main.getByRole('alert')).toHaveCount(0);
});

test('TC-R1-44-62 the reset in Bengali', async ({ page, world }) => {
  await world.seedAccount(A1);
  await page.goto('/bn/log-in');
  await page.getByRole('link', { name: bn['account.logIn.forgot'] }).click();
  await expect(page).toHaveURL(/\/bn\/reset-password$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(bn['account.reset.title']);
  await expect(page.getByRole('heading', { name: bn['account.reset.verify.h2'] })).toBeVisible();

  await expect(page.locator('label[for="login"]')).toContainText(bn['account.field.login']);
  const before = (await world.messages()).length;
  expect(await sendOtp(page, A1.mobile, 'bn')).toBe(202);
  await expect(page.getByRole('main')).toContainText(bn['account.reset.sent']);
  const code = await codeFor(world, A1_SMS, before);
  expect(await verify(page, wrongCode(code), 'bn')).toBe(422);
  await expect(page.getByRole('main')).toContainText(
    at('bn', 'account.error.otpWrongSms', { n: '৪' }),
  );
  expect(await verify(page, code, 'bn')).toBe(200);
  await expect(page.getByRole('heading', { name: bn['account.reset.password.h2'] })).toBeVisible();
  await expect(page.locator('label[for="password"]')).toContainText(
    bn['account.field.newPassword'],
  );
  await expect(page.locator('label[for="confirm"]')).toContainText(bn['account.field.confirmNew']);
  expect(await resetPassword(page, NEWPW, 'bn')).toBe(204);
  await expect(page.getByRole('main')).toContainText(bn['account.reset.done']);
  await expect(
    page.getByRole('main').getByRole('link', { name: bn['account.action.logIn'] }),
  ).toHaveAttribute('href', '/bn/log-in');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
});

test('TC-R1-44-81 (reset) the page has the language, 1 h1 and the title', async ({ page }) => {
  await page.goto('/reset-password');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Reset your password – WBPRB');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('contentinfo')).toHaveCount(1);
  await expect(page.getByRole('navigation')).toHaveCount(0);

  await page.goto('/bn/reset-password');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await expect(page).toHaveTitle(`${bn['account.reset.title']} – WBPRB`);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('R1-44 guard: a logged-in candidate on /reset-password goes to the profile', async ({
  page,
  world,
}) => {
  await world.seedAccount(A1);
  await world.logIn(page, A1);
  await page.goto('/reset-password');
  await expect(page).toHaveURL(/\/profile$/);
  await page.goto('/bn/reset-password');
  await expect(page).toHaveURL(/\/bn\/profile$/);
});
