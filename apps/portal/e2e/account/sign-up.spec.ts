// The registration screens (R1-44 Task 7): /sign-up with the mobile OTP, the email OTP and the
// password, then /sign-up/done; the Bengali pages; no secret leaks; the landmarks and the titles.
import type { Page } from '@playwright/test';
import bn from '../../i18n/account.bn.json' with { type: 'json' };
import en from '../../i18n/account.en.json' with { type: 'json' };
import { V1280 } from '../helpers';
import { ORIGIN, type AccountInput, type World } from '../profile/world';
import { otpBoxes, signUpToStep2, signUpToStep3, typeOtp } from './flows';
import { record } from './recorder';
import { codeFor, expect, firstNumberToday, N1, N2, test, wrongCode } from './support';

type Lang = 'en' | 'bn';
type Texts = typeof en;

const API = '/candidate/v1/';
const OTP_REQUEST = '/candidate/v1/otp/request';
const OTP_VERIFY = '/candidate/v1/otp/verify';
const REG_COMPLETE = '/candidate/v1/registration/complete';
const SESSION_COOKIE = '__Host-prb_session';
const N1_SMS = `+91${N1.mobile}`;

test.use({ viewport: V1280 });

function textsOf(lang: Lang): Texts {
  return lang === 'bn' ? bn : en;
}

function pathOf(url: string): string {
  return new URL(url).pathname;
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

// The title of a step: pageTitle([step, 'Sign up']) of @prb/ui.
function stepTitle(lang: Lang, step: 1 | 2 | 3): string {
  const t = textsOf(lang);
  const name = [t['account.signUp.step1'], t['account.signUp.step2'], t['account.signUp.step3']][
    step - 1
  ];
  return `${String(name)} – ${t['account.signUp.title']} – WBPRB`;
}

async function fillDetails(page: Page, person: AccountInput, lang: Lang = 'en'): Promise<void> {
  const t = textsOf(lang);
  await field(page, t['account.field.name']).fill(person.name);
  const [year = '', month = '', day = ''] = person.dateOfBirth.split('-');
  const parts = page
    .getByRole('group', { name: t['account.field.dateOfBirth'] })
    .getByRole('textbox');
  await parts.nth(0).fill(day);
  await parts.nth(1).fill(month);
  await parts.nth(2).fill(year);
  await field(page, t['account.field.mobile']).fill(person.mobile);
}

// Send OTP; the code that W sent.
async function sendCode(page: Page, world: World, to: string, lang: Lang = 'en'): Promise<string> {
  const before = (await world.messages()).length;
  const answer = answerOf(page, OTP_REQUEST);
  await mainButton(page, textsOf(lang)['account.action.sendOtp']).click();
  expect((await answer).status()).toBe(202);
  await expect(otpBoxes(page)).toHaveCount(6);
  return codeFor(world, to, before);
}

async function verify(page: Page, code: string, lang: Lang = 'en'): Promise<number> {
  await typeOtp(page, code);
  const answer = answerOf(page, OTP_VERIFY);
  await mainButton(page, textsOf(lang)['account.action.verify']).click();
  return (await answer).status();
}

async function typePasswords(page: Page, password: string, lang: Lang = 'en'): Promise<void> {
  const t = textsOf(lang);
  await field(page, t['account.field.password']).fill(password);
  await field(page, t['account.field.confirm']).fill(password);
}

async function expectStep(page: Page, step: 1 | 2 | 3): Promise<void> {
  const names = [
    en['account.signUp.step1'],
    en['account.signUp.step2'],
    en['account.signUp.step3'],
  ];
  await expect(page).toHaveURL(`${ORIGIN}/sign-up`);
  await expect(page.locator('.rb-stepper [aria-current="step"]')).toContainText(
    String(names[step - 1]),
  );
  const compact = page.locator('.rb-stepper-compact');
  await expect(compact).toContainText(`Step ${String(step)} of 3`);
  await expect(compact).toBeHidden();
  await expect(page.locator('.rb-stepper [data-state="done"]')).toHaveCount(step - 1);
  if (step > 1) await expect(page.locator('.rb-stepper')).toContainText('Completed');
}

// The values of each password field and each OTP box of the page.
async function secretFieldValues(page: Page): Promise<string[]> {
  return page
    .locator('input[type="password"], .rb-otp input')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
}

// After Back: the page is /sign-up again, it starts at step 1 (no step comes back from the
// browser history), and no input of the page holds the typed secret.
async function expectNoSecretAfterBack(page: Page, secret: string): Promise<void> {
  await expect(page).toHaveURL(`${ORIGIN}/sign-up`);
  await expect(page.getByRole('heading', { name: en['account.signUp.details.h2'] })).toBeVisible();
  const values = await page
    .locator('main input')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect(values.length).toBeGreaterThan(0);
  for (const value of values) expect(value).not.toContain(secret);
  expect(await secretFieldValues(page)).toEqual([]);
  expect(await page.getByRole('main').textContent()).not.toContain(secret);
}

test('TC-R1-44-20 a new person registers with the mobile OTP, the email OTP and a password', async ({
  page,
  world,
  accounts,
}) => {
  const rec = record(page.context());
  rec.addSecret(N1.password);
  const sent = (await world.messages()).length;
  const calls: string[] = [];
  page.on('response', (res) => {
    const path = pathOf(res.url());
    if (path.startsWith(API))
      calls.push(`${res.request().method()} ${path} ${String(res.status())}`);
  });

  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'Sign up', exact: true }).click();
  await expectStep(page, 1);
  await fillDetails(page, N1);
  const mobileCode = await sendCode(page, world, N1_SMS);
  rec.addSecret(mobileCode);
  await expect(page.getByRole('main')).toContainText('Sent to +91 98XXXXX011');
  expect(await verify(page, mobileCode)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();
  await expectStep(page, 2);

  await field(page, en['account.field.email']).fill(N1.email);
  const emailCode = await sendCode(page, world, N1.email);
  rec.addSecret(emailCode);
  await expect(page.getByRole('main')).toContainText('Sent to ri***@example.test');
  expect(await verify(page, emailCode)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.password.h2'] })).toBeVisible();
  await expectStep(page, 3);

  await typePasswords(page, N1.password);
  await mainButton(page, en['account.signUp.create']).click();
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
  const main = page.getByRole('main');
  await expect(main).toContainText(en['account.done.ready']);
  await expect(main.locator('.rb-id')).toHaveText(firstNumberToday());
  const profileLink = main.getByRole('link', { name: en['account.done.profile'] });
  await expect(profileLink).toHaveAttribute('href', '/profile');

  expect(calls.slice(0, 7)).toEqual([
    `POST ${OTP_REQUEST} 202`,
    `POST ${OTP_VERIFY} 200`,
    'POST /candidate/v1/registration/start 201',
    `POST ${OTP_REQUEST} 202`,
    `POST ${OTP_VERIFY} 200`,
    'POST /candidate/v1/registration/email 204',
    `POST ${REG_COMPLETE} 201`,
  ]);
  const otpBodies = rec.requests
    .filter((req) => pathOf(req.url) === OTP_REQUEST)
    .map((req) => JSON.parse(req.body ?? '{}') as unknown);
  expect(otpBodies).toEqual([
    { purpose: 'registration', channel: 'sms', recipient: N1.mobile },
    { purpose: 'registration', channel: 'email', recipient: N1.email },
  ]);

  const cookie = (await page.context().cookies()).find((c) => c.name === SESSION_COOKIE);
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.secure).toBe(true);
  expect(cookie?.sameSite).toBe('Strict');

  await profileLink.click();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(page.getByRole('main')).toContainText('RIYA DAS');

  const rows = await accounts.accountRows();
  expect(rows).toHaveLength(1);
  const [row] = rows;
  expect(row?.name).toBe('RIYA DAS');
  const dob = row?.date_of_birth as Date;
  expect(
    `${String(dob.getFullYear())}-${String(dob.getMonth() + 1).padStart(2, '0')}-${String(dob.getDate()).padStart(2, '0')}`,
  ).toBe(N1.dateOfBirth);
  expect(row?.mobile).toBe(N1.mobile);
  expect(row?.email).toBe(N1.email);
  const audit = await accounts.auditActions('account.register');
  expect(audit.filter((event) => event.object_id === row?.id)).toHaveLength(1);
  const messages = (await world.messages()).slice(sent);
  // A message of an earlier test can arrive late: count the messages with the codes of this test.
  expect(messages.filter((m) => m.to === N1_SMS && m.text.includes(mobileCode))).toHaveLength(1);
  expect(messages.filter((m) => m.to === N1.email && m.text.includes(emailCode))).toHaveLength(1);
  await rec.expectNoLeak(await accounts.logs());
});

test('TC-R1-44-21 the registration in Bengali keeps a Bengali name in NFC', async ({
  page,
  world,
  accounts,
}) => {
  const rec = record(page.context());
  // The name with the 1 code point U+09DF; the stored form has U+09AF U+09BC.
  const typed = 'রিয়া দাস';
  const stored = typed.normalize('NFC');
  expect(stored).toContain('য়');
  const person = { ...N2, name: typed };
  const html = page.locator('html');

  await page.goto('/bn/sign-up');
  await expect(html).toHaveAttribute('lang', 'bn');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(bn['account.signUp.h1']);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
    bn['account.signUp.details.h2'],
  );
  await expect(page.locator('.rb-stepper')).toHaveAttribute(
    'aria-label',
    bn['account.signUp.steps'],
  );
  await expect(page.locator('.rb-stepper [aria-current="step"]')).toContainText(
    bn['account.signUp.step1'],
  );
  await expect(page).toHaveTitle(stepTitle('bn', 1));
  await fillDetails(page, person, 'bn');
  await page.clock.install();
  const mobileCode = await sendCode(page, world, `+91${N2.mobile}`, 'bn');
  await expect(page.locator('.rb-otp-meta button:not(.rb-otp-show)')).toHaveText(/[০-৯]:[০-৯]{2}/);
  expect(await verify(page, mobileCode, 'bn')).toBe(200);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
    bn['account.signUp.email.h2'],
  );
  await expect(html).toHaveAttribute('lang', 'bn');

  await field(page, bn['account.field.email']).fill(N2.email);
  const emailCode = await sendCode(page, world, N2.email, 'bn');
  expect(await verify(page, emailCode, 'bn')).toBe(200);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
    bn['account.signUp.password.h2'],
  );
  await typePasswords(page, N2.password, 'bn');
  await mainButton(page, bn['account.signUp.create']).click();

  await expect(page).toHaveURL(`${ORIGIN}/bn/sign-up/done`);
  await expect(html).toHaveAttribute('lang', 'bn');
  const main = page.getByRole('main');
  await expect(main).toContainText(bn['account.done.ready']);
  await expect(main.locator('.rb-id')).toHaveText(firstNumberToday());
  await expect(main.getByRole('link', { name: bn['account.done.profile'] })).toHaveAttribute(
    'href',
    '/bn/profile',
  );
  expect(await main.textContent()).toContain(stored);

  const rows = await accounts.accountRows();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.name).toBe(stored);
  expect(String(rows[0]?.name)).not.toContain('য়');
  for (const req of rec.requests) {
    if (req.url.startsWith('http')) expect(new URL(req.url).host).toBe('localhost:3100');
  }
});

// A sign-up page that the browser brings back (Back) shows no OTP code and no password: the
// browser keeps no typed secret in the history (form restore, back-forward cache).
test('TC-R1-44-37 (back) a sign-up page that comes back has no typed secret', async ({
  page,
  world,
}) => {
  await signUpToStep2(page, world, N1);
  await field(page, en['account.field.email']).fill(N1.email);
  const code = await sendCode(page, world, N1.email);
  await typeOtp(page, code);
  const typed = await secretFieldValues(page);
  expect(typed).toHaveLength(6);
  expect(typed.join('')).toBe(code);

  await page.goto('/log-in');
  await page.goBack();
  await expectNoSecretAfterBack(page, code);
});

test('TC-R1-44-37 (back) the password page that comes back has no typed password', async ({
  page,
  world,
}) => {
  await signUpToStep3(page, world, N1);
  await typePasswords(page, N1.password);
  expect(await secretFieldValues(page)).toEqual([N1.password, N1.password]);

  await page.goto('/log-in');
  await page.goBack();
  await expectNoSecretAfterBack(page, N1.password);
});

test('TC-R1-44-37 no secret leaks in the registration flow', async ({ page, world, accounts }) => {
  const rec = record(page.context());
  rec.addSecret(N1.password);
  const urls: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) urls.push(frame.url());
  });

  await page.goto('/');
  await page.goto('/sign-up');
  await page.clock.install();
  await fillDetails(page, N1);
  const main = page.getByRole('main');
  const first = await sendCode(page, world, N1_SMS);
  rec.addSecret(first);
  expect(await verify(page, wrongCode(first))).toBe(422);
  await page.clock.runFor(60_000);
  await accounts.clearOtpCooldowns();
  let before = (await world.messages()).length;
  await main.getByRole('button', { name: 'Resend OTP', exact: true }).click();
  const second = await codeFor(world, N1_SMS, before);
  rec.addSecret(second);
  expect(await verify(page, second)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.email.h2'] })).toBeVisible();

  await field(page, en['account.field.email']).fill(N1.email);
  const third = await sendCode(page, world, N1.email);
  rec.addSecret(third);
  expect(await verify(page, wrongCode(third))).toBe(422);
  await page.clock.runFor(60_000);
  await accounts.clearOtpCooldowns();
  before = (await world.messages()).length;
  await main.getByRole('button', { name: 'Resend OTP', exact: true }).click();
  const fourth = await codeFor(world, N1.email, before);
  rec.addSecret(fourth);
  expect(await verify(page, fourth)).toBe(200);
  await expect(page.getByRole('heading', { name: en['account.signUp.password.h2'] })).toBeVisible();

  await typePasswords(page, N1.password);
  await mainButton(page, en['account.signUp.create']).click();
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
  await page.reload();
  await expect(page.getByRole('main').locator('.rb-id')).toHaveText(firstNumberToday());

  // The first back navigation goes to /profile (a logged-in candidate on /sign-up goes to
  // /profile, TC-R1-44-46 (d)). The fields that come back are checked in TC-R1-44-37 (back).
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/profile`);

  for (const url of urls) {
    if (!url.startsWith('http')) continue;
    const parsed = new URL(url);
    expect(['/', '/sign-up', '/sign-up/done', '/profile']).toContain(parsed.pathname);
    expect(parsed.search).toBe('');
  }
  for (const res of rec.answers) {
    if (!pathOf(res.url).startsWith(API)) continue;
    for (const code of [first, second, third, fourth]) expect(res.body).not.toContain(code);
  }
  await rec.expectNoLeak(await accounts.logs());
});

test('TC-R1-44-81 (sign-up) the pages have the language, 1 h1 and the step title', async ({
  page,
  world,
}) => {
  await page.goto('/sign-up');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('h1')).toHaveCount(1);
  for (const role of ['banner', 'main', 'contentinfo'] as const) {
    await expect(page.getByRole(role)).toHaveCount(1);
  }
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page).toHaveTitle(stepTitle('en', 1));

  await signUpToStep2(page, world, N1);
  await expect(page).toHaveTitle(stepTitle('en', 2));
  await field(page, en['account.field.email']).fill(N1.email);
  const code = await sendCode(page, world, N1.email);
  expect(await verify(page, code)).toBe(200);
  await expect(page).toHaveTitle(stepTitle('en', 3));
  await expect(page.locator('h1')).toHaveCount(1);

  await typePasswords(page, N1.password);
  await mainButton(page, en['account.signUp.create']).click();
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
  await expect(page).toHaveTitle(`${en['account.done.title']} – WBPRB`);
  await expect(page.locator('h1')).toHaveCount(1);
  for (const role of ['banner', 'navigation', 'main', 'contentinfo'] as const) {
    await expect(page.getByRole(role).first()).toBeVisible();
  }

  await page.context().clearCookies();
  await page.goto('/bn/sign-up');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page).toHaveTitle(stepTitle('bn', 1));
});

test('R1-44 guard: /sign-up/done with no session goes to the log-in page', async ({ page }) => {
  const answer = await page.request.get('/sign-up/done', { maxRedirects: 0 });
  expect([303, 307, 308]).toContain(answer.status());
  expect(answer.headers().location).toMatch(/^(http:\/\/localhost:3100)?\/log-in$/);
  expect(await answer.text()).not.toMatch(/WBPRB[0-9]{2}R/);
});

test('R1-44 guard: /sign-up with a session goes to the profile', async ({ page, world }) => {
  await signUpToStep3(page, world, N1);
  await typePasswords(page, N1.password);
  await mainButton(page, en['account.signUp.create']).click();
  await expect(page).toHaveURL(`${ORIGIN}/sign-up/done`);
  await page.goto('/bn/sign-up');
  await expect(page).toHaveURL(`${ORIGIN}/bn/profile`);
});
