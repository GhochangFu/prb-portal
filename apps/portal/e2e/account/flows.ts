// The steps of the account screens that many tests do: the OTP boxes, the registration up to step 2
// or step 3, and the log-in. The labels and the button names are the texts of
// i18n/account.<lang>.json (Appendix A of the plan); the language is the language of the page URL
// (/bn/... is Bengali). Tasks 7 to 10 make the pages that these helpers drive.
import { readFileSync } from 'node:fs';
import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test';
import { ORIGIN, type AccountInput, type World } from '../profile/world';
import { codeFor } from './support';

type Lang = 'en' | 'bn';
type TextKey =
  | 'account.field.name'
  | 'account.field.dateOfBirth'
  | 'account.field.mobile'
  | 'account.field.email'
  | 'account.field.password'
  | 'account.field.confirm'
  | 'account.field.login'
  | 'account.action.sendOtp'
  | 'account.action.verify'
  | 'account.signUp.email.h2'
  | 'account.signUp.password.h2'
  | 'account.logIn.submit';

const texts = new Map<Lang, Record<string, string>>();

function langOf(page: Page): Lang {
  return new URL(page.url()).pathname.startsWith('/bn/') ? 'bn' : 'en';
}

// The text of the key in the language of the page.
function text(page: Page, key: TextKey): string {
  const lang = langOf(page);
  let messages = texts.get(lang);
  if (messages === undefined) {
    const file = new URL(`../../i18n/account.${lang}.json`, import.meta.url);
    messages = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    texts.set(lang, messages);
  }
  const value = messages[key];
  if (value === undefined) throw new Error(`no text ${key} in account.${lang}.json`);
  return value;
}

// The input of the label. The required mark `*` is in the text of the label (aria-hidden), so
// getByLabel with exact does not find it: the accessible name has no mark.
function field(page: Page, key: TextKey): Locator {
  return page.getByRole('textbox', { name: text(page, key), exact: true });
}

function button(page: Page, key: TextKey): Locator {
  return page.getByRole('main').getByRole('button', { name: text(page, key), exact: true });
}

/** The 6 inputs of the OTP. */
export function otpBoxes(page: Page): Locator {
  return page.locator('.rb-otp input');
}

/** The 3 parts of the date of birth (YYYY-MM-DD) of the sign-up and of the reset. */
export async function fillBirthDate(page: Page, dateOfBirth: string): Promise<void> {
  const [year = '', month = '', day = ''] = dateOfBirth.split('-');
  await page.locator('#dob-day').fill(day);
  await page.locator('#dob-month').fill(month);
  await page.locator('#dob-year').fill(year);
}

/** Types the 6 digits in box 1: each digit moves the focus to the next box. */
export async function typeOtp(page: Page, code: string): Promise<void> {
  await otpBoxes(page).first().click();
  await page.keyboard.type(code);
}

// Opens the page when the browser is not on it (also not on its Bengali form).
async function openUnlessOn(page: Page, path: string): Promise<void> {
  const current = page.url().startsWith('http') ? new URL(page.url()).pathname : '';
  if (current !== path && current !== `/bn${path}`) await page.goto(path);
}

/** Send OTP, the code of the message of W to `to`, Verify. */
export async function sendAndVerify(page: Page, world: World, to: string): Promise<void> {
  const before = (await world.messages()).length;
  await button(page, 'account.action.sendOtp').click();
  await expect(otpBoxes(page)).toHaveCount(6);
  await typeOtp(page, await codeFor(world, to, before));
  await button(page, 'account.action.verify').click();
}

/** Types the details of step 1 (on /sign-up, or /bn/sign-up when the page is on it). */
export async function fillSignUpDetails(page: Page, person: AccountInput): Promise<void> {
  await openUnlessOn(page, '/sign-up');
  await field(page, 'account.field.name').fill(person.name);
  const [year = '', month = '', day = ''] = person.dateOfBirth.split('-');
  const date = page.getByRole('group', { name: text(page, 'account.field.dateOfBirth') });
  const parts = date.getByRole('textbox');
  await parts.nth(0).fill(day);
  await parts.nth(1).fill(month);
  await parts.nth(2).fill(year);
  await field(page, 'account.field.mobile').fill(person.mobile);
}

/** Step 1 of the registration. The page then shows step 2 (the e-mail). */
export async function signUpToStep2(page: Page, world: World, person: AccountInput): Promise<void> {
  await fillSignUpDetails(page, person);
  await sendAndVerify(page, world, `+91${person.mobile}`);
  await expect(
    page.getByRole('heading', { name: text(page, 'account.signUp.email.h2') }),
  ).toBeVisible();
}

/** Steps 1 and 2 of the registration. The page then shows step 3 (the password). */
export async function signUpToStep3(page: Page, world: World, person: AccountInput): Promise<void> {
  await signUpToStep2(page, world, person);
  await field(page, 'account.field.email').fill(person.email);
  await sendAndVerify(page, world, person.email);
  await expect(
    page.getByRole('heading', { name: text(page, 'account.signUp.password.h2') }),
  ).toBeVisible();
}

/** Types the log-in text and the password on /log-in (opens it when needed), then Log in. */
export async function logInOnPage(page: Page, login: string, password: string): Promise<void> {
  await openUnlessOn(page, '/log-in');
  await field(page, 'account.field.login').fill(login);
  await field(page, 'account.field.password').fill(password);
  await button(page, 'account.logIn.submit').click();
}

const SESSION = '/candidate/v1/session';

/** True for a POST /candidate/v1/session. */
export function isSessionPost(method: string, url: string): boolean {
  return method === 'POST' && new URL(url).pathname === SESSION;
}

/** The answer of the next POST /candidate/v1/session of the page. */
export function nextLogIn(page: Page): Promise<Response> {
  return page.waitForResponse((res) => isSessionPost(res.request().method(), res.url()));
}

/**
 * Types the values, selects Log in and gives the status of the last answer of the log-in (after
 * a bot check: the answer of the solved request).
 */
export async function logInStatus(page: Page, login: string, password: string): Promise<number> {
  const statuses: number[] = [];
  const listener = (res: Response): void => {
    if (isSessionPost(res.request().method(), res.url())) statuses.push(res.status());
  };
  page.on('response', listener);
  try {
    const first = nextLogIn(page);
    await logInOnPage(page, login, password);
    if ((await first).status() === 428) {
      await expect.poll(() => statuses.length, { timeout: 30_000 }).toBe(2);
    }
    return statuses.at(-1) ?? 0;
  } finally {
    page.off('response', listener);
  }
}

/** The error summary of the page. */
export function summary(page: Page): Locator {
  return page.getByRole('main').getByRole('alert');
}

/**
 * A browser context with its own client IP address: the e2e stack has 2 trusted hops
 * (TRUST_PROXY_HOPS=2, services.ts), so the X-Forwarded-For header of the context is the entry of
 * the first trusted proxy.
 */
export function contextWithIp(browser: Browser, ip: string): Promise<BrowserContext> {
  return browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-forwarded-for': ip } });
}

/** The Retry-After values of the 429 answers of POST /candidate/v1/session of the page. */
export function retryAfterOf(page: Page): string[] {
  const values: string[] = [];
  page.on('response', (res) => {
    if (isSessionPost(res.request().method(), res.url()) && res.status() === 429) {
      values.push(res.headers()['retry-after'] ?? '');
    }
  });
  return values;
}
