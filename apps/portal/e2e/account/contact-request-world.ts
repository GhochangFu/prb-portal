// The world of the contact change request tests of the portal (R1-105 Task 16): the values of
// "Shared data" of the test-case file, the test clock at T0, an open request of an account, and the
// steps of the page /contact-request. Test support (no test). The services have no admin group: a
// request is 1 row, written as the superuser with no trigger (a test seed). reset() of the profile
// world removes it. The state after that is the one that the admin group makes: waiting, warned.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page, Response } from '@playwright/test';
import pg from 'pg';
import { writeClockFile } from '../profile/clock-file';
import { readState } from '../profile/state';
import { A1, type Row, type World } from '../profile/world';
import { codeFor, expect, test as base, type AccountWorld } from './support';

export const T0 = Date.parse('2026-12-28T06:30:00.000Z');
export const A1_NUMBER = 'WBPRB26R0000001';
/** A right form with no account. */
export const UNKNOWN_NUMBER = 'WBPRB26R0999999';
export const N1 = '9876511111';
export const E1 = 'new.a1@example.test';
export const PROOF = 'WB-REF-77812';
export const REASON = 'Phone lost, ticket 4411';
export const CODES = '/candidate/v1/contact-request/codes';
export const COMPLETE = '/candidate/v1/contact-request/complete';
export const REFUSE = '/candidate/v1/account/contact-request/refuse';
const DAY_MS = 86_400_000;

export type Lang = 'en' | 'bn';
export type Lost = 'mobile' | 'email' | 'both';

/** The texts that no URL and no log line of the flow may have (TC-R1-105-63). */
export const SECRETS: readonly string[] = [
  A1.name,
  A1.dateOfBirth,
  A1.mobile,
  A1.email,
  A1_NUMBER,
  N1,
  E1,
  PROOF,
  REASON,
];

export interface ContactRequests {
  /** Sets the clock of the candidate group. */
  clock(ms: number): Promise<void>;
  /** An open request of the account, made and warned at T0. */
  open(accountId: string, lost: Lost): Promise<void>;
  rows(): Promise<Row[]>;
}

const messages = new Map<Lang, Record<string, string>>();

/** The text of a key of packages/ui/i18n or of apps/portal/i18n/account. */
export function textOf(lang: Lang, key: string, params: Record<string, string> = {}): string {
  let texts = messages.get(lang);
  if (texts === undefined) {
    const read = (path: string): Record<string, string> =>
      JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, string>;
    texts = {
      ...read(`../../../../packages/ui/i18n/${lang}.json`),
      ...read(`../../i18n/account.${lang}.json`),
    };
    messages.set(lang, texts);
  }
  const text = texts[key];
  if (text === undefined) throw new Error(`no text ${key} (${lang})`);
  return text.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

async function asAdmin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: readState()?.env.PRB_E2E_ADMIN_URL });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function clockFile(): string {
  const dir = readState()?.dir;
  if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
  return join(dir, 'clock');
}

/** The fixtures of support.ts and `requests`. The clock is T0; after the test it is the real time. */
export const test = base.extend<{ requests: ContactRequests }>({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the reset of the world runs first
  requests: async ({ world: _world }, use) => {
    const clock = (ms: number): Promise<void> =>
      writeClockFile(clockFile(), new Date(ms).toISOString());
    await clock(T0);
    try {
      await use({
        clock,
        open: (accountId, lost) =>
          asAdmin(async (c) => {
            await c.query('set session_replication_role = replica');
            const time = (ms: number): string => new Date(ms).toISOString();
            await c.query(
              "insert into public.contact_request (id, account_id, lost, old_mobile, old_email, new_mobile, new_email, proof_kind, proof_reference, reason, state, requested_by, requested_at, warned_at, completable_from, expires_at) values ($1, $2, $3, $4, $5, $6, $7, 'madhyamik_admit', $8, $9, 'waiting', $10, $11, $11, $12, $13)",
              [
                randomUUID(),
                accountId,
                lost,
                A1.mobile,
                A1.email,
                lost === 'email' ? null : N1,
                lost === 'mobile' ? null : E1,
                PROOF,
                REASON,
                randomUUID(),
                time(T0),
                time(lost === 'both' ? T0 + DAY_MS : T0),
                time(T0 + 3 * DAY_MS),
              ],
            );
          }),
        rows: () =>
          asAdmin(async (c) => (await c.query<Row>('select * from public.contact_request')).rows),
      });
    } finally {
      await writeClockFile(clockFile(), '');
    }
  },
});

export function pagePath(lang: Lang, path: string): string {
  return lang === 'bn' ? `/bn${path}` : path;
}

export function mainButton(page: Page, name: string): Locator {
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

/** The 6 boxes of a code. */
export function codeBoxes(page: Page, name: 'mobileCode' | 'emailCode'): Locator {
  return page.locator(name === 'mobileCode' ? '[name=mobileCode]' : '[name=emailCode]');
}

/** The answer of the next request to the path. */
export function answerOf(page: Page, path: string): Promise<Response> {
  return page.waitForResponse((res) => new URL(res.url()).pathname === path);
}

/** Types the registration number and the date of birth (YYYY-MM-DD). */
export async function fillPerson(page: Page, number: string, dateOfBirth: string): Promise<void> {
  const [year = '', month = '', day = ''] = dateOfBirth.split('-');
  await page.locator('#registrationNo').fill(number);
  await page.locator('#dob-day').fill(day);
  await page.locator('#dob-month').fill(month);
  await page.locator('#dob-year').fill(year);
}

/** Step 1: the page then shows the 2 code fields. */
export async function sendCodes(
  page: Page,
  lang: Lang = 'en',
  dateOfBirth: string = A1.dateOfBirth,
  registrationNo: string = A1_NUMBER,
): Promise<void> {
  await fillPerson(page, registrationNo, dateOfBirth);
  const answer = answerOf(page, CODES);
  await mainButton(page, textOf(lang, 'contactRequest.send')).click();
  expect((await answer).status()).toBe(202);
  await expect(codeBoxes(page, 'mobileCode')).toHaveCount(6);
  await expect(codeBoxes(page, 'emailCode')).toHaveCount(6);
}

export async function typeCodes(page: Page, mobileCode: string, emailCode: string): Promise<void> {
  await codeBoxes(page, 'mobileCode').first().click();
  await page.keyboard.type(mobileCode);
  await codeBoxes(page, 'emailCode').first().click();
  await page.keyboard.type(emailCode);
}

/** The 2 codes of the messages of W after the first `after` messages. */
export async function codesOf(
  world: World,
  mobile: string,
  email: string,
  after: number,
): Promise<[string, string]> {
  return [await codeFor(world, `+91${mobile}`, after), await codeFor(world, email, after)];
}

/** Selects "Confirm the change" and gives the status of the answer. */
export async function confirm(page: Page, lang: Lang = 'en'): Promise<number> {
  const answer = answerOf(page, COMPLETE);
  await mainButton(page, textOf(lang, 'contactRequest.codes.submit')).click();
  return (await answer).status();
}

/** TC-R1-105-63 (portal): no request URL and no line of the logs has a secret. */
export async function expectNoSecrets(
  accounts: AccountWorld,
  urls: readonly string[],
  codes: readonly string[],
): Promise<void> {
  const addresses = urls.map((url) => decodeURIComponent(url)).join('\n');
  const logs = await accounts.logs();
  expect(urls.length).toBeGreaterThan(0);
  expect(logs).not.toBe('');
  for (const secret of [...SECRETS, ...codes]) expect(addresses, secret).not.toContain(secret);
  // A code of 6 digits can be a part of another number of a log line: the recorder checks it.
  for (const secret of SECRETS) expect(logs, secret).not.toContain(secret);
}
