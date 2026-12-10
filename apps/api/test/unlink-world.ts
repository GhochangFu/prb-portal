// The helpers of the unlink tests (R1-50). They use the world E8 of R1-08 (duplicate-world.ts) as
// the world E50: the migration 0011 is in the central migrations of the world. The clock of the
// test-case file of R1-50 starts at T50 (planner decision D6). C11 is not in CANDIDATES of the
// world (planner decision D7).
import { linkedAccountsOf } from '@prb/duplicates';
import type request from 'supertest';
import { expect } from 'vitest';
import type { Row } from './account-world.js';
import {
  DUPLICATES,
  R1,
  T0,
  dd,
  loggedIn,
  type Candidate,
  type CandidateName,
  type DuplicateWorld,
  type Seeded,
  type StaffApiApp,
  type StaffName,
} from './duplicate-world.js';
import { FIRST_PASSWORD_TTL_MS, type SendOptions } from './staff-world.js';

const CENTRAL = 'prb_central';

export const T50 = Date.parse('2026-12-10T10:00:00.000Z');
// The reason of the unlink and the body UL1 of the test-case file.
export const U1 = 'Different persons: the photos and the signatures differ';
export const UL1 = { reasonCode: 'different_person', reason: U1 } as const;

export const iso50 = (seconds: number): string => new Date(T50 + seconds * 1000).toISOString();

// T50 + seconds on the clocks of C, M and W8.
export function at50(w: DuplicateWorld, seconds: number): void {
  w.at((T50 - T0) / 1000 + seconds);
}

// UB(e, body): POST /admin/v1/duplicates/<id>/unlink.
export function ub(
  m: StaffApiApp,
  id: string,
  body: unknown,
  options: SendOptions = {},
): Promise<request.Response> {
  return m.send('post', `${DUPLICATES}/${id}/unlink`, { ...options, body });
}

// C11 of the test-case file: it matches C1, C2 and C10.
export async function c11(w: DuplicateWorld): Promise<Candidate> {
  const made = await w.register({
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500012',
  });
  const res = await w.saveFather(made, 'SUBRATA MONDAL');
  expect(res.status).toBe(200);
  return made;
}

export type UnlinkCandidate = CandidateName | 'C11';

// The candidates with their fathers (C11 with c11), in the order of the names.
export async function candidates(
  w: DuplicateWorld,
  names: readonly UnlinkCandidate[],
): Promise<Partial<Record<UnlinkCandidate, Candidate>>> {
  const made: Partial<Record<UnlinkCandidate, Candidate>> = {};
  for (const name of names) {
    made[name] = name === 'C11' ? await c11(w) : await w.candidate(name);
  }
  return made;
}

// The candidate of the name, or an error.
export function one(
  made: Partial<Record<UnlinkCandidate, Candidate>>,
  name: UnlinkCandidate,
): Candidate {
  const found = made[name];
  if (found === undefined) throw new Error(`no candidate ${name}`);
  return found;
}

// The ID of the entry of the pair, or an error.
export async function entryId(w: DuplicateWorld, x: Candidate, y: Candidate): Promise<string> {
  const row = await w.entryOf(x, y);
  if (typeof row?.id !== 'string') throw new Error('no entry for the pair');
  return row.id;
}

// The entry row of the ID (the columns of w.entries()).
export async function entryRow(w: DuplicateWorld, id: string): Promise<Row | undefined> {
  return (await w.entries()).find((row) => row.id === id);
}

// All 10 columns of each link, order by linked_at, id.
export function linkRows(w: DuplicateWorld): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select id::text as id, account_a::text as account_a, account_b::text as account_b, entry_id::text as entry_id, linked_at, linked_by::text as linked_by, unlinked_at, unlinked_by::text as unlinked_by, unlink_reason_code, unlink_reason from public.candidate_link order by linked_at, id',
        )
      ).rows,
  );
}

// The link row of the entry.
export async function linkOf(w: DuplicateWorld, entry: string): Promise<Row | undefined> {
  return (await linkRows(w)).find((row) => row.entry_id === entry);
}

// lk(n): linkedAccountsOf of the pool of prb_app.
export function lk(w: DuplicateWorld, c: Candidate): Promise<string[]> {
  return linkedAccountsOf(w.w8Db(), c.account.id);
}

// "Cx-Cy linked": PU4 sends DD(e, { decision: 'duplicate', reason: R1 }) and gets 200. Gives the
// entry ID.
export async function link(
  w: DuplicateWorld,
  m: StaffApiApp,
  pu4Cookie: string,
  x: Candidate,
  y: Candidate,
): Promise<string> {
  const id = await entryId(w, x, y);
  const res = await dd(m, id, { decision: 'duplicate', reason: R1 }, { cookie: pu4Cookie });
  expect(res.status).toBe(200);
  return id;
}

export interface Session {
  m: StaffApiApp;
  seeded: Seeded;
  cookie: string;
}

// The usual Given: at T50 the candidates (with their fathers) and the check; at T50+600 PU4 logs
// in and links the pairs; then the staff accounts of `staff` log in on the same M.
export async function linkedWorld(
  w: DuplicateWorld,
  names: readonly UnlinkCandidate[],
  pairs: readonly (readonly [UnlinkCandidate, UnlinkCandidate])[],
  staff: readonly StaffName[] = ['PA1'],
): Promise<{
  m: StaffApiApp;
  pu4: Session;
  sessions: Partial<Record<StaffName, Session>>;
  made: Partial<Record<UnlinkCandidate, Candidate>>;
  e: (x: UnlinkCandidate, y: UnlinkCandidate) => Promise<string>;
}> {
  at50(w, 0);
  const made = await candidates(w, names);
  await w.settle();
  at50(w, 600);
  const pu4 = await loggedIn(w, 'PU4');
  for (const [x, y] of pairs) await link(w, pu4.m, pu4.cookie, one(made, x), one(made, y));
  const sessions: Partial<Record<StaffName, Session>> = { PU4: pu4 };
  for (const name of staff) {
    if (name !== 'PU4') sessions[name] = await loggedIn(w, name, pu4.m);
  }
  return {
    m: pu4.m,
    pu4,
    sessions,
    made,
    e: (x, y) => entryId(w, one(made, x), one(made, y)),
  };
}

// The session of the name, or an error.
export function session(sessions: Partial<Record<StaffName, Session>>, name: StaffName): Session {
  const found = sessions[name];
  if (found === undefined) throw new Error(`no session ${name}`);
  return found;
}

// "e is unchanged": w.entries(), linkRows(w) and w.auditCounts() are strictly equal before and
// after fn.
export async function expectUnchanged(w: DuplicateWorld, fn: () => Promise<void>): Promise<void> {
  const before = [await w.entries(), await linkRows(w), await w.auditCounts()];
  await fn();
  expect([await w.entries(), await linkRows(w), await w.auditCounts()]).toStrictEqual(before);
}

// The audit events duplicate.unlink (of the entry), order by id.
export async function unlinkEvents(w: DuplicateWorld, entry?: string): Promise<Row[]> {
  const events = await w.auditEvents('duplicate.unlink');
  return entry === undefined ? events : events.filter((row) => row.object_id === entry);
}

// The texts are equal byte for byte.
export function same(stored: unknown, sent: string): void {
  expect(Buffer.from(String(stored), 'utf8').equals(Buffer.from(sent, 'utf8'))).toBe(true);
}

// The ISO text of a timestamp column.
export function isoOf(value: unknown): string {
  if (!(value instanceof Date)) throw new Error('not a timestamp');
  return value.toISOString();
}

// Sets password_must_change for the staff account, with the end of the first password 3 days
// after the clock. No trigger runs: a test change of the account, not a change of the portal.
export async function mustChangePassword(w: DuplicateWorld, seeded: Seeded): Promise<void> {
  await w.pg.guardOff(CENTRAL, (c) =>
    c.query(
      'update public.staff_account set password_must_change = true, first_password_expires_at = $2 where id = $1',
      [seeded.account.id, new Date(w.now().getTime() + FIRST_PASSWORD_TTL_MS)],
    ),
  );
}
