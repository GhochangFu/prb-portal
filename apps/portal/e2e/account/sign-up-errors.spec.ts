// The errors of the registration screens (R1-44 Task 7): the browser checks, the tries, the
// expiry and the resend wait of a code, the limits, a taken mobile number or email ID, an expired
// draft, the password rules, a double click, a lost answer, 2 registrations at the same time, the
// bot check, a token that is not valid and a browser with no JavaScript.
import type { Browser, Page, Request } from '@playwright/test';
import en from '../../i18n/account.en.json' with { type: 'json' };
import { formatCountdown, formatWait } from '../../lib/account-format';
import { A1, ORIGIN, type AccountInput, type World } from '../profile/world';
import { otpBoxes, signUpToStep2, signUpToStep3, typeOtp } from './flows';
import { record } from './recorder';
import { codeFor, expect, isFontFile, N1, test, wrongCode } from './support';

type Key = keyof typeof en;

const API = '/candidate/v1/';
const OTP_REQUEST = '/candidate/v1/otp/request';
const OTP_VERIFY = '/candidate/v1/otp/verify';
const REG_START = '/candidate/v1/registration/start';
const REG_EMAIL = '/candidate/v1/registration/email';
const REG_COMPLETE = '/candidate/v1/registration/complete';
const CHALLENGE = '/candidate/v1/bot-check/challenge';
const SESSION_COOKIE = '__Host-prb_session';
const N1_SMS = `+91${N1.mobile}`;
const MESSAGE_LIMIT_MS = 15_000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function at(key: Key, params: Record<string, string> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

function pathOf(url: string): string {
  return new URL(url).pathname;
}

function isPost(req: Request, path: string): boolean {
  return req.method() === 'POST' && pathOf(req.url()) === path;
}

// The input of a label. The text of the label of a required field ends with the mark *
// (aria-hidden): the exact label with or without that mark (no RegExp from a value: semgrep).
function field(page: Page, label: string) {
  return page.getByLabel(label, { exact: true }).or(page.getByLabel(`${label}*`, { exact: true }));
}

function mainButton(page: Page, name: string) {
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

function answerOf(page: Page, path: string) {
  return page.waitForResponse((res) => pathOf(res.url()) === path);
}

// The requests of the page to the path, from now on.
function countRequests(page: Page, path: string): Request[] {
  const list: Request[] = [];
  page.on('request', (req) => {
    if (isPost(req, path)) list.push(req);
  });
  return list;
}

async function fillDetails(
  page: Page,
  person: Pick<AccountInput, 'name' | 'dateOfBirth' | 'mobile'>,
): Promise<void> {
  await field(page, en['account.field.name']).fill(person.name);
  const [year = '', month = '', day = ''] = person.dateOfBirth.split('-');
  const parts = page
    .getByRole('group', { name: en['account.field.dateOfBirth'] })
    .getByRole('textbox');
  await parts.nth(0).fill(day);
  await parts.nth(1).fill(month);
  await parts.nth(2).fill(year);
  await field(page, en['account.field.mobile']).fill(person.mobile);
}

async function fieldValues(page: Page): Promise<string[]> {
  const parts = page
    .getByRole('group', { name: en['account.field.dateOfBirth'] })
    .getByRole('textbox');
  return [
    await field(page, en['account.field.name']).inputValue(),
    await parts.nth(0).inputValue(),
    await parts.nth(1).inputValue(),
    await parts.nth(2).inputValue(),
    await field(page, en['account.field.mobile']).inputValue(),
  ];
}

async function sendOtp(page: Page): Promise<number> {
  const answer = answerOf(page, OTP_REQUEST);
  await mainButton(page, en['account.action.sendOtp']).click();
  const status = (await answer).status();
  if (status === 202) await expect(otpBoxes(page)).toHaveCount(6);
  return status;
}

// Send OTP; the code that W sent.
async function sendCode(page: Page, world: World, to: string): Promise<string> {
  const before = (await world.messages()).length;
  expect(await sendOtp(page)).toBe(202);
  return codeFor(world, to, before);
}

async function verify(page: Page, code: string): Promise<number> {
  await typeOtp(page, code);
  const answer = answerOf(page, OTP_VERIFY);
  await mainButton(page, en['account.action.verify']).click();
  return (await answer).status();
}

async function typePasswords(page: Page, password: string, confirm = password): Promise<void> {
  await field(page, en['account.field.password']).fill(password);
  await field(page, en['account.field.confirm']).fill(confirm);
}

async function createAccount(page: Page): Promise<number> {
  const answer = answerOf(page, REG_COMPLETE);
  await mainButton(page, en['account.signUp.create']).click();
  return (await answer).status();
}

function summaryLinks(page: Page) {
  return page.getByRole('main').locator('.rb-errsum a');
}

async function expectBoxesCleared(page: Page): Promise<void> {
  const boxes = otpBoxes(page);
  await expect(boxes).toHaveCount(6);
  for (let i = 0; i < 6; i += 1) {
    await expect(boxes.nth(i)).toHaveValue('');
    await expect(boxes.nth(i)).toHaveAttribute('aria-invalid', 'true');
  }
  await expect(boxes.first()).toBeFocused();
}

// A wait in Node.js: the wait of the page uses the timers of the page, which page.clock stops.
async function pause(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

// The messages of W stay for the whole run: each test counts from its own start.
async function smsCount(world: World, to: string): Promise<number> {
  return (await world.messages()).filter((m) => m.to === to).length;
}

// D+1: the IST day of the test minus 14 years, plus 1 day.
function tooYoung(): string {
  const today = new Date(Date.now() + IST_OFFSET_MS);
  const day = new Date(
    Date.UTC(today.getUTCFullYear() - 14, today.getUTCMonth(), today.getUTCDate() + 1),
  );
  return day.toISOString().slice(0, 10);
}

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: ORIGIN });
  return context.newPage();
}

test('TC-R1-44-22 the browser checks stop bad values and the server refuses a changed body', async ({
  page,
  world,
  accounts,
}) => {
  const rec = record(page.context());
  await page.goto('/sign-up');
  const apiRequests = () => rec.requests.filter((req) => pathOf(req.url).startsWith(API));

  // (a)
  await mainButton(page, en['account.action.sendOtp']).click();
  await expect(summaryLinks(page)).toHaveText([
    en['account.error.nameRequired'],
    en['account.error.dateOfBirthRequired'],
    en['account.error.mobile'],
  ]);
  expect(await fieldValues(page)).toEqual(['', '', '', '', '']);

  // (b)
  const [year = '', month = '', day = ''] = tooYoung().split('-');
  await fillDetails(page, { name: 'RIYA দাস', dateOfBirth: tooYoung(), mobile: '987650001' });
  await mainButton(page, en['account.action.sendOtp']).click();
  await expect(summaryLinks(page)).toHaveText([
    en['account.error.name'],
    en['account.error.dateOfBirth'],
    en['account.error.mobile'],
  ]);
  expect(await fieldValues(page)).toEqual(['RIYA দাস', day, month, year, '987650001']);
  await pause(300);
  expect(apiRequests()).toHaveLength(0);

  // (c)
  await page.route(`**${REG_START}`, async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...body, name: 'RIYA দাস' }) });
  });
  await fillDetails(page, N1);
  const code = await sendCode(page, world, N1_SMS);
  const start = answerOf(page, REG_START);
  expect(await verify(page, code)).toBe(200);
  expect((await start).status()).toBe(400);
  await expect(summaryLinks(page)).toHaveText([en['account.error.badRequest']]);
  expect(await accounts.accountRows()).toHaveLength(0);
});

test('TC-R1-44-23 a wrong code shows the tries left', async ({ page, world, accounts }) => {
  await page.goto('/sign-up');
  await page.clock.install();
  await fillDetails(page, N1);
  const code = await sendCode(page, world, N1_SMS);
  const main = page.getByRole('main');
  for (const left of ['4', '3', '2', '1']) {
    expect(await verify(page, wrongCode(code))).toBe(422);
    await expect(main).toContainText(at('account.error.otpWrongSms', { n: left }));
    await expectBoxesCleared(page);
  }
  expect(await verify(page, wrongCode(code))).toBe(422);
  await expect(main).toContainText(en['account.error.otpNoTries']);
  const verifyButton = mainButton(page, en['account.action.verify']);
  await expect(verifyButton).toHaveAttribute('aria-disabled', 'true');
  const reasonId = (await verifyButton.getAttribute('aria-describedby')) ?? '';
  await expect(page.locator(`[id="${reasonId}"]`)).toHaveText(en['account.error.otpNoTries']);

  const verifies = countRequests(page, OTP_VERIFY);
  await typeOtp(page, code);
  // aria-disabled: Playwright waits for an enabled button, so the click is forced.
  await verifyButton.click({ force: true });
  await pause(500);
  expect(verifies).toHaveLength(0);

  await page.clock.runFor(60_000);
  await accounts.clearOtpCooldowns();
  const before = (await world.messages()).length;
  const resent = answerOf(page, OTP_REQUEST);
  await main.getByRole('button', { name: 'Resend OTP', exact: true }).click();
  expect((await resent).status()).toBe(202);
  await expect(verifyButton).not.toHaveAttribute('aria-disabled', 'true');
  const next = await codeFor(world, N1_SMS, before);
  expect(await verify(page, next)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
});

test('TC-R1-44-24 a code expires after 10 minutes on the screen', async ({
  page,
  world,
  accounts,
}) => {
  await page.goto('/sign-up');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1_000);
  await fillDetails(page, N1);
  const code = await sendCode(page, world, N1_SMS);
  const main = page.getByRole('main');
  await expect(main).toContainText('The code is valid for 10 minutes.');
  await page.clock.runFor(599_000);
  await expect(main.getByRole('status')).not.toContainText(en['account.error.otpExpired']);
  await page.clock.runFor(1_000);
  await expect(main.getByRole('status')).toHaveText(en['account.error.otpExpired']);
  await expect(main.getByRole('button', { name: 'Resend OTP', exact: true })).toBeEnabled();

  const verifies = countRequests(page, OTP_VERIFY);
  await typeOtp(page, code);
  // The button is inactive (aria-disabled): the click is forced.
  await mainButton(page, en['account.action.verify']).click({ force: true });
  await pause(500);
  expect(verifies).toHaveLength(0);

  await accounts.clearOtpCooldowns();
  const before = (await world.messages()).length;
  const resent = answerOf(page, OTP_REQUEST);
  await main.getByRole('button', { name: 'Resend OTP', exact: true }).click();
  expect((await resent).status()).toBe(202);
  const next = await codeFor(world, N1_SMS, before);
  expect(await verify(page, next)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
});

test('TC-R1-44-25 the resend control counts down and the live region gets 2 texts', async ({
  page,
  world,
  accounts,
}) => {
  await page.goto('/sign-up');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1_000);
  await fillDetails(page, N1);
  const start = await smsCount(world, N1_SMS);
  await page.evaluate(() => {
    const store = window as unknown as { liveTexts: string[] };
    store.liveTexts = [];
    const main = document.querySelector('main');
    const read = (): void => {
      const text = main?.querySelector('[aria-live="polite"]')?.textContent ?? '';
      if (text !== '' && store.liveTexts.at(-1) !== text) store.liveTexts.push(text);
    };
    if (main !== null) {
      new MutationObserver(read).observe(main, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    }
  });
  await sendCode(page, world, N1_SMS);
  const resend = page.locator('.rb-otp-meta button:not(.rb-otp-show)');
  await expect(resend).toHaveText('Resend OTP in 1:00');
  await expect(resend).toBeDisabled();
  await page.clock.runFor(18_000);
  await expect(resend).toHaveText('Resend OTP in 0:42');
  await page.clock.runFor(42_000);
  await expect(resend).toHaveText('Resend OTP');
  await expect(resend).toBeEnabled();
  await expect(resend).toHaveClass(/rb-btn-tertiary/);
  expect(
    await page.evaluate(() => (window as unknown as { liveTexts: string[] }).liveTexts),
  ).toEqual(['You can get a new code in 1 minute.', 'You can now get a new code.']);

  await typeOtp(page, '111111');
  await accounts.clearOtpCooldowns();
  const before = (await world.messages()).length;
  const requests = countRequests(page, OTP_REQUEST);
  const resent = answerOf(page, OTP_REQUEST);
  await resend.click();
  expect((await resent).status()).toBe(202);
  await codeFor(world, N1_SMS, before);
  expect(requests).toHaveLength(1);
  expect((await smsCount(world, N1_SMS)) - start).toBe(2);
  await expect(resend).toHaveText('Resend OTP in 1:00');
  for (let i = 0; i < 6; i += 1) await expect(otpBoxes(page).nth(i)).toHaveValue('');
});

test('TC-R1-44-26 the limit of 5 codes in an hour shows with the wait', async ({
  page,
  world,
  accounts,
}) => {
  const start = await smsCount(world, N1_SMS);
  await accounts.fillOtpSends('sms', N1.mobile);
  await expect
    .poll(async () => (await smsCount(world, N1_SMS)) - start, { timeout: MESSAGE_LIMIT_MS })
    .toBe(5);
  await page.goto('/sign-up');
  await fillDetails(page, N1);
  const answer = answerOf(page, OTP_REQUEST);
  await mainButton(page, en['account.action.sendOtp']).click();
  const res = await answer;
  expect(res.status()).toBe(429);
  const s = Number(res.headers()['retry-after']);
  expect(s).toBeGreaterThanOrEqual(1);
  expect(s).toBeLessThanOrEqual(3600);
  const main = page.getByRole('main');
  await expect(main).toContainText(
    `You asked for too many codes. Try again in ${String(formatWait('en', s))}.`,
  );
  await expect(otpBoxes(page)).toHaveCount(0);
  const allowed = [s, s - 1, s - 2].map((n) => `Send OTP in ${formatCountdown('en', n)}`);
  const label = (await main.locator('form button[type="submit"]').first().textContent()) ?? '';
  expect(allowed).toContain(label);
  await pause(1_000);
  expect((await smsCount(world, N1_SMS)) - start).toBe(5);
});

test('TC-R1-44-27 a second request in the resend wait shows the wait', async ({ page, world }) => {
  test.setTimeout(90_000);
  const start = await smsCount(world, N1_SMS);
  const second = await page.context().newPage();
  for (const p of [page, second]) {
    await p.goto('/sign-up');
    await fillDetails(p, N1);
  }
  const code = await sendCode(page, world, N1_SMS);
  await expect(page.locator('.rb-otp-meta button:not(.rb-otp-show)')).toHaveText(
    /Resend OTP in (1:00|0:5[0-9])/,
  );
  await pause(18_000);
  const answer = answerOf(second, OTP_REQUEST);
  await mainButton(second, en['account.action.sendOtp']).click();
  const res = await answer;
  expect(res.status()).toBe(429);
  const s = Number(res.headers()['retry-after']);
  expect(s).toBeGreaterThanOrEqual(40);
  expect(s).toBeLessThanOrEqual(43);
  await expect(second.getByRole('main')).toContainText(
    `You asked for too many codes. Try again in ${String(formatWait('en', s))}.`,
  );
  await expect(second.getByRole('main').locator('form button[type="submit"]').first()).toHaveText(
    /Send OTP in 0:[34][0-9]/,
  );
  await pause(1_000);
  expect((await smsCount(world, N1_SMS)) - start).toBe(1);
  expect(await verify(page, code)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
});

test('TC-R1-44-28 the email step checks the email and shows a taken email', async ({
  page,
  world,
}) => {
  await world.seedAccount(A1);
  await signUpToStep2(page, world, N1);
  const main = page.getByRole('main');
  const email = field(page, en['account.field.email']);
  const requests: Request[] = [];
  page.on('request', (req) => {
    if (pathOf(req.url()).startsWith(API)) requests.push(req);
  });

  // (a), (b)
  await mainButton(page, en['account.action.sendOtp']).click();
  await expect(page.locator('#email-error')).toHaveText(en['account.error.emailRequired']);
  await email.fill('riya.das@example');
  await mainButton(page, en['account.action.sendOtp']).click();
  await expect(page.locator('#email-error')).toHaveText(en['account.error.email']);
  await pause(300);
  expect(requests).toHaveLength(0);

  // (c)
  await email.fill(A1.email);
  const code = await sendCode(page, world, A1.email);
  const taken = answerOf(page, REG_EMAIL);
  expect(await verify(page, code)).toBe(200);
  expect((await taken).status()).toBe(409);
  await expect(main).toContainText(en['account.error.emailTaken']);
  const alert = main.getByRole('alert');
  await expect(alert.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/log-in');
  await expect(alert).not.toContainText('mobile');
  await expect(main).not.toContainText(A1.mobile);
  await expect(email).toHaveValue(A1.email);
  await expect(email).toBeFocused();
  await expect(email).not.toHaveAttribute('readonly', /.*/);

  // (d)
  await email.fill(N1.email);
  const next = await sendCode(page, world, N1.email);
  await expect(main).toContainText('Sent to ri***@example.test');
  expect(await verify(page, wrongCode(next))).toBe(422);
  await expect(main).toContainText(at('account.error.otpWrongEmail', { n: '4' }));
});

test('TC-R1-44-29 a taken mobile number shows the links to log in and to reset', async ({
  page,
  world,
  accounts,
}) => {
  await world.seedAccount(A1);
  await page.goto('/sign-up');
  await fillDetails(page, { name: 'NEW NAME', dateOfBirth: '2000-01-01', mobile: A1.mobile });
  const code = await sendCode(page, world, `+91${A1.mobile}`);
  const start = answerOf(page, REG_START);
  expect(await verify(page, code)).toBe(200);
  expect((await start).status()).toBe(409);
  const main = page.getByRole('main');
  await expect(main).toContainText(en['account.error.mobileTaken']);
  const alert = main.getByRole('alert');
  await expect(alert.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/log-in');
  await expect(alert.getByRole('link', { name: 'reset your password' })).toHaveAttribute(
    'href',
    '/reset-password',
  );
  for (const text of ['ANANYA', A1.email, 'WBPRB26R0000001']) {
    await expect(main).not.toContainText(text);
  }
  expect(await accounts.accountRows()).toHaveLength(1);
});

test('TC-R1-44-30 an expired draft shows Start again', async ({ page, world, accounts }) => {
  await signUpToStep3(page, world, N1);
  await accounts.expireRegistrationDrafts();
  await typePasswords(page, N1.password);
  expect(await createAccount(page)).toBe(422);
  const main = page.getByRole('main');
  await expect(main).toContainText(en['account.error.registrationExpired']);
  await mainButton(page, en['account.action.startAgain']).click();
  await expect(page.getByRole('heading', { name: en['account.signUp.details.h2'] })).toBeVisible();
  expect(await fieldValues(page)).toEqual(['Riya Das', '20', '05', '2004', N1.mobile]);
  await expect(otpBoxes(page)).toHaveCount(0);
  expect(await accounts.accountRows()).toHaveLength(0);
  expect((await page.context().cookies()).some((c) => c.name === SESSION_COOKIE)).toBe(false);
});

test('TC-R1-44-31 the password rules of step 3', async ({ page, world }) => {
  await signUpToStep3(page, world, N1);
  const completes = countRequests(page, REG_COMPLETE);
  const create = mainButton(page, en['account.signUp.create']);

  // (a), (b), (c)
  await typePasswords(page, 'Abcdefgh1');
  await create.click();
  await expect(page.locator('#password-error')).toHaveText(en['account.error.passwordTooShort']);
  await typePasswords(page, 'x20040520-Stitch');
  await create.click();
  await expect(page.locator('#password-error')).toHaveText(
    en['account.error.passwordPersonalData'],
  );
  await typePasswords(page, 'Kantha-Stitch-2027', 'Kantha-Stitch-2028');
  await create.click();
  await expect(page.locator('#confirm-error')).toHaveText(en['account.error.passwordMismatch']);
  await pause(300);
  expect(completes).toHaveLength(0);

  // (d)
  await page.route(
    `**${REG_COMPLETE}`,
    async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
      await route.continue({ postData: JSON.stringify({ ...body, password: 'pw9876500011-ok' }) });
    },
    { times: 1 },
  );
  await typePasswords(page, N1.password);
  expect(await createAccount(page)).toBe(422);
  await expect(page.locator('#password-error')).toHaveText(
    en['account.error.passwordPersonalData'],
  );
  await expect(field(page, en['account.field.password'])).toHaveValue('');
  await expect(field(page, en['account.field.confirm'])).toHaveValue('');
  await expect(page.getByRole('heading', { name: en['account.signUp.password.h2'] })).toBeVisible();

  // (e)
  await typePasswords(page, N1.password);
  expect(await createAccount(page)).toBe(201);
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
});

test('TC-R1-44-32 a double click sends 1 request', async ({ page, world, accounts, browser }) => {
  await signUpToStep3(page, world, N1);
  await typePasswords(page, N1.password);
  const completes = countRequests(page, REG_COMPLETE);
  await page.route(`**${REG_COMPLETE}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  const create = page.getByRole('main').locator('form button[type="submit"]');
  await create.dblclick();
  await expect(create).toHaveAttribute('aria-busy', 'true');
  await expect(create).toHaveText(en['account.signUp.creating']);
  await field(page, en['account.field.confirm']).press('Enter');
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
  expect(completes).toHaveLength(1);
  const [row] = await accounts.accountRows();
  expect(await accounts.accountRows()).toHaveLength(1);
  const audit = await accounts.auditActions('account.register');
  expect(audit.filter((event) => event.object_id === row?.id)).toHaveLength(1);

  // A second registration: a double click of Send OTP and of Verify in steps 1 and 2.
  const other = await newPage(browser);
  const person = { ...N1, mobile: '9876500013', email: 'second@example.test' };
  const sms = `+91${person.mobile}`;
  const smsStart = await smsCount(world, sms);
  const emailStart = await smsCount(world, person.email);
  const sends = countRequests(other, OTP_REQUEST);
  const verifies = countRequests(other, OTP_VERIFY);
  await other.goto('/sign-up');
  await fillDetails(other, person);
  let before = (await world.messages()).length;
  await mainButton(other, en['account.action.sendOtp']).dblclick();
  const mobileCode = await codeFor(world, sms, before);
  await typeOtp(other, mobileCode);
  await mainButton(other, en['account.action.verify']).dblclick();
  await expect(other.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
  await field(other, en['account.field.email']).fill(person.email);
  before = (await world.messages()).length;
  await mainButton(other, en['account.action.sendOtp']).dblclick();
  const emailCode = await codeFor(world, person.email, before);
  await typeOtp(other, emailCode);
  await mainButton(other, en['account.action.verify']).dblclick();
  await expect(
    other.getByRole('heading', { name: en['account.signUp.password.h2'] }),
  ).toBeVisible();
  await pause(500);
  expect(sends).toHaveLength(2);
  expect(verifies).toHaveLength(2);
  expect((await smsCount(world, sms)) - smsStart).toBe(1);
  expect((await smsCount(world, person.email)) - emailStart).toBe(1);
  await other.context().close();
});

test('TC-R1-44-33 a repeated complete after a lost answer does not make 2 accounts', async ({
  page,
  world,
  accounts,
}) => {
  test.setTimeout(60_000);
  await signUpToStep3(page, world, N1);
  // The first complete request goes to C, and C waits for the lock of candidate_account longer
  // than the time limit of the page (ACCOUNT_API_TIMEOUT_MS, 10 s): the page stops its wait, so the
  // answer never reaches it. After the end of the lock, C makes the account.
  const release = await accounts.holdAccountWrites();
  const main = page.getByRole('main');
  try {
    const sent = page.waitForRequest((req) => req.url().endsWith(REG_COMPLETE));
    await typePasswords(page, N1.password);
    await mainButton(page, en['account.signUp.create']).click();
    await sent;
    await expect(main).toContainText(en['account.error.server'], { timeout: 15_000 });
  } finally {
    await release();
  }
  await expect.poll(async () => (await accounts.accountRows()).length).toBe(1);
  expect(await createAccount(page)).toBe(422);
  await expect(main).toContainText(en['account.error.registrationMaybeDone']);
  await expect(main.getByRole('alert').getByRole('link', { name: 'Log in' })).toHaveAttribute(
    'href',
    '/log-in',
  );
  expect(await accounts.accountRows()).toHaveLength(1);
});

test('TC-R1-44-34 2 registrations of 1 mobile number at the same time make 1 account', async ({
  page,
  world,
  accounts,
  browser,
}) => {
  // The audit table keeps the rows of the earlier tests: only the rows from here count.
  const registersBefore = (await accounts.auditActions('account.register')).length;
  const other = await newPage(browser);
  await signUpToStep3(page, world, { ...N1, email: 'x@example.test' });
  await accounts.clearOtpCooldowns();
  await signUpToStep3(other, world, { ...N1, email: 'y@example.test' });
  const pages = [page, other];
  for (const p of pages) await typePasswords(p, N1.password);
  await Promise.all(pages.map((p) => mainButton(p, en['account.signUp.create']).click()));
  const done = (p: Page): boolean => pathOf(p.url()) === '/sign-up/done';
  await expect.poll(() => pages.filter(done).length, { timeout: 15_000 }).toBe(1);
  const loser = done(page) ? other : page;
  const main = loser.getByRole('main');
  await expect(main).toContainText(en['account.error.accountTakenNow']);
  await expect(main.getByRole('alert').getByRole('link', { name: 'Log in' })).toHaveAttribute(
    'href',
    '/log-in',
  );
  const rows = await accounts.accountRows();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.mobile).toBe(N1.mobile);
  const audit = (await accounts.auditActions('account.register')).slice(registersBefore);
  expect(audit).toHaveLength(1);
  expect(audit[0]?.object_id).toBe(rows[0]?.id);
  expect((await loser.context().cookies()).some((c) => c.name === SESSION_COOKIE)).toBe(false);
  await other.context().close();
});

test('TC-R1-44-35 the screen solves the bot check after 428', async ({ page, world, accounts }) => {
  await page.goto('/sign-up');
  await accounts.useUpBotCheck(page, 'registration');
  const rec = record(page.context());
  const calls: string[] = [];
  page.on('response', (res) => {
    const path = pathOf(res.url());
    if (path.startsWith(API)) calls.push(`${path} ${String(res.status())}`);
  });
  // The challenge answer waits 1 s, so the status text can be read.
  await page.route(`**${CHALLENGE}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await fillDetails(page, N1);
  const code = await sendCode(page, world, N1_SMS);
  await typeOtp(page, code);
  await mainButton(page, en['account.action.verify']).click();
  await expect(
    page.getByRole('main').getByRole('status').filter({ hasText: en['account.status.botCheck'] }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
  expect(calls).toEqual([
    `${OTP_REQUEST} 202`,
    `${OTP_VERIFY} 200`,
    `${REG_START} 428`,
    `${CHALLENGE} 200`,
    `${REG_START} 201`,
  ]);
  const challenge = rec.requests.find((req) => pathOf(req.url) === CHALLENGE);
  expect(JSON.parse(challenge?.body ?? '{}')).toEqual({ action: 'registration' });
  const starts = rec.requests
    .filter((req) => pathOf(req.url) === REG_START)
    .map((req) => JSON.parse(req.body ?? '{}') as Record<string, unknown>);
  expect(starts).toHaveLength(2);
  expect(starts[1]?.verificationToken).toBe(starts[0]?.verificationToken);
  expect(starts[0]?.botCheck).toBeUndefined();
  expect(starts[1]?.botCheck).toEqual({
    challenge: expect.any(String) as unknown,
    nonce: expect.any(String) as unknown,
  });
});

test('TC-R1-44-35 the screen solves the bot check of the OTP request', async ({
  page,
  accounts,
}) => {
  await page.goto('/sign-up');
  await accounts.useUpBotCheck(page, 'otp_request');
  const rec = record(page.context());
  const calls: string[] = [];
  page.on('response', (res) => {
    const path = pathOf(res.url());
    if (path.startsWith(API)) calls.push(`${path} ${String(res.status())}`);
  });
  await fillDetails(page, N1);
  await mainButton(page, en['account.action.sendOtp']).click();
  await expect(otpBoxes(page)).toHaveCount(6);
  expect(calls).toEqual([`${OTP_REQUEST} 428`, `${CHALLENGE} 200`, `${OTP_REQUEST} 202`]);
  const challenge = rec.requests.find((req) => pathOf(req.url) === CHALLENGE);
  expect(JSON.parse(challenge?.body ?? '{}')).toEqual({ action: 'otp_request' });
});

test('TC-R1-44-35 a second 428 shows that the bot check failed', async ({
  page,
  world,
  accounts,
}) => {
  await page.goto('/sign-up');
  await accounts.useUpBotCheck(page, 'registration');
  let starts = 0;
  await page.route(`**${REG_START}`, async (route) => {
    starts += 1;
    if (starts === 1) {
      await route.continue();
      return;
    }
    await route.fulfill({ status: 428, json: { error: 'bot_check_required', requestId: 'r1' } });
  });
  await fillDetails(page, N1);
  const code = await sendCode(page, world, N1_SMS);
  await typeOtp(page, code);
  await mainButton(page, en['account.action.verify']).click();
  await expect(page.getByRole('main')).toContainText(en['account.error.botCheckFailed']);
  await pause(1_000);
  expect(starts).toBe(2);
});

test('TC-R1-44-36 a token that is not valid asks for a new code', async ({
  page,
  world,
  accounts,
}) => {
  await page.goto('/sign-up');
  await fillDetails(page, N1);
  await page.route(
    `**${REG_START}`,
    async (route) => {
      await accounts.expireVerificationTokens();
      await route.continue();
    },
    { times: 1 },
  );
  const code = await sendCode(page, world, N1_SMS);
  const start = answerOf(page, REG_START);
  expect(await verify(page, code)).toBe(200);
  expect((await start).status()).toBe(422);
  await expect(page.getByRole('main')).toContainText(en['account.error.verificationInvalid']);
  await expect(otpBoxes(page)).toHaveCount(0);
  await expect(mainButton(page, en['account.action.sendOtp'])).toBeVisible();
  expect(await fieldValues(page)).toEqual(['Riya Das', '20', '05', '2004', N1.mobile]);

  await accounts.clearOtpCooldowns();
  const next = await sendCode(page, world, N1_SMS);
  const again = answerOf(page, REG_START);
  expect(await verify(page, next)).toBe(200);
  expect((await again).status()).toBe(201);
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
});

test('TC-R1-44-38 (b) with no JavaScript the sign-up form sends nothing', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled: false });
  const rec = record(context);
  const page = await context.newPage();
  // The browser loads a font file when a text first needs it, also after the load event and
  // after a key press: a font file is not a send of the form. Each other request counts.
  const sends: string[] = [];
  page.on('request', (req) => {
    if (isFontFile(req)) return;
    sends.push(`${req.method()} ${req.resourceType()} ${req.url()}`);
  });
  await page.goto('/sign-up');
  const loaded = sends.length;
  await fillDetails(page, N1);
  await field(page, en['account.field.mobile']).press('Enter');
  await pause(1_000);
  expect(sends.slice(loaded)).toEqual([]);
  await expect(mainButton(page, en['account.action.sendOtp'])).toBeDisabled();
  // getByText skips the text of a noscript element.
  await expect(page.locator('main .rb-notice-warning')).toHaveText(en['account.noscript']);
  for (const req of rec.requests) {
    expect(req.url).not.toContain(N1.mobile);
    expect(req.url).not.toContain('Riya');
  }
  await context.close();
});
