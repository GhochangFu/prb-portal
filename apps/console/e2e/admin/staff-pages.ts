// The page helpers of the staff account tests (R1-106 Task 6): a signed-in page, the steps of 1
// change (the link, the confirmation page, the button), the rows of the database and of the audit
// log, and the search for a secret in the recorded texts. The texts are literals: a test must not
// read them from the code under test.
// A first password goes into no message and no file. A failed expect(locator) writes the page into
// error-context.md, which the CI uploads. So while a page shows a first password, a test checks
// only true, false and numbers (showsText, hasFocus, countOf), and each wait ends before the time
// limit of the test (STEP_MS): then the test closes the page before Playwright writes its snapshot.
import {
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test';
import { V1280 } from '../helpers';
import { E2E_ORIGIN, UA } from './ports';
import { STAFF_COOKIE, type Row, type SeedName, type World } from './world';

export const STAFF_API = '/admin/v1/staff';
export const REASON = 'Order 12/2026: new duty';
export const NO_ACCESS = 'You do not have access to this page';
// The limit of 1 action or navigation of a page.
const STEP_MS = 15_000;
export const REASON_FIELD = 'Reason for this change';

export type Action =
  'disable' | 'enable' | 'role' | 'totp-reset' | 'login-unlock' | 'grant' | 'revoke';

// The link on the account page and the button of the confirmation page. The link of a revoke has
// the permission and the scope in its text, so the test gives it.
export const BUTTONS: Record<Action, string> = {
  disable: 'Disable the account',
  enable: 'Enable the account',
  role: 'Change the role',
  'totp-reset': 'Reset the second factor',
  'login-unlock': 'Unlock the login',
  grant: 'Give the permission',
  revoke: 'Remove the permission',
};

// The texts of the page /staff/new and of its "created" screen.
export const NEW = {
  submit: 'Make the account',
  created: 'The account is made',
  warning: 'The first password shows only now. You cannot see it again.',
  copy: 'Copy the first password',
  copied: 'The first password is in the clipboard.',
  copyFailed: 'The copy did not work. Select the password and copy it by hand.',
  another: 'Make another account',
  toList: 'Open the list of staff accounts',
} as const;

export const staffPath = (id: string): string => `/staff/${id}`;
export const actionPath = (id: string, action: Action): string => `/staff/${id}/${action}`;

/** A page of a new browser context with the account signed in (the 2 POST calls of R1-07). */
export async function staffPage(
  browser: Browser,
  world: World,
  name: SeedName,
  options: BrowserContextOptions = {},
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    viewport: V1280,
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(STEP_MS);
  await world.logIn(page, name);
  return page;
}

/** The session token of the request context: the key of its form tokens. */
export async function sessionOf(request: APIRequestContext): Promise<string> {
  const { cookies } = await request.storageState();
  const value = cookies.find((cookie) => cookie.name === STAFF_COOKIE)?.value;
  if (value === undefined) throw new Error('no session cookie');
  return value;
}

/** The control of the form with the name (the name is the contract of the act route). */
export function control(page: Page, name: string): Locator {
  return page.locator(`main [name="${name}"]:not([type="hidden"])`);
}

/** The notice of the account page after a change. */
export function noticeOf(page: Page): Locator {
  return page.getByRole('main').getByRole('status');
}

/** The value of the row with the label in the details of the account page. */
export function detailOf(page: Page, label: string): Locator {
  return page
    .locator('main dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');
}

/** The URL is the page of the account with only this key of a closed list in the query. */
export function accountUrl(id: string, key: string, value: string): (url: URL) => boolean {
  return (url) => url.pathname === staffPath(id) && url.search === `?${key}=${value}`;
}

/** Fills the reason and selects the button of the confirmation page that is open. */
export async function confirm(page: Page, action: Action, reason = REASON): Promise<void> {
  await control(page, 'reason').fill(reason);
  await page.getByRole('button', { name: BUTTONS[action], exact: true }).click();
}

/** Opens the confirmation page of the action with the link of the account page. */
export async function openAction(page: Page, id: string, action: Action): Promise<void> {
  await page.getByRole('main').getByRole('link', { name: BUTTONS[action], exact: true }).click();
  await expect(page).toHaveURL(actionPath(id, action));
}

/** The fields of the form of a new account. */
export interface NewAccount {
  name: string;
  email: string;
  role: string;
  reason: string;
}

/** Opens the page and checks the status 200. */
export async function openPage(page: Page, path: string): Promise<void> {
  expect((await page.goto(path))?.status(), path).toBe(200);
}

/** Fills the form of /staff/new. The form shows only after the hydration (plan P9). */
export async function fillNew(page: Page, account: NewAccount): Promise<void> {
  await control(page, 'name').fill(account.name);
  await control(page, 'email').fill(account.email);
  await control(page, 'role').selectOption(account.role);
  await control(page, 'reason').fill(account.reason);
}

/** The answer of the create, with the first password. Never put the value in a message. */
export interface Created {
  id: string;
  initialPassword: string;
  firstPasswordExpiresAt: string;
}

/** Runs the submit and gives the answer of the create when the "created" screen shows. */
export async function createdBy(page: Page, submit: () => Promise<void>): Promise<Created> {
  const answer = page.waitForResponse(
    (res) => new URL(res.url()).pathname === STAFF_API && res.request().method() === 'POST',
  );
  await submit();
  const res = await answer;
  expect(res.status()).toBe(201);
  const body = (await res.json()) as Created;
  await page.getByRole('heading', { name: NEW.created, exact: true }).waitFor();
  return body;
}

export function submitNew(page: Page): Promise<void> {
  return page.getByRole('button', { name: NEW.submit, exact: true }).click();
}

/** The page shows the text. A failure does not write the page. */
export async function showsText(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await timesShown(page, text)) > 0, { message: text }).toBe(true);
}

/** The element has the focus. A failure does not write the page. */
export async function hasFocus(element: Locator): Promise<void> {
  await expect
    .poll(() => element.evaluate((node) => node === document.activeElement), { message: 'focus' })
    .toBe(true);
}

/** The number of the elements. A failure does not write the page. */
export async function countOf(elements: Locator, count: number): Promise<void> {
  await expect.poll(() => elements.count()).toBe(count);
}

/** The number of times that the page shows the text. */
export function timesShown(page: Page, text: string): Promise<number> {
  return page.evaluate((value) => document.body.innerText.split(value).length - 1, text);
}

/** true when a text has the secret, as it is or with the encoding of a URL. */
export function hasSecret(texts: readonly string[], secret: string): boolean {
  return texts.some((text) => {
    if (text.includes(secret)) return true;
    if (text.includes(encodeURIComponent(secret))) return true;
    return text.includes(new URLSearchParams({ v: secret }).toString().slice(2));
  });
}

/** Each URL of the page from now on: the requests and the pages. */
export function recordUrls(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  page.on('framenavigated', (frame) => urls.push(frame.url()));
  return urls;
}

/** The log lines of the test: the console server and the admin group. */
export async function logLines(world: World): Promise<string[]> {
  return [
    ...(await world.consoleLog()),
    ...(await world.mLog()).map((line) => JSON.stringify(line)),
  ];
}

/** Ends each grant of the account: a start state, not a change of the console. */
export async function endGrants(world: World, name: SeedName): Promise<void> {
  const { id } = world.seeded(name);
  await world.central(async (client) => {
    await client.query('set session_replication_role = replica');
    await client.query(
      'update public.staff_permission_grant set revoked_at = now() where account_id = $1::uuid and revoked_at is null',
      [id],
    );
  });
}

/** The columns of the accounts that a change of the console can change, in the order of the ID. */
export function accountRows(world: World): Promise<Row[]> {
  return world.central(async (client) => {
    const result = await client.query<Row>(
      'select id::text as id, email, name, role, status, password_must_change, totp_enabled_at, updated_at from public.staff_account order by id',
    );
    return result.rows;
  });
}

/** The row of 1 account. */
export async function accountRow(world: World, id: string): Promise<Row | undefined> {
  return (await accountRows(world)).find((row) => row.id === id);
}

/** The grants of the account with the code, the ended grants too. */
export function grantRows(world: World, accountId: string, code: string): Promise<Row[]> {
  return world.central(async (client) => {
    const result = await client.query<Row>(
      'select id::text as id, code, drive_code, board_code, venue_code, revoked_at from public.staff_permission_grant where account_id = $1::uuid and code = $2 order by granted_at',
      [accountId, code],
    );
    return result.rows;
  });
}

/**
 * The action has exactly 1 audit row in this test: by SA1 for the account, with the reason, the IP
 * address and the device (design §14). Gives the row for the check of the values.
 */
export async function auditedOnce(
  world: World,
  action: string,
  objectId: string,
  reason = REASON,
): Promise<Row> {
  const rows = await world.auditEvents(action);
  expect(rows, action).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) throw new Error(`no audit row ${action}`);
  expectAuditRow(row, world, objectId, reason);
  return row;
}

/** The actor SA1, the target, the reason, the time, the IP address and the device of the row. */
export function expectAuditRow(row: Row, world: World, objectId: string, reason: string): void {
  expect(row).toMatchObject({
    actor_id: world.seeded('SA1').id,
    actor_role: 'super_admin',
    object_type: 'staff_account',
    object_id: objectId,
    reason,
    device: UA,
  });
  expect(String(row.ip)).toContain('127.0.0.1');
  expect(row.recorded_at).toBeInstanceOf(Date);
}
