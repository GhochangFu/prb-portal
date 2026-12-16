// The helpdesk world of the console e2e tests (R1-25): HW of the test-case file (the candidate
// accounts H1 to H6 and their candidate_summary rows) and the 21 accounts of TC-R1-25-31 (b). Test
// support (no test). The console e2e services have no candidate group: the accounts come from
// insertAccount of @prb/accounts in withAudit (as duplicate-world.ts), the summary rows from fixed
// inserts as the superuser (no trigger). reset() makes the start of each helpdesk test: no
// candidate, no summary row, the registration numbers start again at 1 (so H1 is WBPRB26R0000001),
// kpsi26 and wbpc26 ready, kpc26 failed, and the clock of M at T25. The search events are the
// audit events helpdesk.search of M in the running test.
import { randomUUID } from 'node:crypto';
import { hashPassword, insertAccount } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, withAudit, type AuditContext } from '@prb/audit';
import type { Kysely } from 'kysely';
import pg from 'pg';
import { control } from './control';
import { readState } from './state';
import type { Row, World } from './world';

// T0 of the test-case file of R1-25 (15:30 IST).
export const T25 = Date.parse('2026-12-16T10:00:00.000Z');
export const SEARCH_ROUTE = '/helpdesk/search';
export const M_HELPDESK = '/admin/v1/helpdesk';

export type HName = 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6';
export type HIds = Record<HName, string>;

export interface HAccount {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

// The accounts of HW, in the order of the seed (WBPRB26R0000001 to WBPRB26R0000006).
export const HW: Record<HName, HAccount> = {
  H1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876543210',
    email: 'ananya.mondal@example.com',
  },
  H2: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-15',
    mobile: '9830000002',
    email: 's.rahman@example.com',
  },
  H3: {
    name: 'রহিম শেখ'.normalize('NFC'),
    dateOfBirth: '1998-05-02',
    mobile: '9876500013',
    email: 'rahim.bn@example.com',
  },
  H4: {
    name: 'RAHIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500014',
    email: 'rahim.sheikh@example.com',
  },
  H5: {
    name: 'KARIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500015',
    email: 'karim@example.com',
  },
  H6: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-15',
    mobile: '9876500016',
    email: 'ananya.m2@example.com',
  },
};

/** The texts that no answer to a caller with no access shows ("No candidate value"). */
export const CANDIDATE_VALUES: readonly string[] = [
  '9876543210',
  '98765 43210',
  'ananya.mondal@example.com',
  'ANANYA MONDAL',
  'Ananya Mondal',
  'ananya mondal',
  'রহিম শেখ',
  '2003-08-14',
  '14-08-2003',
  'KS26000001',
  'WBPRB26R0000001',
  '234567890124',
  'files/',
  'X-Amz-',
];

// The ISO text of T25 − seconds.
function before(seconds: number): string {
  return new Date(T25 - seconds * 1000).toISOString();
}

interface SummarySeed {
  driveCode: string;
  applicationId: number;
  candidate: HName | null;
  applicationNo: string | null;
  state: string;
  paymentState: string | null;
  changedAt: string;
  deleted?: boolean;
}

// The summary rows of HW (with the deleted row of kpsi26 that has no candidate).
const SUMMARY: readonly SummarySeed[] = [
  {
    driveCode: 'kpsi26',
    applicationId: 1,
    candidate: 'H1',
    applicationNo: 'KS26000001',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(86400),
  },
  {
    driveCode: 'wbpc26',
    applicationId: -1,
    candidate: 'H1',
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    changedAt: before(7200),
  },
  {
    driveCode: 'wbpc26',
    applicationId: 7,
    candidate: 'H2',
    applicationNo: 'WC26000007',
    state: 'submitted',
    paymentState: 'pending',
    changedAt: before(3600),
  },
  {
    driveCode: 'kpsi26',
    applicationId: 2,
    candidate: 'H3',
    applicationNo: 'KS26000002',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(1800),
  },
  {
    driveCode: 'kpsi26',
    applicationId: 3,
    candidate: 'H6',
    applicationNo: 'KS26000003',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(600),
  },
  {
    driveCode: 'kpsi26',
    applicationId: 9,
    candidate: null,
    applicationNo: 'KS26000009',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(600),
    deleted: true,
  },
];

export interface HelpdeskE2e {
  reset(): Promise<void>;
  /** HW: the accounts H1 to H6 (in this order) and their summary rows. */
  hw(): Promise<HIds>;
  /** n accounts `PRIYA DAS`, 2000-01-01 (TC-R1-25-31), in the order of the seed. */
  priya(n: number): Promise<string[]>;
  /** The audit events helpdesk.search of the running test, in their order. */
  searchEvents(): Promise<Row[]>;
}

// The context of the seed writes of the candidates.
const SEED_CONTEXT: AuditContext = {
  actorId: null,
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'candidate_account',
  ip: null,
};

// The smallest Argon2id settings that hashPassword accepts: the seeded candidates never log in.
const CHEAP_ARGON2 = { memoryKib: 8, timeCost: 1, parallelism: 1 };
let passwordHash: Promise<string> | undefined;
function seedHash(): Promise<string> {
  passwordHash ??= hashPassword(randomUUID(), CHEAP_ARGON2);
  return passwordHash;
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

// The superuser on prb_central with no trigger (a test set-up, not a change of the portal).
async function guardOff<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: setting('PRB_E2E_ADMIN_URL') });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('set session_replication_role = replica');
    return await fn(client);
  } finally {
    await client.end();
  }
}

// prb_app on prb_central for the time of fn.
async function asApp<T>(fn: (db: Kysely<unknown>) => Promise<T>): Promise<T> {
  const db = openDatabase<unknown>(parseConnectionUrl(setting('PRB_E2E_APP_URL')), 1);
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

// The accounts in this order, each in its own withAudit, at the time of the clock of M.
async function insertAccounts(inputs: readonly HAccount[]): Promise<string[]> {
  const now = new Date(await control.now());
  const hash = await seedHash();
  return asApp(async (db) => {
    const ids: string[] = [];
    for (const input of inputs) {
      const id = randomUUID();
      await withAudit(db, { ...SEED_CONTEXT, objectId: id }, (trx) =>
        insertAccount(trx, { id, ...input, passwordHash: hash, now }),
      );
      ids.push(id);
    }
    return ids;
  });
}

export function helpdeskWorld(world: World): HelpdeskE2e {
  return {
    async reset() {
      await guardOff(async (c) => {
        await c.query('delete from public.candidate_link');
        await c.query('delete from public.duplicate_entry');
        await c.query('delete from public.duplicate_check_work');
        await c.query('delete from public.candidate_summary');
        await c.query('delete from public.candidate_profile');
        await c.query('delete from public.candidate_account');
        await c.query('alter sequence public.candidate_registration_no_seq restart with 1');
        await c.query("update public.drive_database set state = 'failed' where drive_code = $1", [
          'kpc26',
        ]);
        await c.query(
          "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
          [['kpsi26', 'wbpc26']],
        );
      });
      await control.clock(T25);
    },
    async hw() {
      const names = Object.keys(HW) as HName[];
      const made = await insertAccounts(names.map((name) => HW[name]));
      const ids = Object.fromEntries(names.map((name, index) => [name, made[index]])) as HIds;
      await guardOff(async (c) => {
        for (const row of SUMMARY) {
          await c.query(
            'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ($1, $2, $3, $4, $5, $6, null, $7::timestamptz, 1, $8)',
            [
              row.driveCode,
              row.applicationId,
              row.candidate === null ? null : ids[row.candidate],
              row.applicationNo,
              row.state,
              row.paymentState,
              row.changedAt,
              row.deleted ?? false,
            ],
          );
        }
      });
      return ids;
    },
    priya(n) {
      return insertAccounts(
        Array.from({ length: n }, (_, index) => ({
          name: 'PRIYA DAS',
          dateOfBirth: '2000-01-01',
          mobile: `9700000${String(index + 1).padStart(3, '0')}`,
          email: `priya${String(index + 1)}@example.com`,
        })),
      );
    },
    searchEvents: () => world.auditEvents('helpdesk.search'),
  };
}
