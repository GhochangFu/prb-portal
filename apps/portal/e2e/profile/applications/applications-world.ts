// The world of the tests of the page "My applications" in the browser (R1-23): the fixture `apps`
// on the `test` of ../drives/upload-world.ts (fixtures `world`, `drives`, `apply`, `upload`).
// Before and after each test it removes each candidate_summary row of prb_central (as the superuser
// with no trigger, a test reset), so a summary row never goes from 1 test to another. A seeded
// summary row is a test seed as the superuser with no trigger; each value is a parameter. The copy
// is the real runSummaryCopy of @prb/summary with the central URL of prb_app (as
// apps/api/test/applications-copy.test.ts). The test data is synthetic.
import { runSummaryCopy } from '@prb/summary';
import { expect, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { readState } from '../state';
import type { AccountInput } from '../world';
import type { CandValues, Drives } from '../drives/drives-world';
import { test as base } from '../drives/upload-world';

export { expect } from '@playwright/test';
export { P1, T1 } from '../drives/upload-world';

export const PAGE = '/applications';
export const NOW = '2024-03-10T09:30:00.000Z';
export const NAMES = {
  wbp_cons_2024: 'WBP Constable / Lady Constable 2024',
  kp_cons_2024: 'KP Constable / Lady Constable 2024',
  wbp_si_2024: 'WBP SI / LSI 2024',
} as const;

const T1_MS = Date.parse('2024-03-10T06:30:00.000Z');
const HOUR = 3_600_000;
const SILENT = { info: () => undefined, error: () => undefined };

/** A summary row of a seed: the drive, the application ID and number, and the 2 states. */
export interface SummarySeed {
  drive: string;
  applicationId: number;
  applicationNo: string;
  state: string;
  paymentState: string;
  /** The saved edits and the drive version (R1-84); none: an old row with no count. */
  editCount?: number;
  configVersion?: number;
}

export interface Apps {
  /** The account ID of the mobile number (superuser read). */
  accountId(mobile: string): Promise<string>;
  /** R1, R2 and R3 of the test-case file for the account (superuser, no trigger, parameters only).
   *  R3 is a draft row as the draft feed makes it (R1-23 L16): a negative id and no number. */
  seedRows(candidateId: string): Promise<void>;
  /** 1 submitted row of the account (R1-68: for example the state held), as seedRows. */
  seedRow(candidateId: string, row: SummarySeed): Promise<void>;
  /** runSummaryCopy with PRB_E2E_APP_URL and a silent logger. */
  copy(): Promise<void>;
  /** payment_state of the summary row of the candidate in the drive, or undefined. */
  paymentState(candidateId: string, driveCode: string): Promise<string | null | undefined>;
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

function ignore(): void {
  // The errors of a closed connection.
}

// A superuser client of prb_central for the time of fn.
async function asAdmin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(setting('PRB_E2E_ADMIN_URL'));
  url.pathname = '/prb_central';
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function clearSummary(): Promise<void> {
  await asAdmin(async (c) => {
    await c.query('set session_replication_role = replica');
    await c.query('delete from public.candidate_summary');
  });
}

function t1Plus(hours: number): string {
  return new Date(T1_MS + hours * HOUR).toISOString();
}

// drive_code, application_id, application_no, application_state, payment_state, changed_at.
const ROWS: readonly [string, number, string | null, string, string | null, string][] = [
  ['wbp_cons_2024', 1, 'WC000001', 'submitted', 'not_required', t1Plus(0)],
  ['kp_cons_2024', 7, 'KC000007', 'submitted', 'pending', t1Plus(1)],
  ['wbp_si_2024', -1, null, 'draft', null, t1Plus(2)],
];

export const test = base.extend<{ apps: Apps }>({
  // The fixture apply of a test resets the drive databases (drafts, applications and outbox rows)
  // before a copy; this fixture resets the summary rows.
  apps: async ({ drives }, use) => {
    await drives.seedD4();
    await clearSummary();
    const apps: Apps = {
      accountId: (mobile) =>
        asAdmin(async (c) => {
          const result = await c.query<{ id: string }>(
            'select id::text as id from public.candidate_account where mobile = $1',
            [mobile],
          );
          const id = result.rows[0]?.id;
          if (id === undefined) throw new Error('accountId: no account');
          return id;
        }),
      seedRows: (candidateId) =>
        asAdmin(async (c) => {
          await c.query('set session_replication_role = replica');
          for (const [drive, id, no, state, payment, changedAt] of ROWS) {
            await c.query(
              'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ($1, $2, $3, $4, $5, $6, null, $7, 1, false)',
              [drive, id, candidateId, no, state, payment, changedAt],
            );
          }
        }),
      seedRow: (candidateId, row) =>
        asAdmin(async (c) => {
          await c.query('set session_replication_role = replica');
          await c.query(
            'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted, edit_count, config_version) values ($1, $2, $3, $4, $5, $6, null, $7, 1, false, $8, $9)',
            [
              row.drive,
              row.applicationId,
              candidateId,
              row.applicationNo,
              row.state,
              row.paymentState,
              t1Plus(0),
              row.editCount ?? null,
              row.configVersion ?? null,
            ],
          );
        }),
      async copy() {
        await runSummaryCopy({ centralDatabaseUrl: setting('PRB_E2E_APP_URL'), logger: SILENT });
      },
      paymentState: (candidateId, driveCode) =>
        asAdmin(async (c) => {
          const result = await c.query<{ payment_state: string | null }>(
            'select payment_state from public.candidate_summary where candidate_id = $1 and drive_code = $2 and deleted = false',
            [candidateId, driveCode],
          );
          return result.rows[0]?.payment_state;
        }),
    };
    await use(apps);
    await clearSummary();
  },
});

/** The card of a drive: the article of main with the h2 of the name. */
export function card(page: Page, name: string): Locator {
  return page
    .locator('main article')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
}

/** Clicks the link until the URL is the target (a click can come before hydration). */
export async function clickUntil(page: Page, link: Locator, url: string | RegExp): Promise<void> {
  const matches = (current: string): boolean =>
    typeof url === 'string' ? current === url : url.test(current);
  await expect(async () => {
    if (!matches(page.url())) await link.click();
    await expect(page).toHaveURL(url, { timeout: 1000 });
  }).toPass();
}

/** A new account with the values and the rows R1, R2 and R3. */
export async function withRows(
  page: Page,
  drives: Drives,
  apps: Apps,
  who: CandValues,
): Promise<{ input: AccountInput; id: string }> {
  const input = await drives.cand(page, who);
  const id = await apps.accountId(input.mobile);
  await apps.seedRows(id);
  return { input, id };
}
