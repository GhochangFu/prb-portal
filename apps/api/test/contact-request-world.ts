// The helpers of the tests of the public contact request steps (R1-105): the shared values of the
// test-case file, its clock (T0 is 2026-12-28T06:30:00.000Z), the requests RM, RE and RB made with
// the store of @prb/contact-requests (not with the admin API), a hold and a link of a candidate,
// the 2 public routes, and the codes of the encrypted jobs of the queue.
import { createHmac, randomUUID } from 'node:crypto';
import type { CandidateAccount } from '@prb/accounts';
import { withAudit, type AuditContext } from '@prb/audit';
import {
  CONTACT_REQUEST_OBJECT_TYPE,
  markWarned,
  openRequest,
  type ContactRequest,
  type Lost,
} from '@prb/contact-requests';
import type { JobPayload } from '@prb/notify';
import type { Kysely } from 'kysely';
import type request from 'supertest';
import { expect } from 'vitest';
import {
  P1,
  P2,
  T0 as WORLD_T0,
  expectError,
  useAccountWorld,
  type AccountInput,
  type AccountWorld,
  type ApiApp,
  type Row,
} from './account-world.js';

export const CODES = '/candidate/v1/contact-request/codes';
export const COMPLETE = '/candidate/v1/contact-request/complete';

export const DAY = 86_400; // seconds
export const LIFE = 259_200; // seconds: the life of a request
export const T0 = Date.parse('2026-12-28T06:30:00.000Z');

export const A1: AccountInput = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'a1@example.test',
  password: P1,
};
export const A2: AccountInput = {
  name: 'SK. RAHAMAN',
  dateOfBirth: '1999-01-15',
  mobile: '9876500002',
  email: 'a2@example.test',
  password: P2,
};
export const N1 = '9876511111';
export const E1 = 'new.a1@example.test';
export const PROOF = 'WB-REF-77812';
export const REASON = 'Phone lost, ticket 4411';

// The 2 values that the public steps ask for.
export interface Person {
  registrationNo: string;
  dateOfBirth: string;
}
// A1 is the first account of a test, A2 the second.
export const PERSON_1: Person = { registrationNo: 'WBPRB26R0000001', dateOfBirth: '2003-08-14' };
export const PERSON_2: Person = { registrationNo: 'WBPRB26R0000002', dateOfBirth: '1999-01-15' };
export const NOBODY: Person = { registrationNo: 'WBPRB26R0000099', dateOfBirth: '2003-08-14' };

const CENTRAL = 'prb_central';
const CODE_TEMPLATES = ['otp_contact_request_sms', 'otp_contact_request_email'];
const WAIT_LIMIT_MS = 10_000;
const WAIT_STEP_MS = 10;
// The time for jobs that must not come: the enqueue starts at the next turn of the event loop.
const NO_JOB_MS = 100;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// The account world, and before each test no link, no duplicate entry and no summary row.
export function useContactRequestWorld(): () => AccountWorld {
  return useAccountWorld({
    async beforeTest(pg) {
      await pg.guardOff(CENTRAL, async (c) => {
        await c.query('delete from public.candidate_link');
        await c.query('delete from public.duplicate_entry');
        await c.query('delete from public.candidate_summary');
      });
    },
  });
}

// T0+seconds as the seconds of the clock of the account world, exact to 1 ms.
export function clockOf(seconds: number): number {
  return (T0 - WORLD_T0 + Math.round(seconds * 1000)) / 1000;
}

// The clock at T0+seconds.
export function at(w: AccountWorld, seconds: number): void {
  w.at(clockOf(seconds));
}

// A1 at T0.
export async function seedA1(w: AccountWorld): Promise<CandidateAccount> {
  at(w, 0);
  const account = await w.seedAccount(A1);
  expect(account.registrationNo).toBe(PERSON_1.registrationNo);
  return account;
}

// A1 and A2 at T0.
export async function seedBoth(w: AccountWorld): Promise<[CandidateAccount, CandidateAccount]> {
  const a1 = await seedA1(w);
  const a2 = await w.seedAccount(A2);
  expect(a2.registrationNo).toBe(PERSON_2.registrationNo);
  return [a1, a2];
}

// 1 pool for each server of a test file. The server closes it at its stop.
const pools = new WeakMap<AccountWorld['pg'], Kysely<unknown>>();
export function appDb(w: AccountWorld): Kysely<unknown> {
  const made = pools.get(w.pg) ?? w.pg.appDb(CENTRAL);
  pools.set(w.pg, made);
  return made;
}

export function seedContext(action = 'test.seed'): AuditContext {
  return {
    actorId: null,
    actorRole: 'system',
    action,
    objectType: CONTACT_REQUEST_OBJECT_TYPE,
    ip: null,
  };
}

// A new active staff account of the role prb_admin. Gives its ID.
export async function seedStaff(w: AccountWorld): Promise<string> {
  const id = randomUUID();
  await w.central((client) =>
    client.query(
      "insert into public.staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'prb_admin', 'active', '$argon2id$v=19$m=19456,t=2,p=1$AAAA$AAAA', false, $3, $3)",
      [id, `${id}@prb.example.test`, w.now()],
    ),
  );
  return id;
}

// A request of a new staff member (or of staffId) at the clock of the world, warned at the same time.
// warn false: as after a stop of the process before the warnings.
export async function openFor(
  w: AccountWorld,
  account: CandidateAccount,
  lost: Lost,
  options: {
    newMobile?: string;
    newEmail?: string;
    replaces?: string;
    warn?: boolean;
    staffId?: string;
  } = {},
): Promise<ContactRequest> {
  const staffId = options.staffId ?? (await seedStaff(w));
  const now = w.now();
  return withAudit(appDb(w), seedContext(), async (trx) => {
    const opened = await openRequest(trx, {
      id: randomUUID(),
      accountId: account.id,
      lost,
      ...(lost === 'email' ? {} : { newMobile: options.newMobile ?? N1 }),
      ...(lost === 'mobile' ? {} : { newEmail: options.newEmail ?? E1 }),
      proofKind: 'madhyamik_admit',
      proofReference: PROOF,
      reason: REASON,
      requestedBy: staffId,
      ...(options.replaces === undefined ? {} : { replaces: options.replaces }),
      dailyLimit: 100,
      now,
    });
    return options.warn === false ? opened : markWarned(trx, opened.id, now);
  });
}

// A summary row of an application of the account in the state (held: an open hold).
export async function seedApplication(
  w: AccountWorld,
  accountId: string,
  state: string,
): Promise<void> {
  await w.pg.guardOff(CENTRAL, async (c) => {
    await c.query('delete from public.candidate_summary where candidate_id = $1', [accountId]);
    await c.query(
      "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ('kpsi26', 1, $1, 'KPSI26A0000001', $2, null, null, $3, 1, false)",
      [accountId, state, w.now()],
    );
  });
}

// An active link of the 2 accounts, as a confirmed entry of the duplicate queue makes it.
export async function seedLink(w: AccountWorld, one: string, two: string): Promise<void> {
  const staffId = await seedStaff(w);
  const [a, b] = [one, two].sort();
  const entryId = randomUUID();
  await w.pg.guardOff(CENTRAL, async (c) => {
    await c.query(
      "insert into public.duplicate_entry (id, account_a, account_b, score, match_fields, status, detected_at, decided_at, decided_by, decision_reason) values ($1, $2, $3, 90, '[]'::jsonb, 'duplicate', $4, $4, $5, 'Same person')",
      [entryId, a, b, w.now(), staffId],
    );
    await c.query(
      'insert into public.candidate_link (id, account_a, account_b, entry_id, linked_at, linked_by) values ($1, $2, $3, $4, $5, $6)',
      [randomUUID(), a, b, entryId, w.now(), staffId],
    );
  });
}

// The stored state of the request.
export async function requestState(
  w: AccountWorld,
  id: string,
): Promise<{ state: string; endReason: string | null }> {
  return w.central(async (client) => {
    const result = await client.query<{ state: string; end_reason: string | null }>(
      'select state, end_reason from public.contact_request where id = $1',
      [id],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no request');
    return { state: row.state, endReason: row.end_reason };
  });
}

// The stored contact values of the account and its updated_at.
export async function contactOf(
  w: AccountWorld,
  id: string,
): Promise<{ mobile: string; email: string; updatedAt: Date }> {
  return w.central(async (client) => {
    const result = await client.query<{ mobile: string; email: string; updated_at: Date }>(
      'select mobile, email, updated_at from public.candidate_account where id = $1',
      [id],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no account');
    return { mobile: row.mobile, email: row.email, updatedAt: row.updated_at };
  });
}

// All rows of the accounts and of the requests: 2 equal results mean that nothing changed.
export async function tables(w: AccountWorld): Promise<{ accounts: Row[]; requests: Row[] }> {
  return w.central(async (client) => {
    const accounts = await client.query<Row>('select * from public.candidate_account order by id');
    const requests = await client.query<Row>('select * from public.contact_request order by id');
    return { accounts: accounts.rows, requests: requests.rows };
  });
}

export function postCodes(
  c: ApiApp,
  person: Person,
  options: { ip?: string; botCheck?: unknown } = {},
): Promise<request.Response> {
  return c.send('post', CODES, {
    body: {
      ...person,
      ...(options.botCheck === undefined ? {} : { botCheck: options.botCheck }),
    },
    ...(options.ip === undefined ? {} : { ip: options.ip }),
  });
}

export interface CodePair {
  mobileCode: string;
  emailCode: string;
}

export function postComplete(
  c: ApiApp,
  person: Person,
  pair: CodePair,
  options: { ip?: string } = {},
): Promise<request.Response> {
  // Only the 2 codes: the body is strict, and SentCodes also has the recipients.
  const { mobileCode, emailCode } = pair;
  return c.send('post', COMPLETE, { body: { ...person, mobileCode, emailCode }, ...options });
}

// The refusal of a complete: the same for each cause.
export function expectInvalid(res: request.Response): void {
  expectError(res, 422, 'otp_invalid');
  expect(res.headers['set-cookie']).toBeUndefined();
}

// The code jobs of the contact requests, the oldest first.
export async function codeJobs(w: AccountWorld): Promise<JobPayload[]> {
  return (await w.jobPayloads())
    .filter((job) => CODE_TEMPLATES.includes(job.templateCode))
    .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

// The jobs that are not code jobs.
export async function otherJobs(w: AccountWorld): Promise<JobPayload[]> {
  return (await w.jobPayloads()).filter((job) => !CODE_TEMPLATES.includes(job.templateCode));
}

// No new code job came: the count stays `count`.
export async function expectNoNewCodes(w: AccountWorld, count = 0): Promise<void> {
  await pause(NO_JOB_MS);
  expect(await codeJobs(w)).toHaveLength(count);
}

function codeOf(job: JobPayload | undefined): string {
  const code = job?.variables.code;
  if (code === undefined) throw new Error('no code in the job');
  expect(code).toMatch(/^[0-9]{6}$/);
  return code;
}

export interface SentCodes extends CodePair {
  mobile: string; // the recipient of the SMS code
  email: string; // the recipient of the e-mail code
}

// The codes request, and the 2 code jobs that it made (the jobs come after the answer).
export async function sendCodes(
  w: AccountWorld,
  c: ApiApp,
  person: Person,
  options: { ip?: string } = {},
): Promise<SentCodes> {
  // The new jobs are the jobs that were not there before: 2 sets can have the same time.
  const before = new Set((await codeJobs(w)).map((job) => JSON.stringify(job)));
  const added = async (): Promise<JobPayload[]> =>
    (await codeJobs(w)).filter((job) => !before.has(JSON.stringify(job)));
  const res = await postCodes(c, person, options);
  expect(res.status, res.text).toBe(202);
  const end = Date.now() + WAIT_LIMIT_MS;
  let jobs = await added();
  while (jobs.length < 2) {
    if (Date.now() > end) throw new Error('no code jobs');
    await pause(WAIT_STEP_MS);
    jobs = await added();
  }
  expect(jobs).toHaveLength(2);
  const sms = jobs.find((job) => job.channel === 'sms');
  const email = jobs.find((job) => job.channel === 'email');
  return {
    mobileCode: codeOf(sms),
    emailCode: codeOf(email),
    mobile: sms?.recipient ?? '',
    email: email?.recipient ?? '',
  };
}

// Another code of 6 digits.
export function wrongOf(code: string): string {
  return code === '000000' ? '111111' : '000000';
}

// The Redis key of the code set of a request.
export function pairKeyOf(w: AccountWorld, requestId: string): string {
  const hash = createHmac('sha256', w.env.OTP_HMAC_KEY ?? '')
    .update(`cr-key:${requestId}`)
    .digest('hex');
  return `cr:pair:${hash}`;
}
