// The change of the mobile number or the email ID with 2 OTPs (TC-R1-44-65 to TC-R1-44-73 and the
// contact pages of TC-R1-44-81).
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { formatWait } from '../../lib/account-format';
import { A1, A2, ORIGIN, type World } from '../profile/world';
import { otpBoxes, typeOtp } from './flows';
import { record, type Recorder } from './recorder';
import { codeFor, expect, test, wrongCode, type AccountWorld } from './support';

const SESSION_COOKIE = '__Host-prb_session';
const OTP = '/candidate/v1/account/contact-change/otp';
const VERIFY = '/candidate/v1/account/contact-change/verify';
const CHANGE = '/candidate/v1/account/contact-change';
const SESSION = '/candidate/v1/session';
const NOTICE = 'contact details were changed';
const SMS_NOTICE =
  'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB';

type Lang = 'en' | 'bn';
const TEXTS: Record<Lang, Record<string, string>> = {
  en: JSON.parse(
    readFileSync(new URL('../../i18n/account.en.json', import.meta.url), 'utf8'),
  ) as Record<string, string>,
  bn: JSON.parse(
    readFileSync(new URL('../../i18n/account.bn.json', import.meta.url), 'utf8'),
  ) as Record<string, string>,
};

function text(lang: Lang, key: string): string {
  const value = TEXTS[lang][key];
  if (value === undefined) throw new Error(`no text ${key}`);
  return value;
}

function main(page: Page): Locator {
  return page.getByRole('main');
}

function button(page: Page, name: string): Locator {
  return main(page).getByRole('button', { name, exact: true });
}

function newValueField(page: Page): Locator {
  return main(page).locator('#new-value');
}

async function sessionValue(page: Page): Promise<string | undefined> {
  return (await page.context().cookies()).find((c) => c.name === SESSION_COOKIE)?.value;
}

// The events account.contact_change of the account (the audit table keeps the rows of the
// earlier tests).
async function changeEvents(
  accounts: AccountWorld,
  accountId: string,
): Promise<Record<string, unknown>[]> {
  return (await accounts.auditActions('account.contact_change')).filter(
    (row) => row.object_id === accountId,
  );
}

function apiCalls(rec: Recorder): { path: string; body: unknown }[] {
  return rec.requests
    .filter((req) => new URL(req.url).pathname.startsWith(CHANGE))
    .map((req) => ({
      path: new URL(req.url).pathname,
      body: req.body === null ? null : (JSON.parse(req.body) as unknown),
    }));
}

function apiStatuses(rec: Recorder): number[] {
  return rec.answers
    .filter((res) => new URL(res.url).pathname.startsWith(CHANGE))
    .map((res) => res.status);
}

// Send OTP of the current step, the code of the message of W to `to`, Verify.
async function sendAndVerify(
  page: Page,
  world: World,
  to: string,
  lang: Lang = 'en',
  code?: (real: string) => string,
): Promise<void> {
  const before = (await world.messages()).length;
  await button(page, text(lang, 'account.action.sendOtp')).click();
  await expect(otpBoxes(page)).toHaveCount(6);
  const real = await codeFor(world, to, before);
  await typeOtp(page, code === undefined ? real : code(real));
  await button(page, text(lang, 'account.action.verify')).click();
}

// The new value, Continue, step 1 and step 2: the page then shows the confirm step.
async function toConfirm(
  page: Page,
  world: World,
  input: { channel: 'sms' | 'email'; newValue: string; lang?: Lang },
): Promise<void> {
  const lang = input.lang ?? 'en';
  const sms = input.channel === 'sms';
  const current = sms ? `+91${A1.mobile}` : A1.email;
  const next = sms ? `+91${input.newValue}` : input.newValue;
  await newValueField(page).fill(input.newValue);
  await button(page, text(lang, 'account.action.continue')).click();
  await sendAndVerify(page, world, current, lang);
  const step2 = text(lang, sms ? 'account.contact.step2Mobile' : 'account.contact.step2Email');
  await expect(main(page).getByRole('heading', { name: step2 })).toBeVisible();
  await sendAndVerify(page, world, next, lang);
  await expect(
    main(page).getByRole('heading', { name: text(lang, 'account.contact.confirm.h2') }),
  ).toBeVisible();
}

test.describe('the change of the mobile number or the email ID', () => {
  test('TC-R1-44-65, TC-R1-120-06 a candidate changes the mobile number with 2 OTPs', async ({
    page,
    browser,
    world,
    accounts,
  }) => {
    const a1 = await world.seedAccount(A1);
    const rec = record(page.context());
    const sentBefore = (await world.messages()).length;
    rec.addSecret(A1.password);
    await world.logIn(page, A1);
    const t1 = await sessionValue(page);
    expect(t1).toBeDefined();
    const other = await browser.newContext({ baseURL: ORIGIN });
    const z = await other.newPage();
    await world.logIn(z, A1);

    await page.goto('/profile');
    const link = main(page).getByRole('link', { name: 'Change mobile number', exact: true });
    // R1-78 (TC-R1-44-65 in the PR body, "Changed existing tests"): the 2 change links are in the foot of the contact card; still no Edit link.
    await expect(page.locator('#contact').getByRole('link')).toHaveText([
      'Change mobile number',
      'Change email ID',
    ]);
    await expect(page.locator('#contact').getByRole('link', { name: /^Edit/ })).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(`${ORIGIN}/account/change-mobile`);
    await expect(main(page)).toContainText('+91 98765 00001');
    await expect(
      main(page).getByRole('heading', { name: 'Step 2 of 2: verify your new mobile number' }),
    ).toHaveCount(0);

    await newValueField(page).fill('9876500021');
    await button(page, 'Continue').click();
    await expect(
      main(page).getByRole('heading', { name: 'Step 1 of 2: verify your current mobile number' }),
    ).toBeVisible();
    await expect(
      main(page).getByRole('heading', { name: 'Step 2 of 2: verify your new mobile number' }),
    ).toHaveCount(0);
    await sendAndVerify(page, world, '+919876500001');
    await expect(
      main(page).getByRole('heading', { name: 'Step 2 of 2: verify your new mobile number' }),
    ).toBeVisible();
    await sendAndVerify(page, world, '+919876500021');
    await button(page, 'Change mobile number').click();
    await expect(main(page).getByRole('status').filter({ hasText: 'changed' })).toHaveText(
      'Your mobile number is changed.',
    );
    await expect(main(page)).toContainText('Current mobile number: +91 98765 00021');
    await expect(main(page)).not.toContainText('+91 98765 00001');

    const calls = apiCalls(rec);
    expect(calls.map((c) => c.path)).toEqual([OTP, VERIFY, OTP, VERIFY, CHANGE]);
    expect(calls[0]?.body).toEqual({ channel: 'sms', target: 'old', newValue: '9876500021' });
    expect(calls[1]?.body).toMatchObject({ channel: 'sms', target: 'old' });
    expect(calls[2]?.body).toMatchObject({
      channel: 'sms',
      target: 'new',
      newValue: '9876500021',
      oldToken: expect.any(String),
    });
    expect(calls[3]?.body).toMatchObject({ channel: 'sms', target: 'new' });
    expect(calls[4]?.body).toEqual({
      channel: 'sms',
      newValue: '9876500021',
      oldToken: expect.any(String) as unknown,
      newToken: expect.any(String) as unknown,
    });
    // The recorder keeps an answer after it read its headers: the last one can come later.
    await expect.poll(() => apiStatuses(rec)).toEqual([202, 200, 202, 200, 204]);
    const t2 = await sessionValue(page);
    expect(t2).toBeDefined();
    expect(t2).not.toBe(t1);

    await page.goto('/profile');
    await expect(page.locator('#contact')).toContainText('+91 98765 00021');
    await z.goto('/profile');
    await expect(z).toHaveURL(/\/log-in/);
    await other.close();

    const rows = await accounts.accountRows();
    expect(rows.map((row) => row.mobile)).toEqual(['9876500021']);
    const audit = await changeEvents(accounts, a1.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.old_value).toEqual({ mobile: '9876500001' });
    expect(audit[0]?.new_value).toEqual({ mobile: '9876500021' });
    await expect
      .poll(async () =>
        (await world.messages())
          .slice(sentBefore)
          .filter((m) => m.text.includes(m.channel === 'sms' ? SMS_NOTICE : NOTICE))
          .map((m) => m.to)
          .sort(),
      )
      .toEqual(['+919876500001', '+919876500021', 'ananya@example.test']);
    await rec.expectNoLeak(await accounts.logs());
  });

  test('TC-R1-44-66 a candidate changes the email ID with 2 OTPs', async ({
    page,
    world,
    accounts,
  }) => {
    const a1 = await world.seedAccount(A1);
    const rec = record(page.context());
    const sentBefore = (await world.messages()).length;
    await world.logIn(page, A1);
    const t1 = await sessionValue(page);
    await page.goto('/account/change-email');
    await expect(main(page)).toContainText('ananya@example.test');
    await toConfirm(page, world, { channel: 'email', newValue: 'ananya.new@example.test' });
    await button(page, 'Change email ID').click();
    await expect(main(page).getByRole('status').filter({ hasText: 'changed' })).toHaveText(
      'Your email ID is changed.',
    );
    expect(apiCalls(rec).every((c) => (c.body as { channel: string }).channel === 'email')).toBe(
      true,
    );
    // The recorder keeps an answer after it read its headers: the last one can come later.
    await expect.poll(() => apiStatuses(rec)).toEqual([202, 200, 202, 200, 204]);
    expect(await sessionValue(page)).toBe(t1);
    const rows = await accounts.accountRows();
    expect(rows.map((row) => row.email)).toEqual(['ananya.new@example.test']);
    const audit = await changeEvents(accounts, a1.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.old_value).toEqual({ email: 'ananya@example.test' });
    expect(audit[0]?.new_value).toEqual({ email: 'ananya.new@example.test' });
    await expect
      .poll(async () =>
        (await world.messages())
          .slice(sentBefore)
          .filter((m) => m.text.includes(m.channel === 'sms' ? SMS_NOTICE : NOTICE))
          .map((m) => `${m.channel} ${m.to}`)
          .sort(),
      )
      .toEqual(['email ananya@example.test', 'sms +919876500001']);
  });

  test('TC-R1-44-67 the same value and a bad value send no request', async ({ page, world }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const rec = record(page.context());
    await page.goto('/account/change-mobile');
    const cases: [string, string][] = [
      [
        '98765 00001',
        'The new mobile number is the same as your current number. Enter a different number.',
      ],
      ['1234', 'Enter your mobile number as 10 digits, like 9876543210'],
      ['', 'Enter your mobile number as 10 digits, like 9876543210'],
    ];
    for (const [value, message] of cases) {
      await newValueField(page).fill(value);
      await button(page, 'Continue').click();
      await expect(main(page).locator('#new-value-error')).toContainText(message);
    }
    await page.goto('/account/change-email');
    await newValueField(page).fill('ANANYA@example.test');
    await button(page, 'Continue').click();
    await expect(main(page).locator('#new-value-error')).toContainText(
      'The new email ID is the same as your current email ID. Enter a different email ID.',
    );
    // The session warning reads the times of the session (GET); no other request goes to C.
    const sent = rec.requests.filter((req) => new URL(req.url).pathname.startsWith('/candidate/'));
    expect(sent.filter((req) => !(req.method === 'GET' && req.url.endsWith(SESSION)))).toEqual([]);
  });

  test('TC-R1-44-68 each of the 2 codes has its own tries', async ({ page, world }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await page.goto('/account/change-mobile');
    await newValueField(page).fill('9876500021');
    await button(page, 'Continue').click();
    const before = (await world.messages()).length;
    await button(page, 'Send OTP').click();
    await expect(otpBoxes(page)).toHaveCount(6);
    const c = await codeFor(world, '+919876500001', before);

    // (a)
    const wrong = page.waitForResponse((res) => res.url().endsWith(VERIFY));
    await typeOtp(page, wrongCode(c));
    await button(page, 'Verify').click();
    expect((await wrong).status()).toBe(422);
    await expect(main(page)).toContainText(
      'The code is wrong or expired. Check the SMS and try again. Tries left: 4.',
    );
    const step2 = main(page).getByRole('heading', {
      name: 'Step 2 of 2: verify your new mobile number',
    });
    await expect(step2).toHaveCount(0);

    // (b)
    const right = page.waitForResponse((res) => res.url().endsWith(VERIFY));
    await typeOtp(page, c);
    await button(page, 'Verify').click();
    expect((await right).status()).toBe(200);
    await expect(step2).toBeVisible();

    // (c)
    await sendAndVerify(page, world, '+919876500021', 'en', wrongCode);
    await expect(main(page)).toContainText('Sent to +91 98XXXXX021');
    await expect(main(page)).toContainText(
      'The code is wrong or expired. Check the SMS and try again. Tries left: 4.',
    );
  });

  test('TC-R1-44-69 a taken number shows only after the 2 codes', async ({
    page,
    world,
    accounts,
  }) => {
    const a1 = await world.seedAccount(A1);
    await world.seedAccount(A2);
    await world.logIn(page, A1);
    const rec = record(page.context());
    await page.goto('/account/change-mobile');
    await toConfirm(page, world, { channel: 'sms', newValue: '9876500002' });
    await button(page, 'Change mobile number').click();
    await expect(main(page)).toContainText(
      'Another account uses this mobile number. Enter a different number.',
    );
    await expect(newValueField(page)).toHaveValue('');
    // The recorder keeps an answer after it read its headers: the last one can come later.
    await expect.poll(() => apiStatuses(rec)).toEqual([202, 200, 202, 200, 409]);
    const html = await page.content();
    expect(html).not.toContain('SK. RAHAMAN');
    expect(html).not.toContain('WBPRB26R0000002');
    const rows = await accounts.accountRows();
    expect(rows.map((row) => row.mobile)).toEqual(['9876500001', '9876500002']);
    expect(await changeEvents(accounts, a1.id)).toHaveLength(0);
  });

  test('TC-R1-44-70 the limit of 3 new values in 1 day shows with the wait', async ({
    page,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const headers = { origin: ORIGIN };
    for (const newValue of ['9876500021', '9876500022', '9876500023']) {
      const before = (await world.messages()).length;
      const old = await page.request.post(OTP, {
        headers,
        data: { channel: 'sms', target: 'old', newValue },
      });
      expect(old.status()).toBe(202);
      const code = await codeFor(world, '+919876500001', before);
      const verified = await page.request.post(VERIFY, {
        headers,
        data: { channel: 'sms', target: 'old', newValue, code },
      });
      expect(verified.status()).toBe(200);
      const { verificationToken } = (await verified.json()) as { verificationToken: string };
      const next = await page.request.post(OTP, {
        headers,
        data: { channel: 'sms', target: 'new', newValue, oldToken: verificationToken },
      });
      expect(next.status()).toBe(202);
      await accounts.clearOtpCooldowns();
    }

    await page.goto('/account/change-mobile');
    await newValueField(page).fill('9876500024');
    await button(page, 'Continue').click();
    await sendAndVerify(page, world, '+919876500001');
    await expect(
      main(page).getByRole('heading', { name: 'Step 2 of 2: verify your new mobile number' }),
    ).toBeVisible();
    const limited = page.waitForResponse((res) => res.url().endsWith(OTP));
    await button(page, 'Send OTP').click();
    const answer = await limited;
    expect(answer.status()).toBe(429);
    const seconds = answer.headers()['retry-after'] ?? '';
    const time = formatWait('en', seconds);
    expect(time).not.toBeNull();
    await expect(main(page)).toContainText(
      `You asked for too many codes. Try again in ${time ?? ''}.`,
    );
    expect((await world.messages()).filter((m) => m.to === '+919876500024')).toEqual([]);
  });

  test('TC-R1-44-71 2 changes at the same time change the number 1 time', async ({
    page,
    world,
    accounts,
  }) => {
    const a1 = await world.seedAccount(A1);
    await world.logIn(page, A1);
    const page2 = await page.context().newPage();
    await page.goto('/account/change-mobile');
    await toConfirm(page, world, { channel: 'sms', newValue: '9876500021' });
    await accounts.clearOtpCooldowns();
    await page2.goto('/account/change-mobile');
    await toConfirm(page2, world, { channel: 'sms', newValue: '9876500022' });

    await Promise.all([
      button(page, 'Change mobile number').click(),
      button(page2, 'Change mobile number').click(),
    ]);
    const done = 'Your mobile number is changed.';
    const invalid = 'Your code check is no longer valid. Get a new code and try again.';
    await expect
      .poll(async () =>
        [await main(page).textContent(), await main(page2).textContent()].filter((t) =>
          (t ?? '').includes(done),
        ),
      )
      .toHaveLength(1);
    const rows = await accounts.accountRows();
    expect(rows).toHaveLength(1);
    const stored = String(rows[0]?.mobile);
    expect(['9876500021', '9876500022']).toContain(stored);
    const shown = `+91 ${stored.slice(0, 5)} ${stored.slice(5)}`;
    const loser = (await main(page).textContent())?.includes(done) === true ? page2 : page;
    await expect(loser).toHaveURL(`${ORIGIN}/account/change-mobile`);
    await expect(main(loser)).toContainText(shown);
    const loserText = (await main(loser).textContent()) ?? '';
    if (loserText.includes(invalid)) await expect(main(loser)).toContainText(invalid);
    expect(await changeEvents(accounts, a1.id)).toHaveLength(1);
  });

  test('TC-R1-44-71 an expired token of step 1 at the step 2 send goes back to the first step', async ({
    page,
    world,
    accounts,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await page.goto('/account/change-mobile');
    await newValueField(page).fill('9876500021');
    await button(page, 'Continue').click();
    await sendAndVerify(page, world, `+91${A1.mobile}`);
    const step2 = main(page).getByRole('heading', {
      name: 'Step 2 of 2: verify your new mobile number',
    });
    await expect(step2).toBeVisible();
    // The token of step 1 lives 600 s: here it is gone before the send of step 2.
    await accounts.expireVerificationTokens();
    await button(page, 'Send OTP').click();
    await expect(main(page).getByRole('alert')).toContainText(
      'Your code check is no longer valid. Get a new code and try again.',
    );
    await expect(newValueField(page)).toHaveValue('');
    await expect(step2).toHaveCount(0);

    // A new start of the 2 steps changes the number.
    await accounts.clearOtpCooldowns();
    await toConfirm(page, world, { channel: 'sms', newValue: '9876500021' });
    await button(page, 'Change mobile number').click();
    await expect(main(page)).toContainText('Your mobile number is changed.');
  });

  test('TC-R1-44-72 a double click changes 1 time', async ({ page, world, accounts }) => {
    const a1 = await world.seedAccount(A1);
    await world.logIn(page, A1);
    const rec = record(page.context());
    await page.goto('/account/change-email');
    await toConfirm(page, world, { channel: 'email', newValue: 'ananya.new@example.test' });
    await page.route(`**${CHANGE}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.continue();
    });
    await button(page, 'Change email ID').dblclick();
    await expect(main(page).getByRole('status').filter({ hasText: 'changed' })).toHaveText(
      'Your email ID is changed.',
    );
    expect(
      rec.requests.filter((r) => r.method === 'POST' && new URL(r.url).pathname === CHANGE),
    ).toHaveLength(1);
    await expect(main(page).getByRole('alert')).toHaveCount(0);
    expect(await changeEvents(accounts, a1.id)).toHaveLength(1);
  });

  test('TC-R1-44-73 the change of the mobile number in Bengali', async ({ page, world }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await page.goto('/bn/profile');
    await main(page)
      .getByRole('link', { name: text('bn', 'account.contact.changeMobile'), exact: true })
      .click();
    await expect(page).toHaveURL(`${ORIGIN}/bn/account/change-mobile`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(
      text('bn', 'account.contact.changeMobile'),
    );
    await newValueField(page).fill('9876500021');
    await button(page, text('bn', 'account.action.continue')).click();
    await expect(
      main(page).getByRole('heading', { name: text('bn', 'account.contact.step1Mobile') }),
    ).toBeVisible();
    await sendAndVerify(page, world, '+919876500001', 'bn');
    await expect(
      main(page).getByRole('heading', { name: text('bn', 'account.contact.step2Mobile') }),
    ).toBeVisible();
    await sendAndVerify(page, world, '+919876500021', 'bn', wrongCode);
    await expect(main(page)).toContainText('+91 98XXXXX021');
    await expect(main(page)).toContainText(
      text('bn', 'account.error.otpWrongSms').replace('{n}', '৪'),
    );
    await expect(main(page).getByRole('button', { name: /পরে আবার ওটিপি পাঠান/ })).toContainText(
      /[০-৯]:[০-৯]{2}/,
    );
  });

  test('TC-R1-44-81 (contact) the pages have the language, 1 h1 and the title', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const pages: [string, Lang, string][] = [
      ['/account/change-mobile', 'en', 'Change mobile number – WBPRB'],
      ['/account/change-email', 'en', 'Change email ID – WBPRB'],
      ['/bn/account/change-mobile', 'bn', `${text('bn', 'account.contact.changeMobile')} – WBPRB`],
      ['/bn/account/change-email', 'bn', `${text('bn', 'account.contact.changeEmail')} – WBPRB`],
    ];
    for (const [path, lang, title] of pages) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page).toHaveTitle(title);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      for (const role of ['banner', 'navigation', 'main', 'contentinfo'] as const) {
        expect(await page.getByRole(role).count(), `${path} ${role}`).toBeGreaterThan(0);
      }
    }
    await page.goto('/account/change-mobile');
    await button(page, 'Continue').click();
    await expect(page).toHaveTitle('Error: Change mobile number – WBPRB');
  });
});
