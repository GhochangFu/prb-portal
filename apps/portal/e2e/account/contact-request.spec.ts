// The page /contact-request and the banner "This was not me" (R1-105 Task 16): TC-R1-105-82, -83,
// -85, -86, -88 and the portal part of -63, with the real services.
import type { Page } from '@playwright/test';
import { A1, ORIGIN } from '../profile/world';
import {
  A1_NUMBER,
  answerOf,
  codeBoxes,
  codesOf,
  COMPLETE,
  confirm,
  E1,
  expectNoSecrets,
  mainButton,
  N1,
  pagePath,
  PROOF,
  REASON,
  REFUSE,
  sendCodes,
  T0,
  test,
  textOf,
  typeCodes,
  UNKNOWN_NUMBER,
  type Lang,
} from './contact-request-world';
import { fillBirthDate, logInOnPage, otpBoxes, summary, typeOtp } from './flows';
import { record } from './recorder';
import { codeFor, expect, NEWPW, wrongCode } from './support';

const LINK = 'I have a contact change request';
const LINK_BN = 'আমার যোগাযোগ পরিবর্তনের অনুরোধ আছে (I have a contact change request)';
const NOT_ME_BN = 'এটি আমি করিনি (This was not me)';
const BRAND = 'West Bengal Police Recruitment Board';
const WAIT_END = '29 December 2026, 12:00 pm';
const WAIT_END_BN = '২৯ ডিসেম্বর ২০২৬, দুপুর ১২:০০';
const DAY_MS = 86_400_000;
const PAGES: ReadonlySet<string> = new Set(['/log-in', '/contact-request', '/reset-password']);

/** The HTML of main with the countdown as m:ss and without the typed parts of the date. */
async function mainHtml(page: Page): Promise<string> {
  const html = await page.getByRole('main').innerHTML();
  return html.replace(/[0-9]:[0-9]{2}/g, 'm:ss');
}

test('TC-R1-105-83 a candidate confirms the new mobile number, then sets a new password', async ({
  page,
  world,
  accounts,
  requests,
}) => {
  test.setTimeout(90_000);
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'mobile');
  const rec = record(page.context());
  for (const secret of [N1, E1, PROOF, REASON]) rec.addSecret(secret);

  await page.goto('/log-in');
  await page.getByRole('link', { name: LINK, exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/contact-request`);
  await expect(page).toHaveTitle('Confirm a contact change – WBPRB');
  await expect(page.locator('h1')).toHaveCount(1);
  const before = (await world.messages()).length;
  await sendCodes(page);
  const main = page.getByRole('main');
  await expect(main).toContainText('If a request is open, we sent 2 codes');
  await expect(main).not.toContainText(A1_NUMBER);
  const codes = await codesOf(world, N1, A1.email, before);
  for (const code of codes) rec.addSecret(code);

  // 1 wrong code of the pair: 1 message for the 2 fields.
  await typeCodes(page, codes[0], wrongCode(codes[1]));
  expect(await confirm(page)).toBe(422);
  await expect(summary(page)).toHaveCount(1);
  await expect(summary(page).getByRole('link')).toHaveText([
    textOf('en', 'contactRequest.error.codes', { n: '4' }),
  ]);
  await expect(codeBoxes(page, 'mobileCode').first()).toHaveAttribute('aria-invalid', 'true');
  await expect(codeBoxes(page, 'emailCode').first()).toHaveAttribute('aria-invalid', 'true');

  await typeCodes(page, codes[0], codes[1]);
  expect(await confirm(page)).toBe(204);
  await expect(
    page.getByRole('heading', { name: 'Your contact details are changed' }),
  ).toBeFocused();
  expect((await requests.rows()).map((row) => row.state)).toEqual(['completed']);

  // TC-R1-105-88: "Back" to the page of the codes, then to the log-in page, shows no code, no contact
  // value and no proof reference. The page after the end page makes "Back" go to the flow.
  await page.goto('/reset-password');
  for (const path of ['/contact-request', '/log-in']) {
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const typed = await page
      .locator('input')
      .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
    const html = `${await page.content()} ${typed.join('')} ${typed.join(' ')}`;
    for (const secret of [...codes, N1, E1, A1.mobile, A1.email, PROOF]) {
      expect(html, 'after Back').not.toContain(secret);
    }
  }
  await page.goto('/contact-request');
  await expect(codeBoxes(page, 'mobileCode')).toHaveCount(0);
  await expect(page.locator('#registrationNo')).toHaveValue('');

  // The same steps end on the link of the end page: the password reset with the new number.
  await page.goto('/reset-password');
  await page.locator('#login').fill(N1);
  await fillBirthDate(page, A1.dateOfBirth);
  const sent = (await world.messages()).length;
  await mainButton(page, textOf('en', 'account.action.sendOtp')).click();
  await expect(otpBoxes(page)).toHaveCount(6);
  const code = await codeFor(world, `+91${N1}`, sent);
  rec.addSecret(code);
  await typeOtp(page, code);
  await mainButton(page, textOf('en', 'account.action.verify')).click();
  await page.locator('#password').fill(NEWPW);
  await page.locator('#confirm').fill(NEWPW);
  await mainButton(page, textOf('en', 'account.reset.submit')).click();
  await expect(main).toContainText(textOf('en', 'account.reset.done'));

  // TC-R1-105-88: no answer of the flow is kept. TC-R1-105-63: no secret in a URL or a log.
  const flow = rec.answers.filter((res) => {
    const { origin, pathname } = new URL(res.url);
    return origin === ORIGIN && (PAGES.has(pathname) || pathname.startsWith('/candidate/v1/'));
  });
  expect(flow.some((res) => new URL(res.url).pathname === COMPLETE)).toBe(true);
  for (const res of flow) expect(res.headers['cache-control'], res.url).toBe('no-store');
  await rec.expectNoLeak(await accounts.logs());
  await expectNoSecrets(
    accounts,
    rec.requests.map((req) => req.url),
    [...codes, code],
  );

  await logInOnPage(page, N1, NEWPW);
  await expect(page).toHaveURL(`${ORIGIN}/profile`);
  await expect(main).toContainText('98765 11111');
});

test('TC-R1-105-83 the page is the same for a wrong date of birth and an unknown number', async ({
  page,
  browser,
  world,
  requests,
}) => {
  test.setTimeout(90_000);
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'mobile');
  const start = (await world.messages()).length;
  const htmls: string[] = [];
  const refusals: string[] = [];
  for (const [number, dateOfBirth] of [
    [A1_NUMBER, A1.dateOfBirth],
    [A1_NUMBER, '2002-08-14'],
    [UNKNOWN_NUMBER, A1.dateOfBirth],
  ] as const) {
    const context = await browser.newContext({ baseURL: ORIGIN });
    const p = await context.newPage();
    // The countdown stays at 1:00 while the test reads the page.
    await p.clock.install();
    await p.goto('/contact-request');
    await p.clock.pauseAt(Date.now() + 1_000);
    await sendCodes(p, 'en', dateOfBirth, number);
    htmls.push(await mainHtml(p));
    await typeCodes(p, '000000', '000000');
    expect(await confirm(p)).toBe(422);
    await expect(summary(p)).toHaveCount(1);
    refusals.push(await mainHtml(p));
    await context.close();
  }
  expect(htmls).toHaveLength(3);
  expect(new Set(htmls).size).toBe(1);
  expect(new Set(refusals).size).toBe(1);

  // Only the right pair of values sends messages.
  await expect.poll(async () => (await world.messages()).slice(start).length).toBe(2);
  const to = (await world.messages()).slice(start).map((message) => message.to);
  expect(to.sort()).toEqual([`+91${N1}`, A1.email].sort());
  expect((await requests.rows()).map((row) => row.state)).toEqual(['waiting']);
  await page.close();
});

test('TC-R1-105-83 the Bengali page has no English text', async ({ page, world, requests }) => {
  test.setTimeout(90_000);
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'mobile');
  const noEnglish = async (state: string): Promise<void> => {
    const text = await page.locator('body').innerText();
    // The brand, the language link of the header, the example number and the 2 labels that the
    // English messages name.
    const rest = [LINK_BN, BRAND, 'WBPRB26R0412887', 'WBPRB', 'English'].reduce(
      (value, allowed) => value.replaceAll(allowed, ''),
      text,
    );
    expect(rest.match(/[A-Za-z]{2,}/g) ?? [], state).toEqual([]);
  };
  await page.goto('/bn/log-in');
  await page.getByRole('link', { name: LINK_BN, exact: true }).click();
  await expect(page).toHaveURL(`${ORIGIN}/bn/contact-request`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await noEnglish('the first step');
  await mainButton(page, textOf('bn', 'contactRequest.send')).click();
  await expect(summary(page).getByRole('link')).toHaveCount(2);
  await noEnglish('the first step with errors');
  const before = (await world.messages()).length;
  await sendCodes(page, 'bn');
  await noEnglish('the code step');
  const codes = await codesOf(world, N1, A1.email, before);
  await typeCodes(page, wrongCode(codes[0]), codes[1]);
  expect(await confirm(page, 'bn')).toBe(422);
  await expect(summary(page)).toContainText(textOf('bn', 'contactRequest.error.codes', { n: '৪' }));
  await noEnglish('the code step with an error');
  await typeCodes(page, codes[0], codes[1]);
  expect(await confirm(page, 'bn')).toBe(204);
  await expect(
    page.getByRole('heading', { name: textOf('bn', 'contactRequest.done.h2') }),
  ).toBeFocused();
  await noEnglish('the end');
  await expect(page.locator('main a[href="/bn/reset-password"]')).toBeVisible();
});

test('TC-R1-105-82 both values lost: no code before 24 hours, then the change completes', async ({
  page,
  world,
  accounts,
  requests,
}) => {
  test.setTimeout(90_000);
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'both');
  await requests.clock(T0 + DAY_MS - 1_000);
  const before = (await world.messages()).length;
  await page.goto('/contact-request');
  await expect(page.getByRole('main')).toContainText(textOf('en', 'contactRequest.person.wait'));
  await sendCodes(page);
  // The page says the same as with a request that is ready. No message goes out.
  await expect(page.getByRole('main')).toContainText('If a request is open, we sent 2 codes');
  await page.waitForTimeout(2_000);
  expect((await world.messages()).length).toBe(before);

  await requests.clock(T0 + DAY_MS);
  await page.goto('/contact-request');
  await sendCodes(page);
  const codes = await codesOf(world, N1, E1, before);
  await typeCodes(page, codes[0], codes[1]);
  expect(await confirm(page)).toBe(204);
  await expect(
    page.getByRole('heading', { name: 'Your contact details are changed' }),
  ).toBeVisible();
  expect((await accounts.accountRows()).map((row) => [row.mobile, row.email])).toEqual([[N1, E1]]);
});

for (const lang of ['en', 'bn'] as const satisfies readonly Lang[]) {
  test(`TC-R1-105-85 "This was not me" ends the request from the banner (${lang})`, async ({
    page,
    world,
    requests,
  }) => {
    test.setTimeout(90_000);
    const account = await world.seedAccount(A1);
    await requests.open(account.id, 'both');
    await page.goto(pagePath(lang, '/log-in'));
    await logInOnPage(page, A1_NUMBER, A1.password);
    await expect(page).toHaveURL(`${ORIGIN}${pagePath(lang, '/profile')}`);
    const banner = page.getByRole('region', {
      name: textOf(lang, 'contactRequest.banner.title'),
      exact: true,
    });
    for (const path of ['/profile', '/dashboard']) {
      await page.goto(pagePath(lang, path));
      await expect(banner).toContainText(textOf(lang, 'contactRequest.banner.both'));
      await expect(banner).toContainText(lang === 'bn' ? WAIT_END_BN : WAIT_END);
      const html = await page.content();
      for (const value of [N1, E1, PROOF, REASON]) expect(html).not.toContain(value);
    }

    const notMe = lang === 'bn' ? NOT_ME_BN : 'This was not me';
    await mainButton(page, notMe).click();
    await expect(
      page.getByRole('heading', { name: textOf(lang, 'contactRequest.confirm.title') }),
    ).toBeFocused();
    expect((await requests.rows()).map((row) => row.state)).toEqual(['waiting']);
    const answer = answerOf(page, REFUSE);
    await mainButton(page, textOf(lang, 'contactRequest.confirm.yes')).dblclick();
    const refused = await answer;
    expect(refused.status()).toBe(204);
    expect(refused.headers()['cache-control']).toBe('no-store');
    await expect(
      page.getByRole('heading', { name: textOf(lang, 'contactRequest.ended.title') }),
    ).toBeFocused();
    const main = page.getByRole('main');
    await expect(main).toContainText(textOf(lang, 'contactRequest.ended.help'));
    await expect(main.locator(`a[href="${pagePath(lang, '/help')}"]`)).toBeVisible();
    expect((await requests.rows()).map((row) => row.state)).toEqual(['refused']);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(banner).toHaveCount(0);
    await expect(mainButton(page, notMe)).toHaveCount(0);
  });
}

test('TC-R1-105-86 2 activations of the confirm button end on the end page', async ({
  page,
  world,
  requests,
}) => {
  const account = await world.seedAccount(A1);
  await requests.open(account.id, 'mobile');
  await page.goto('/contact-request');
  const before = (await world.messages()).length;
  await sendCodes(page);
  const codes = await codesOf(world, N1, A1.email, before);
  let completes = 0;
  // The request waits 1 s before it goes to C: the page waits for its answer for that time.
  await page.route(`**${COMPLETE}`, async (route) => {
    completes += 1;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await typeCodes(page, codes[0], codes[1]);
  await mainButton(page, textOf('en', 'contactRequest.codes.submit')).dblclick();
  await expect(
    page.getByRole('heading', { name: 'Your contact details are changed' }),
  ).toBeFocused();
  await expect(summary(page)).toHaveCount(0);
  expect(completes).toBe(1);
  expect((await requests.rows()).map((row) => row.state)).toEqual(['completed']);
});
