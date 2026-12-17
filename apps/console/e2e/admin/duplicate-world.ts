// The duplicate queue helpers of the console e2e tests (R1-26). Test support (no test). The
// console e2e services have no candidate group and no worker (planner decision D20): the
// candidates come from the store functions of @prb/accounts and @prb/profile in withAudit, the
// entries and the candidate_summary rows from fixed inserts as the superuser (no trigger), and the
// decisions from the routes of M through the console origin. reset() makes the start of each
// duplicate test: no candidate, no entry, no link, no work item, no summary row; kpc26 failed
// (ready: kpsi26, wbpc26); the rights of prb_app that a test takes away are given back; the clock
// of M is at T26.
import { randomUUID } from 'node:crypto';
import { hashPassword, insertAccount } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, withAudit, type AuditContext } from '@prb/audit';
import { writeSection } from '@prb/profile';
import type { APIRequest, APIRequestContext } from '@playwright/test';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import pg from 'pg';
import { control } from './control';
import { E2E_ORIGIN, UA } from './ports';
import { readState } from './state';
import type { Row, SeedName, World } from './world';

// T0 of the test-case file of R1-26 (15:30 IST).
export const T26 = Date.parse('2026-12-15T10:00:00.000Z');
export const R1 = 'Same person: same photo and same address';
export const U1 = 'Different persons: the photos and the signatures differ';
export const RB = 'ভিন্ন ব্যক্তি: ভিন্ন ছবি ও ভিন্ন ঠিকানা'.normalize('NFC');
export const UL1 = { reasonCode: 'different_person', reason: U1 } as const;
export const DUPLICATES = '/admin/v1/duplicates';

const MOTHER = 'MITA MONDAL';
const HOUR_MS = 3_600_000;

export interface SeedCandidate {
  id: string;
  registrationNo: string;
  name: string;
}

export type Named = 'C1' | 'C2' | 'C3' | 'C4' | 'C8' | 'C9' | 'C10' | 'C12' | 'C13';

type FieldName = 'name' | 'dateOfBirth' | 'fatherName' | 'motherName';
export type QueueName = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9';
type Right = 'audit-insert' | 'entry-update';

export interface DuplicateE2e {
  reset(): Promise<void>;
  candidate(input: {
    name: string;
    dateOfBirth: string;
    mobile: string;
    father?: string | null;
    mother?: string | null;
  }): Promise<SeedCandidate>;
  named(name: Named): Promise<SeedCandidate>;
  entry(
    x: SeedCandidate,
    y: SeedCandidate,
    options?: {
      id?: string;
      detectedAt?: string;
      score?: number;
      fields?: Partial<Record<FieldName, boolean>>;
    },
  ): Promise<string>;
  summary(
    rows: readonly {
      drive: string;
      applicationId: number;
      candidate: SeedCandidate;
      state: string | null;
    }[],
  ): Promise<void>;
  decide(
    by: SeedName,
    entryId: string,
    decision: 'duplicate' | 'not_duplicate',
    reason?: string,
    atMs?: number,
  ): Promise<void>;
  unlink(
    by: SeedName,
    entryId: string,
    body?: { reasonCode: string; reason: string },
    atMs?: number,
  ): Promise<void>;
  revokeDuplicateCheck(name: SeedName): Promise<void>;
  fq(): Promise<{ q: Record<QueueName, string>; a: SeedCandidate[] }>;
  pg(): Promise<string[]>;
  entryRow(id: string): Promise<Row | undefined>;
  linkRow(entryId: string): Promise<Row | undefined>;
  take(right: Right): Promise<void>;
  give(right: Right): Promise<void>;
}

// The candidates of the test-case file (the table of R1-08 and C12, C13 of R1-26).
const NAMED: Record<Named, { name: string; dateOfBirth: string; mobile: string; father: string }> =
  {
    C1: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500001',
      father: 'SUBRATA MONDAL',
    },
    C2: {
      name: 'ANANYA MANDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500011',
      father: 'SUBRATA MANDAL',
    },
    C3: {
      name: 'SK. RAHAMAN',
      dateOfBirth: '1999-01-31',
      mobile: '9876500002',
      father: 'ABDUL KARIM',
    },
    C4: {
      name: 'SHAIKH RAHMAN',
      dateOfBirth: '1999-01-31',
      mobile: '9876500003',
      father: 'ABDUL KARIM',
    },
    C8: {
      name: 'অনন্যা মণ্ডল',
      dateOfBirth: '2003-08-14',
      mobile: '9876500008',
      father: 'সুব্রত মণ্ডল',
    },
    C9: {
      name: 'অনন্যা মন্ডল',
      dateOfBirth: '2003-08-14',
      mobile: '9876500009',
      father: 'সূব্রত মন্ডল',
    },
    C10: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500010',
      father: 'SUBRATA MONDAL',
    },
    C12: {
      name: 'রহিম শেখ',
      dateOfBirth: '1998-05-02',
      mobile: '9876500013',
      father: 'ABDUL KARIM',
    },
    C13: {
      name: 'RAHIM SHEIKH',
      dateOfBirth: '1998-05-02',
      mobile: '9876500014',
      father: 'ABDUL KARIM',
    },
  };

// The pairs and the detected_at of the table FQ.
const FQ_ENTRIES: readonly [QueueName, number, number, string][] = [
  ['Q1', 1, 2, '2026-11-01T10:00:00.000Z'],
  ['Q2', 3, 4, '2026-11-15T10:00:00.000Z'],
  ['Q3', 5, 6, '2026-11-15T10:00:00.001Z'],
  ['Q4', 7, 8, '2026-12-08T10:00:00.000Z'],
  ['Q5', 9, 10, '2026-12-08T10:00:00.001Z'],
  ['Q6', 11, 12, '2026-12-15T09:59:59.999Z'],
  ['Q7', 1, 3, '2026-11-20T10:00:00.000Z'],
  ['Q8', 5, 7, '2026-11-21T10:00:00.000Z'],
  ['Q9', 2, 4, '2026-11-22T10:00:00.000Z'],
];

// 12 names that do not match (each with its own date of birth).
const FQ_NAMES = [
  'ARJUN BASU',
  'BINITA DUTTA',
  'CHANDAN PAUL',
  'DIPA SAHA',
  'ESHAN MITRA',
  'FALGUNI NAG',
  'GOUTAM HALDER',
  'HIMANI JANA',
  'INDRANIL KUNDU',
  'JAYA LAHIRI',
  'KAMAL MAJHI',
  'LIPIKA NANDI',
] as const;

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
// 1 password hash for all the seeded candidates.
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

// Removes the last accepted TOTP steps of the staff accounts (R1-07: a code is accepted 1 time,
// and no code of an earlier step after it). The Given steps move the clock of M back and log in
// again at the same time: this is test support for the moves of the clock, not a change of M.
async function clearTotpSteps(): Promise<void> {
  const redis = new Redis(setting('PRB_E2E_REDIS_URL'), { lazyConnect: true });
  redis.on('error', () => undefined);
  try {
    await redis.connect();
    const keys = await redis.keys('*staff:totp:step:*');
    if (keys.length > 0) await redis.del(...keys);
  } finally {
    redis.disconnect();
  }
}

// Takes away (on false) or gives back (on true) a right of prb_app that a test can take away. The
// grants are the grants of the migrations 0001 and 0010.
async function setRight(c: pg.Client, right: Right, on: boolean): Promise<void> {
  if (right === 'audit-insert') {
    await (on
      ? c.query('grant insert on public.audit_event to prb_app')
      : c.query('revoke insert on public.audit_event from prb_app'));
    return;
  }
  await (on
    ? c.query(
        'grant update (status, decided_at, decided_by, decision_reason) on public.duplicate_entry to prb_app',
      )
    : c.query('revoke update on public.duplicate_entry from prb_app'));
}

type CandidateInput = Parameters<DuplicateE2e['candidate']>[0];

// The candidate account and (when a parent is given) its personal section, in 1 withAudit.
async function insertCandidate(
  db: Kysely<unknown>,
  input: CandidateInput,
  now: Date,
): Promise<SeedCandidate> {
  const id = randomUUID();
  const hash = await seedHash();
  return withAudit(db, { ...SEED_CONTEXT, objectId: id }, async (trx) => {
    const account = await insertAccount(trx, {
      id,
      name: input.name,
      dateOfBirth: input.dateOfBirth,
      mobile: input.mobile,
      email: `c${input.mobile}@example.test`,
      passwordHash: hash,
      now,
    });
    const father = input.father ?? null;
    const mother = input.mother === undefined ? MOTHER : input.mother;
    if (father !== null || mother !== null) {
      const version = await writeSection(trx, id, 0, {
        section: 'personal',
        values: {
          fatherName: father as string,
          motherName: mother as string,
          gender: 'female',
          category: 'UR',
          // R1-61: the legacy fields are not part of the duplicate check.
          maritalStatus: 'unmarried',
          husbandName: null,
          religion: null,
          religionOther: null,
          community: null,
        },
      });
      if (version !== 1) throw new Error('the profile of the candidate exists');
    }
    return { id, registrationNo: account.registrationNo, name: account.name };
  });
}

// The 2 IDs in the order of the uuid type (the order of the bytes: the lower-case hex text).
function ordered(x: string, y: string): [string, string] {
  const [a, b] = [x.toLowerCase(), y.toLowerCase()];
  return a < b ? [a, b] : [b, a];
}

export function duplicateWorld(world: World, playwright: { request: APIRequest }): DuplicateE2e {
  // A new request context of the console origin with the session of `by`, logged in at atMs. The
  // callers remove the TOTP steps again after the call: the test can then log in the same account
  // at the same time.
  const signedIn = async (by: SeedName, atMs: number): Promise<APIRequestContext> => {
    await control.clock(atMs);
    try {
      world.seeded(by);
    } catch {
      await world.seed(by);
    }
    await clearTotpSteps();
    const context = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
    await world.logIn({ request: context }, by);
    return context;
  };

  // 1 POST of M through the console origin as `by` at atMs; then the clock is at T26.
  const postAs = async (
    by: SeedName,
    atMs: number,
    path: string,
    data: Record<string, string>,
  ): Promise<void> => {
    const context = await signedIn(by, atMs);
    try {
      const res = await context.post(path, { headers: { origin: E2E_ORIGIN }, data });
      if (res.status() !== 200) throw new Error(`POST ${path}: ${String(res.status())}`);
    } finally {
      await context.dispose();
      await clearTotpSteps();
      await control.clock(T26);
    }
  };

  const dup: DuplicateE2e = {
    async reset() {
      await guardOff(async (c) => {
        // R1-68: the work rows of the hold re-check refer to the accounts.
        await c.query('delete from public.hold_check_work');
        await c.query('delete from public.candidate_link');
        await c.query('delete from public.duplicate_entry');
        await c.query('delete from public.duplicate_check_work');
        await c.query('delete from public.candidate_summary');
        await c.query('delete from public.candidate_profile');
        await c.query('delete from public.candidate_account');
        await c.query("update public.drive_database set state = 'failed' where drive_code = $1", [
          'kpc26',
        ]);
        await c.query(
          "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
          [['kpsi26', 'wbpc26']],
        );
        await setRight(c, 'audit-insert', true);
        await setRight(c, 'entry-update', true);
      });
      await control.clock(T26);
    },
    async candidate(input) {
      const now = new Date(await control.now());
      return asApp((db) => insertCandidate(db, input, now));
    },
    named(name) {
      return dup.candidate(NAMED[name]);
    },
    async entry(x, y, options = {}) {
      const id = options.id ?? randomUUID();
      const detectedAt = options.detectedAt ?? new Date(await control.now()).toISOString();
      const fields = {
        name: options.fields?.name ?? true,
        dateOfBirth: options.fields?.dateOfBirth ?? true,
        fatherName: options.fields?.fatherName ?? true,
        motherName: options.fields?.motherName ?? true,
      };
      const [a, b] = ordered(x.id, y.id);
      await guardOff((c) =>
        c.query(
          "insert into public.duplicate_entry (id, account_a, account_b, score, match_fields, status, detected_at) values ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, 'open', $6::timestamptz)",
          [id, a, b, options.score ?? 95, JSON.stringify(fields), detectedAt],
        ),
      );
      return id;
    },
    async summary(rows) {
      const changedAt = new Date(await control.now()).toISOString();
      await guardOff(async (c) => {
        for (const row of rows) {
          await c.query(
            'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, changed_at, version) values ($1, $2, $3, $4, $5, $6::timestamptz, 1)',
            [
              row.drive,
              row.applicationId,
              row.candidate.id,
              `${row.drive.toUpperCase()}-${String(row.applicationId)}`,
              row.state,
              changedAt,
            ],
          );
        }
      });
    },
    decide(by, entryId, decision, reason = R1, atMs = T26 - HOUR_MS) {
      return postAs(by, atMs, `${DUPLICATES}/${entryId}/decision`, { decision, reason });
    },
    unlink(by, entryId, body = UL1, atMs = T26 - HOUR_MS / 2) {
      return postAs(by, atMs, `${DUPLICATES}/${entryId}/unlink`, { ...body });
    },
    async revokeDuplicateCheck(name) {
      const staffId = world.seeded(name).id;
      const grants = await guardOff(
        async (c) =>
          (
            await c.query<{ id: string }>(
              "select id::text as id from public.staff_permission_grant where account_id = $1 and code = 'duplicate.check' and revoked_at is null",
              [staffId],
            )
          ).rows,
      );
      const context = await signedIn('SA1', await control.now());
      try {
        for (const grant of grants) {
          const res = await context.delete(`/admin/v1/staff/${staffId}/permissions/${grant.id}`, {
            headers: { origin: E2E_ORIGIN },
            data: { reason: 'Duty ended' },
          });
          if (res.status() !== 204) throw new Error(`revoke: ${String(res.status())}`);
        }
      } finally {
        await context.dispose();
        await clearTotpSteps();
      }
    },
    async fq() {
      // The candidates and the staff accounts of the Given are older than the sessions.
      await control.clock(T26 - 2 * HOUR_MS);
      const now = new Date(T26 - 2 * HOUR_MS);
      const a = await asApp(async (db) => {
        const made: SeedCandidate[] = [];
        for (const [index, name] of FQ_NAMES.entries()) {
          const n = index + 1;
          made.push(
            await insertCandidate(
              db,
              {
                name,
                dateOfBirth: `199${String(n % 10)}-0${String((n % 9) + 1)}-1${String(n % 10)}`,
                mobile: `98765001${String(n).padStart(2, '0')}`,
                father: `FATHER ${name}`,
              },
              now,
            ),
          );
        }
        return made;
      });
      const of = (n: number): SeedCandidate => {
        const found = a[n - 1];
        if (found === undefined) throw new Error(`no account a${String(n)}`);
        return found;
      };
      const q: Partial<Record<QueueName, string>> = {};
      for (const [name, x, y, detectedAt] of FQ_ENTRIES) {
        q[name] = await dup.entry(of(x), of(y), { detectedAt });
      }
      await dup.summary([
        { drive: 'kpsi26', applicationId: 1, candidate: of(1), state: 'submitted' },
        { drive: 'wbpc26', applicationId: 4, candidate: of(4), state: 'submitted' },
        { drive: 'kpsi26', applicationId: 5, candidate: of(5), state: 'submitted' },
        { drive: 'kpsi26', applicationId: 6, candidate: of(6), state: 'submitted' },
        { drive: 'kpsi26', applicationId: 7, candidate: of(7), state: 'submitted' },
        { drive: 'wbpc26', applicationId: 8, candidate: of(8), state: 'submitted' },
        { drive: 'wbps26', applicationId: 9, candidate: of(9), state: 'submitted' },
        { drive: 'wbpc26', applicationId: 10, candidate: of(10), state: null },
        { drive: 'kpsi26', applicationId: 11, candidate: of(11), state: 'submitted' },
        // R1-23 drafts (negative id): they do not count for the drive filter (TC-R1-26-82).
        { drive: 'kpsi26', applicationId: -2, candidate: of(2), state: 'draft' },
        { drive: 'wbpc26', applicationId: -12, candidate: of(12), state: 'draft' },
      ]);
      const ids = q as Record<QueueName, string>;
      await dup.decide('PU4', ids.Q7, 'duplicate');
      await dup.decide('PU4', ids.Q8, 'not_duplicate');
      await dup.decide('PU4', ids.Q9, 'duplicate');
      await dup.unlink('PA1', ids.Q9);
      return { q: ids, a };
    },
    async pg() {
      const start = Date.parse('2026-12-01T00:00:00.000Z');
      const now = new Date(await control.now());
      const accounts = await asApp(async (db) => {
        const made: SeedCandidate[] = [];
        for (let number = 2; number <= 241; number += 1) {
          made.push(
            await insertCandidate(
              db,
              {
                name: `PAGE ${String(number).padStart(3, '0')}`,
                dateOfBirth: '2000-01-01',
                mobile: `9876${String(number).padStart(6, '0')}`,
                father: null,
                mother: null,
              },
              now,
            ),
          );
        }
        return made;
      });
      const ids: string[] = [];
      for (let n = 1; n <= 120; n += 1) {
        const x = accounts[2 * n - 2];
        const y = accounts[2 * n - 1];
        if (x === undefined || y === undefined) throw new Error('no pair');
        const detectedAt = new Date(start + (n - 1) * 60_000).toISOString();
        ids.push(await dup.entry(x, y, { detectedAt }));
      }
      return ids;
    },
    entryRow: (id) =>
      guardOff(
        async (c) =>
          (await c.query<Row>('select * from public.duplicate_entry where id = $1::uuid', [id]))
            .rows[0],
      ),
    linkRow: (entryId) =>
      guardOff(
        async (c) =>
          (
            await c.query<Row>('select * from public.candidate_link where entry_id = $1::uuid', [
              entryId,
            ])
          ).rows[0],
      ),
    async take(right) {
      await guardOff((c) => setRight(c, right, false));
    },
    async give(right) {
      await guardOff((c) => setRight(c, right, true));
    },
  };
  return dup;
}
