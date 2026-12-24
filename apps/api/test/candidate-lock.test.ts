// The staff lock of a candidate account in the admin group (R1-116, rules 1, 2 and 8; central
// migration 0036): only a super admin with a recent second factor and a reason locks and unlocks, each
// with 1 audit event; the state has the time, the name and the reason of the lock.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ACCOUNT, SESSION, expectNoSecret } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  DAY_SECONDS,
  T0,
  atSeconds,
  closingDrive,
  iso,
  useContactAdminWorld,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import { A1, PERSON_1, PERSON_2 } from './contact-request-world.js';
import { both } from './race-helpers.js';
import {
  IPA,
  code,
  eventsOf,
  expectActor,
  expectError,
  withBlockedAudit,
  type Row,
  type Seeded,
} from './staff-world.js';
import { stepOf } from './staff-totp.js';

const world = useContactAdminWorld();

const LOCKS = '/admin/v1/candidate-locks';
const RENEW = '/admin/v1/session/second-factor/renew';
const LOCK_EVENT = 'account.staff_lock';
const UNLOCK_EVENT = 'account.staff_unlock';
const READ_EVENT = 'account.staff_lock_read';
const REASON = 'Taken over, ticket 7120';
const OTHER_REASON = 'Second report, ticket 7121';
const DONE_REASON = 'Contact values given back';
const NO_ACCOUNT = '00000000-0000-4000-8000-000000000000';

type Kind = 'lock' | 'unlock';

function post(
  m: StaffApiApp,
  cookie: string | undefined,
  id: string,
  kind: Kind,
  body: unknown,
  options: { origin?: string | null } = {},
): Promise<request.Response> {
  return m.send('post', `${LOCKS}/${id}/${kind}`, {
    ...options,
    body,
    ...(cookie === undefined ? {} : { cookie }),
  });
}

const read = (m: StaffApiApp, cookie: string | undefined, id: string): Promise<request.Response> =>
  m.send('get', `${LOCKS}/${id}`, cookie === undefined ? {} : { cookie });

function expectDone(res: request.Response): void {
  expect(res.status, res.text).toBe(204);
  expect(res.text).toBe('');
}

// The account and the count of the audit rows: 2 equal states mean that nothing changed.
async function stateOf(w: ContactAdminWorld, id: string): Promise<unknown> {
  return [await w.accountRow(id), await w.auditCounts()];
}

// The rows of an audit event with its change rows.
async function changesOf(w: ContactAdminWorld, event: Row | undefined): Promise<Row[]> {
  return (await w.auditChanges('candidate_account')).filter((row) => row.txid === event?.txid);
}

const lockOf = (res: request.Response): unknown => (res.body as { lock: unknown }).lock;

describe('the lock and the unlock of a candidate account', () => {
  it('TC-R1-116-08 a super admin locks and unlocks, with the state and 1 audit event each', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    const free = await read(m, cookie, a1.id);
    expect(free.status, free.text).toBe(200);
    expect(free.body).toStrictEqual({
      candidateId: a1.id,
      registrationNo: PERSON_1.registrationNo,
      name: a1.name,
      lock: null,
      closingDrives: [],
    });

    atSeconds(w, 60);
    const locked = await post(m, cookie, a1.id, 'lock', { reason: `  ${REASON} ` });
    expectDone(locked);
    const state = await read(m, cookie, a1.id);
    expect(state.body).toMatchObject({
      lock: { lockedAt: iso(60), lockedByName: seeded.account.name, reason: REASON },
    });
    const [event, ...more] = await w.auditEvents(LOCK_EVENT);
    expect(more).toEqual([]);
    expectActor(event ?? {}, seeded.account, IPA, locked);
    expect(event).toMatchObject({
      object_type: 'candidate_account',
      object_id: a1.id,
      reason: REASON,
      old_value: { locked: false },
      new_value: { locked: true },
      db_user: 'prb_admin',
    });
    expect(await changesOf(w, event)).toHaveLength(1);

    atSeconds(w, 120);
    const unlocked = await post(m, cookie, a1.id, 'unlock', { reason: DONE_REASON });
    expectDone(unlocked);
    expect(lockOf(await read(m, cookie, a1.id))).toBeNull();
    const ends = await w.auditEvents(UNLOCK_EVENT);
    expect(ends).toHaveLength(1);
    expectActor(ends[0] ?? {}, seeded.account, IPA, unlocked);
    expect(ends[0]).toMatchObject({
      object_type: 'candidate_account',
      object_id: a1.id,
      reason: DONE_REASON,
      old_value: { locked: true },
      new_value: { locked: false },
    });
    expect(await w.accountRow(a1.id)).toMatchObject({
      staff_locked_at: null,
      staff_locked_by: null,
      staff_lock_reason: null,
      staff_access_ended_at: new Date(T0 + 120_000),
    });
    // Each read is in the audit log, with no reason and no name.
    const reads = await w.auditEvents(READ_EVENT);
    expect(reads).toHaveLength(3);
    expect(reads[1]).toMatchObject({ object_id: a1.id, new_value: { locked: true } });
    expectNoSecret(JSON.stringify(reads), [REASON, a1.name]);
  });

  it('TC-R1-116-09 no other person reads the state, locks or unlocks', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    await w.candidate('A2');
    const m = await w.admin();
    const c = await w.c();
    const candidate = await w.login(c, PERSON_2.registrationNo, CANDIDATE_PASSWORD);
    const sa1 = await w.signedIn(m, 'SA1');
    const pa1 = await w.signedIn(m, 'PA1');
    const pu1 = await w.signedIn(m, 'PU1');
    const vo1 = await w.sessionOf(m, await w.staff('VO1'));
    const cases: [string, string | undefined, number][] = [
      ['no cookie', undefined, 401],
      ['a candidate', candidate, 401],
      ['VO1', vo1, 401],
      ['PA1', pa1.cookie, 403],
      ['PU1', pu1.cookie, 403],
    ];
    for (const kind of ['lock', 'unlock'] as const) {
      const row = await w.accountRow(a1.id);
      const counts = await w.auditCounts();
      for (const [name, cookie, status] of cases) {
        for (const res of [
          await post(m, cookie, a1.id, kind, { reason: REASON }),
          await read(m, cookie, a1.id),
        ]) {
          expect(res.status, `${name} ${kind}`).toBe(status);
          expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
        }
      }
      const other = await post(
        m,
        sa1.cookie,
        a1.id,
        kind,
        { reason: REASON },
        { origin: 'https://evil.example' },
      );
      expectError(other, 403, 'forbidden');
      expect(await w.accountRow(a1.id)).toEqual(row);
      expect(await w.auditCounts()).toEqual(counts);
      if (kind === 'lock') expectDone(await post(m, sa1.cookie, a1.id, 'lock', { reason: REASON }));
    }
  });

  it('TC-R1-116-10 the second factor is of the last 5 minutes', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    atSeconds(w, 299.999);
    expectDone(await post(m, cookie, a1.id, 'lock', { reason: REASON }));
    atSeconds(w, 300);
    const before = await stateOf(w, a1.id);
    const unlock = () => post(m, cookie, a1.id, 'unlock', { reason: DONE_REASON });
    expectError(await unlock(), 403, 'second_factor_required');
    expect(await stateOf(w, a1.id)).toEqual(before);
    const secret = seeded.totpSecret ?? '';
    const renewed = await m.send('post', RENEW, {
      cookie,
      body: { code: code(secret, stepOf(w.now().getTime())) },
    });
    expect(renewed.status, renewed.text).toBe(204);
    expectDone(await unlock());
  });

  it('TC-R1-116-11 the reason has 1 to 1000 characters and the body has no other key', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    const bad = [
      {},
      { reason: '' },
      { reason: '   ' },
      { reason: 'x'.repeat(1001) },
      { reason: 7 },
      { reason: REASON, lockedBy: NO_ACCOUNT },
    ];
    const good = ['x', 'y'.repeat(1000), 'হারানো ফোন'.normalize('NFC'), '<b>x</b>'];
    for (const kind of ['lock', 'unlock'] as const) {
      const before = await stateOf(w, a1.id);
      for (const body of bad) {
        expectError(await post(m, cookie, a1.id, kind, body), 400, 'bad_request');
      }
      expect(await stateOf(w, a1.id)).toEqual(before);
      if (kind === 'lock') expectDone(await post(m, cookie, a1.id, 'lock', { reason: REASON }));
    }
    expectDone(await post(m, cookie, a1.id, 'unlock', { reason: REASON }));
    for (const reason of good) {
      expectDone(await post(m, cookie, a1.id, 'lock', { reason }));
      expect(lockOf(await read(m, cookie, a1.id))).toMatchObject({ reason });
      expectDone(await post(m, cookie, a1.id, 'unlock', { reason }));
    }
    for (const action of [LOCK_EVENT, UNLOCK_EVENT]) {
      const events = await w.auditEvents(action);
      expect(events.slice(1).map((event) => event.reason)).toEqual(good);
    }
  });

  it('TC-R1-116-12 the ID: no account, a bad form, and capital letters', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    const counts = await w.auditCounts();
    const body = { reason: REASON };
    for (const kind of ['lock', 'unlock'] as const) {
      expectError(await post(m, cookie, NO_ACCOUNT, kind, body), 404, 'candidate_not_found');
      const bad = encodeURIComponent("' or 1=1--");
      expectError(await post(m, cookie, bad, kind, body), 400, 'bad_request');
    }
    expectError(await read(m, cookie, NO_ACCOUNT), 404, 'candidate_not_found');
    expect(await w.auditCounts()).toEqual(counts);
    expectDone(await post(m, cookie, a1.id.toUpperCase(), 'lock', body));
    expect((await w.auditEvents(LOCK_EVENT))[0]?.object_id).toBe(a1.id);
    expect(eventsOf(m, 'candidate_staff_locked')[0]).toMatchObject({
      candidateId: a1.id,
      staffId: seeded.account.id,
    });
    expect(((await read(m, cookie, a1.id.toUpperCase())).body as Row).candidateId).toBe(a1.id);
    expect((await m.send('get', `${LOCKS}/${a1.id}?x=1`, { cookie })).status).toBe(400);
  });

  it('TC-R1-116-13 a repeated lock and an unlock with no lock change nothing', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const sa1 = await w.signedIn(m, 'SA1');
    const sa2 = await w.signedIn(m, 'SA2');
    const free = await stateOf(w, a1.id);
    const unlock = await post(m, sa1.cookie, a1.id, 'unlock', { reason: DONE_REASON });
    expectError(unlock, 409, 'not_locked');
    expect(await stateOf(w, a1.id)).toEqual(free);
    expectDone(await post(m, sa1.cookie, a1.id, 'lock', { reason: REASON }));
    const locked = await stateOf(w, a1.id);
    atSeconds(w, 30);
    const again = await post(m, sa2.cookie, a1.id, 'lock', { reason: OTHER_REASON });
    expectError(again, 409, 'already_locked');
    expect(await stateOf(w, a1.id)).toEqual(locked);
  });

  it('TC-R1-116-14 of 2 requests at the same time, exactly 1 wins', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const people: [Seeded, string, string][] = [];
    for (const [name, reason] of [
      ['SA1', REASON],
      ['SA2', OTHER_REASON],
    ] as const) {
      const { seeded, cookie } = await w.signedIn(m, name);
      people.push([seeded, cookie, reason]);
    }
    const [one, two] = people;
    if (one === undefined || two === undefined) throw new Error('no staff');
    for (let run = 1; run <= 20; run += 1) {
      for (const kind of ['lock', 'unlock'] as const) {
        const answers = await both(
          () => post(m, one[1], a1.id, kind, { reason: one[2] }),
          () => post(m, two[1], a1.id, kind, { reason: two[2] }),
        );
        expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
        if (kind === 'unlock') continue;
        const [seeded, , reason] = answers[0].status === 204 ? one : two;
        expect(lockOf(await read(m, one[1], a1.id))).toMatchObject({
          lockedByName: seeded.account.name,
          reason,
        });
      }
      expect(await w.auditEvents(LOCK_EVENT)).toHaveLength(run);
      expect(await w.auditEvents(UNLOCK_EVENT)).toHaveLength(run);
    }
  });

  it('TC-R1-116-15 no lock and no unlock without the audit event', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    const c = await w.c();
    const session = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    let before = await stateOf(w, a1.id);
    const refused = await withBlockedAudit(w, LOCK_EVENT, () =>
      post(m, cookie, a1.id, 'lock', { reason: REASON }),
    );
    expectError(refused, 500, 'internal_error');
    expect(await stateOf(w, a1.id)).toEqual(before);
    expect((await c.send('get', ACCOUNT, { cookie: session })).status).toBe(200);

    expectDone(await post(m, cookie, a1.id, 'lock', { reason: REASON }));
    before = await stateOf(w, a1.id);
    const kept = await withBlockedAudit(w, UNLOCK_EVENT, () =>
      post(m, cookie, a1.id, 'unlock', { reason: DONE_REASON }),
    );
    expectError(kept, 500, 'internal_error');
    expect(await stateOf(w, a1.id)).toEqual(before);
    expect(eventsOf(m, 'candidate_lock_error')).toHaveLength(2);
    expectNoSecret(m.logs.text, [REASON, DONE_REASON, a1.name, 'audit blocked']);
  });

  it('TC-R1-116-42 no message goes to the candidate', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    await w.startW(); // the worker sends each job of the queue
    const logRows = (): Promise<number | null> =>
      w.central(
        async (client) => (await client.query('select from public.notification_log')).rowCount,
      );
    const jobs = await w.jobPayloads();
    const rows = await logRows();
    expectDone(await post(m, cookie, a1.id, 'lock', { reason: REASON }));
    expectDone(await post(m, cookie, a1.id, 'unlock', { reason: DONE_REASON }));
    expect(await w.jobPayloads()).toEqual(jobs);
    expect(await logRows()).toBe(rows);
    expect(w.fs.sent).toEqual([]);
    expect(w.fe.sent).toEqual([]);
  });
});

describe('the warning of the drives that close soon', () => {
  it('TC-R1-116-46 (route) each open drive that ends in 72 hours is in the state, also with no draft', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    await closingDrive(w, 't_soon', '2026-12-31T11:59:59+05:30');
    await closingDrive(w, 't_later', '2026-12-31T12:00:00+05:30');
    const res = await read(m, cookie, a1.id);
    const { closingDrives } = res.body as { closingDrives: Row[] };
    expect(closingDrives).toHaveLength(1);
    expect(closingDrives[0]).toMatchObject({
      driveCode: 't_soon',
      closesAt: iso(3 * DAY_SECONDS - 1),
    });
    expect(typeof closingDrives[0]?.name).toBe('string');
  });
});

describe('the logs of the staff lock', () => {
  it('TC-R1-116-16 no line and no URL has the reason, a contact value, a name, a password or a token', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    const c = await w.c();
    const session = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    expectError(
      await post(m, cookie, a1.id, 'unlock', { reason: OTHER_REASON }),
      409,
      'not_locked',
    );
    expectDone(await post(m, cookie, a1.id, 'lock', { reason: REASON }));
    expectError(await post(m, cookie, a1.id, 'lock', { reason: REASON }), 409, 'already_locked');
    expect((await read(m, cookie, a1.id)).status).toBe(200);
    for (const password of [CANDIDATE_PASSWORD, 'Wrong-password-1']) {
      await c.send('post', SESSION, { body: { login: A1.mobile, password } });
    }
    await c.send('get', ACCOUNT, { cookie: session });
    expectDone(await post(m, cookie, a1.id, 'unlock', { reason: DONE_REASON }));
    const tokenOf = (text: string): string => text.split('=')[1] ?? '';
    expectNoSecret(m.logs.text + c.logs.text, [
      REASON,
      OTHER_REASON,
      DONE_REASON,
      a1.name,
      A1.mobile,
      A1.email,
      CANDIDATE_PASSWORD,
      'Wrong-password-1',
      tokenOf(cookie),
      tokenOf(session),
    ]);
    expect(eventsOf(m, 'candidate_staff_locked')).toHaveLength(1);
    expect(eventsOf(m, 'candidate_staff_unlocked')).toHaveLength(1);
    expect(eventsOf(c, 'login_staff_locked')).toHaveLength(1);
  });
});
