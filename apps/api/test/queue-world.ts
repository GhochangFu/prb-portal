// The world W26 of the queue tests of R1-26 (test helpers, no test). It is the world E8 of R1-08
// (duplicate-world.ts) with the ready drives kpsi26 and wbpc26, the registry row wbps26 (state
// creating), and the drives of state A that are not in W26 (state failed). The clock of the
// test-case file of R1-26 starts at T26. FQ is the filter world and PG the paging world of the
// test-case file. The candidate_summary rows come from a fixed insert (planner decision D19), not
// from the copy job.
import { withAudit } from '@prb/audit';
import { insertEntries, pairOf } from '@prb/duplicates';
import { sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { beforeEach, expect } from 'vitest';
import {
  R1,
  T0,
  dd,
  loggedIn,
  useDuplicateWorld,
  type Candidate,
  type DuplicateWorld,
  type Seeded,
  type StaffApiApp,
  type StaffName,
} from './duplicate-world.js';
import { STAFF } from './staff-world.js';
import { UL1, ub } from './unlink-world.js';

const CENTRAL = 'prb_central';

// T0 of the test-case file of R1-26 (15:30 IST).
export const T26 = Date.parse('2026-12-15T10:00:00.000Z');
export const READY = ['kpsi26', 'wbpc26'] as const;
const CREATING = 'wbps26';
// The drives of state A of the test world that are not in W26.
const OTHER_DRIVES = ['drive_a', 'drive_b'] as const;

export const iso26 = (seconds: number): string => new Date(T26 + seconds * 1000).toISOString();

// T26 + seconds on the clocks of C, M and W8.
export function at26(w: DuplicateWorld, seconds: number): void {
  w.at((T26 - T0) / 1000 + seconds);
}

// Registers the hooks of the test file: the duplicate world with the drives of W26, and before
// each test no candidate_summary row and the registry states of W26. No trigger runs: a test
// reset, not a change of the portal.
export function useQueueWorld(): () => DuplicateWorld {
  const world = useDuplicateWorld({ drives: [...READY] });
  beforeEach(async () => {
    const w = world();
    await w.pg.guardOff(CENTRAL, async (c) => {
      await c.query('delete from public.candidate_summary');
      await c.query(
        'insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5) on conflict (drive_code) do update set state = excluded.state',
        [CREATING, w.pg.host, w.pg.port, `prb_drive_${CREATING}`, 'creating'],
      );
      await c.query(
        "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
        [[...OTHER_DRIVES]],
      );
      await c.query(
        "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
        [[...READY]],
      );
    });
    at26(w, 0);
  });
  return world;
}

// An open entry of the pair with the given detected_at (the store function insertEntries in
// withAudit, as the worker writes it). Gives the ID.
export async function seedEntryAt(
  w: DuplicateWorld,
  x: Candidate,
  y: Candidate,
  detectedAt: string,
  id: string = randomUUID(),
): Promise<string> {
  await withAudit(
    w.w8Db(),
    {
      actorId: null,
      actorRole: 'system',
      action: 'test.seed',
      objectType: 'duplicate_entry',
      objectId: id,
      ip: null,
    },
    async (trx) => {
      const count = await insertEntries(trx, {
        rows: [
          {
            id,
            ...pairOf(x.account.id, y.account.id),
            score: 95,
            fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
          },
        ],
        now: new Date(detectedAt),
      });
      if (count !== 1) throw new Error('the entry of the pair exists');
    },
  );
  return id;
}

export interface SummarySeed {
  drive: string;
  applicationId: number;
  account: Candidate;
  state: string | null;
}

// The candidate_summary rows (deleted false), with a fixed insert as prb_app in withAudit.
export async function seedSummary(w: DuplicateWorld, rows: readonly SummarySeed[]): Promise<void> {
  await withAudit(
    w.w8Db(),
    {
      actorId: 'candidate-summary',
      actorRole: 'system',
      action: 'test.seed',
      objectType: 'candidate_summary',
      objectId: null,
      ip: null,
    },
    async (trx) => {
      for (const row of rows) {
        await sql`insert into public.candidate_summary (drive_code, application_id, candidate_id,
            application_no, application_state, changed_at, version)
          values (${row.drive}, ${row.applicationId}, ${row.account.account.id},
            ${`${row.drive.toUpperCase()}-${String(row.applicationId)}`},
            ${row.state}, ${w.now()}, 1)`.execute(trx);
      }
    },
  );
}

export type QueueName = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9';

export interface Fq {
  q: Record<QueueName, string>;
  a: Candidate[]; // a1 to a12 (a[0] is a1)
  m: StaffApiApp; // the M of the Given decisions
  staff: Partial<Record<StaffName, Seeded>>; // the staff accounts that are seeded
}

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

// The filter world FQ of the test-case file. a1 to a12 have increasing registration numbers (the
// order of the registration). The clock is T26 at the end; the sessions of the Given are old.
export async function fq(w: DuplicateWorld): Promise<Fq> {
  at26(w, -7200);
  const a: Candidate[] = [];
  for (const [index, name] of FQ_NAMES.entries()) {
    const n = index + 1;
    const made = await w.register({
      name,
      dateOfBirth: `199${String(n % 10)}-0${String((n % 9) + 1)}-1${String(n % 10)}`,
      mobile: `98765001${String(n).padStart(2, '0')}`,
    });
    const res = await w.saveFather(made, `FATHER ${name}`);
    expect(res.status).toBe(200);
    a.push(made);
  }
  const of = (n: number): Candidate => {
    const found = a[n - 1];
    if (found === undefined) throw new Error(`no account a${String(n)}`);
    return found;
  };
  const q: Partial<Record<QueueName, string>> = {};
  for (const [name, x, y, detectedAt] of FQ_ENTRIES) {
    q[name] = await seedEntryAt(w, of(x), of(y), detectedAt);
  }
  await seedSummary(w, [
    { drive: 'kpsi26', applicationId: 1, account: of(1), state: 'submitted' },
    { drive: 'wbpc26', applicationId: 4, account: of(4), state: 'submitted' },
    { drive: 'kpsi26', applicationId: 5, account: of(5), state: 'submitted' },
    { drive: 'kpsi26', applicationId: 6, account: of(6), state: 'submitted' },
    { drive: 'kpsi26', applicationId: 7, account: of(7), state: 'submitted' },
    { drive: 'wbpc26', applicationId: 8, account: of(8), state: 'submitted' },
    { drive: CREATING, applicationId: 9, account: of(9), state: 'submitted' },
    { drive: 'wbpc26', applicationId: 10, account: of(10), state: null },
    { drive: 'kpsi26', applicationId: 11, account: of(11), state: 'submitted' },
    // R1-23 drafts (negative id, state draft): they do not count for the drive filter (owner
    // answer Q-drive of 2026-12-16, TC-R1-26-82).
    { drive: 'kpsi26', applicationId: -2, account: of(2), state: 'draft' },
    { drive: 'wbpc26', applicationId: -12, account: of(12), state: 'draft' },
  ]);
  const ids = q as Record<QueueName, string>;

  at26(w, -3600);
  const pu4 = await loggedIn(w, 'PU4');
  const m = pu4.m;
  const decide = async (id: string, decision: string): Promise<void> => {
    const res = await dd(m, id, { decision, reason: R1 }, { cookie: pu4.cookie });
    expect(res.status).toBe(200);
  };
  await decide(ids.Q7, 'duplicate');
  await decide(ids.Q8, 'not_duplicate');
  await decide(ids.Q9, 'duplicate');
  at26(w, -1800);
  const pa1 = await loggedIn(w, 'PA1', m);
  expect((await ub(m, ids.Q9, UL1, { cookie: pa1.cookie })).status).toBe(200);
  at26(w, 0);
  return { q: ids, a, m, staff: { PU4: pu4.seeded, PA1: pa1.seeded } };
}

// A new session of the staff account on f.m at the clock of the world (the account is seeded
// 1 time).
export async function signIn(
  w: DuplicateWorld,
  f: Fq,
  name: StaffName,
): Promise<{ seeded: Seeded; cookie: string }> {
  const seeded = f.staff[name] ?? (await w.staff(name));
  f.staff[name] = seeded;
  return { seeded, cookie: await w.staffLogin(f.m, seeded) };
}

// The smallest Argon2id settings that hashPassword accepts (the PG accounts never log in).
const CHEAP_ARGON2 = { memoryKib: 8, timeCost: 1, parallelism: 1 };

// 2 new accounts (no login, no application) of the number n (the numbers 2n and 2n + 1).
export async function seedPair(w: DuplicateWorld, n: number): Promise<[Candidate, Candidate]> {
  const pair: Candidate[] = [];
  for (const side of [0, 1]) {
    const number = n * 2 + side;
    const account = await w.seedAccount({
      name: `PAGE ${String(number).padStart(3, '0')}`,
      dateOfBirth: '2000-01-01',
      mobile: `9876${String(number).padStart(6, '0')}`,
      email: `g${String(number)}@example.test`,
      password: randomUUID(),
      argon2: CHEAP_ARGON2, // no login: a cheap hash keeps the 240 seeds fast
    });
    pair.push({ account, cookie: '', mobile: account.mobile });
  }
  const [x, y] = pair;
  if (x === undefined || y === undefined) throw new Error('no pair');
  return [x, y];
}

// The paging world PG: 120 open entries G001 to G120, each of 2 new accounts (no login, no
// application), with detected_at 2026-12-01T00:00:00Z + (n - 1) minutes. Gives the IDs in order.
export async function pg(w: DuplicateWorld): Promise<string[]> {
  const ids: string[] = [];
  const start = Date.parse('2026-12-01T00:00:00.000Z');
  for (let n = 1; n <= 120; n += 1) {
    const [x, y] = await seedPair(w, n);
    ids.push(await seedEntryAt(w, x, y, new Date(start + (n - 1) * 60_000).toISOString()));
  }
  return ids;
}

// C12 and C13 of the test-case file (cross-script; they match).
export async function c12(w: DuplicateWorld): Promise<Candidate> {
  const made = await w.register({
    name: 'রহিম শেখ',
    dateOfBirth: '1998-05-02',
    mobile: '9876500013',
  });
  expect((await w.saveFather(made, 'ABDUL KARIM')).status).toBe(200);
  return made;
}

export async function c13(w: DuplicateWorld): Promise<Candidate> {
  const made = await w.register({
    name: 'RAHIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500014',
  });
  expect((await w.saveFather(made, 'ABDUL KARIM')).status).toBe(200);
  return made;
}

// The super admin revokes each active grant of the staff account (the R1-07 route, with a
// reason).
export async function revokeGrants(
  w: DuplicateWorld,
  m: StaffApiApp,
  saCookie: string,
  staffId: string,
): Promise<void> {
  const rows = await w.central(
    async (c) =>
      (
        await c.query<{ id: string }>(
          'select id::text as id from public.staff_permission_grant where account_id = $1 and revoked_at is null order by granted_at, id',
          [staffId],
        )
      ).rows,
  );
  for (const row of rows) {
    const res = await m.send('delete', `${STAFF}/${staffId}/permissions/${row.id}`, {
      cookie: saCookie,
      body: { reason: 'Duty ended' },
    });
    expect(res.status).toBe(204);
  }
}

const TECHNICAL = [
  'SQLSTATE',
  'duplicate_entry',
  'candidate_link',
  'candidate_summary',
  'class-validator',
  'constraints',
];

// An error answer: the status, the body exactly { error, requestId }, and no technical detail.
export function expectPlainError(res: request.Response, status: number, error: string): void {
  expect(res.status).toBe(status);
  expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
  expect(res.text).not.toMatch(/\n\s+at /);
  for (const word of TECHNICAL) expect(res.text, word).not.toContain(word);
}
