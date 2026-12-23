// The registration, step 3 (R1-06, owner decision 3): the complete makes the account with the
// registration number, the session, the audit rows and the 2 notices. The draft goes away only when
// the account exists. A refused password keeps the draft. A taken e-mail address at the complete
// keeps the draft without the address. A taken mobile number ends the draft.
import { createHmac } from 'node:crypto';
import { verifyPassword } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { UUID_V4, expectNotInText } from './helpers.js';
import {
  ACCOUNT,
  IPA,
  P1,
  P2,
  SESSION,
  T0,
  eventsOf,
  expectError,
  expectNoSecret,
  randomToken,
  sessionCookiesOf,
  sessionTokenOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  SESSION_COOKIE,
} from './account-world.js';
import {
  REGISTERED_DLT_ID,
  REG_EMAIL,
  accountCount,
  accountRows,
  completeDraft,
  draftKeys,
  draftOf,
  emailStep,
  readyDraft,
  registeredNotices,
  startDraft,
  withoutRequestId,
} from './registration-helpers.js';

const world = useAccountWorld();

const REDACTED_CHANGED = { redacted: true, changed: true };
const REGISTRATION_NUMBER_26 = /^WBPRB26R[0-9]{7}$/;
// The texts of a database error that no answer may show.
const DATABASE_TEXTS = ['23505', 'duplicate key', 'candidate_account', '_key'];
// 2026-12-31T18:29:59Z, in seconds after T0: the last second of 2026 in IST.
const LAST_SECOND_2026_IST = (Date.parse('2026-12-31T18:29:59Z') - T0) / 1000;

function emailOf(app: ApiApp, body: Record<string, unknown>): Promise<request.Response> {
  return app.send('post', REG_EMAIL, { body });
}

// The highest id of notification_log (the rows of earlier tests of the file stay).
async function lastLogId(w: AccountWorld): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from notification_log',
    );
    return result.rows[0]?.id ?? '0';
  });
}

// The notification_log rows after the id.
async function logRowsAfter(
  w: AccountWorld,
  id: string,
): Promise<{ template_code: string; status: string; channel: string }[]> {
  return w.central(async (c) => {
    const result = await c.query<{ template_code: string; status: string; channel: string }>(
      'select template_code, status, channel from notification_log where id > $1::bigint order by id',
      [id],
    );
    return result.rows;
  });
}

function expectNoDatabaseText(answers: readonly request.Response[]): void {
  for (const res of answers) {
    for (const text of DATABASE_TEXTS) expectNotInText(res.text, text);
  }
}

describe('the registration complete', () => {
  it('TC-R1-06-17 the complete makes the account, the session and the audit rows', async () => {
    const w = world();
    const c = await w.c();
    const r = await readyDraft(w, c, { email: 'ananya@example.test' });
    expect(await draftOf(w, r)).toMatchObject({ email: 'ananya@example.test' });
    const before = await w.auditCounts();

    w.at(120);
    const res = await completeDraft(c, r, P1, { ip: IPA });
    expect(res.status).toBe(201);
    expect(res.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    const token = sessionTokenOf(res);
    expect(sessionCookiesOf(res)).toHaveLength(1);

    // 1 account with the values of the draft and an Argon2id hash.
    const rows = await accountRows(w);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) throw new Error('no account');
    expect(row).toMatchObject({
      registrationNo: 'WBPRB26R0000001',
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500003',
      email: 'ananya@example.test',
    });
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(row.passwordHash, P1)).toBe(true);

    // The claim removed the draft.
    expect(await draftKeys(w)).toEqual([]);

    // 1 audit_event and 1 audit_change.
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('account.register');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'account.register',
      actor_role: 'anonymous',
      actor_id: null,
      object_type: 'candidate_account',
      object_id: row.id,
      ip: '203.0.113.7',
      device: 'prb-test/1.0',
      request_id: res.headers['x-request-id'],
      old_value: null,
    });
    expect(events[0]?.request_id).toMatch(UUID_V4);
    expect(events[0]?.new_value).toStrictEqual({
      registrationNumber: 'WBPRB26R0000001',
      mobile: '9876500003',
      email: 'ananya@example.test',
    });
    const changes = await w.auditChanges('candidate_account');
    expect(changes).toHaveLength(1);
    const change = changes[0] as { operation: string; new_row: Record<string, unknown> };
    expect(change.operation).toBe('INSERT');
    expect(change.new_row.password_hash).toEqual(REDACTED_CHANGED);
    expectNoSecret(JSON.stringify([...events, ...changes]), [
      P1,
      '$argon2id$',
      row.passwordHash,
      r,
      token,
    ]);

    // The session works.
    const account = await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${token}` });
    expect(account.status).toBe(200);
    expect(account.body).toStrictEqual({
      registrationNumber: 'WBPRB26R0000001',
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500003',
      email: 'ananya@example.test',
    });

    const lines = eventsOf(c, 'registration_completed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: row.id,
      ip: IPA,
      requestId: res.headers['x-request-id'],
    });
    expectNoSecret(c.logs.text, [
      P1,
      '$argon2id$',
      r,
      token,
      '9876500003',
      'ananya@example.test',
      'ANANYA MONDAL',
      '2003-08-14',
    ]);
  });

  it('TC-R1-06-18 a draft without the e-mail step cannot complete, and a draft ends at 1800 s', async () => {
    const w = world();
    const c = await w.c();
    // S is T0. R has no e-mail step; R3 has the e-mail step.
    const r = await startDraft(w, c);
    const r3 = await readyDraft(w, c, { mobile: '9876500004' });
    const draft = await draftOf(w, r);
    expect(draft?.email).toBeUndefined();

    w.at(60);
    expectError(await completeDraft(c, r, P1), 422, 'registration_incomplete');
    expect(await accountCount(w)).toBe(0);
    expect(await draftOf(w, r)).toStrictEqual(draft);

    await emailStep(w, c, r, 'm9876500003@example.test');
    w.at(1799);
    const done = await completeDraft(c, r, P1);
    expect(done.status).toBe(201);
    expect(await accountCount(w)).toBe(1);

    w.at(1800);
    expectError(await completeDraft(c, r3, P2), 422, 'registration_expired');
    expect(await accountCount(w)).toBe(1);
  });

  it('TC-R1-06-19 a second complete of the same draft is refused', async () => {
    const w = world();
    const c = await w.c();
    const r = await readyDraft(w, c);

    const first = await completeDraft(c, r, P1);
    expect(first.status).toBe(201);
    expect(first.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    const second = await completeDraft(c, r, P1);
    expectError(second, 422, 'registration_expired');
    expect(sessionCookiesOf(second)).toEqual([]);

    expect(await accountCount(w)).toBe(1);
    expect(await w.auditEvents('account.register')).toHaveLength(1);
    await w.idle();
    const notices = registeredNotices(w);
    expect(notices.sms).toHaveLength(1);
    expect(notices.email).toHaveLength(1);
  });

  it('TC-R1-06-20 2 completes of 1 draft at the same time make 1 account', async () => {
    const w = world();
    const c = await w.c();
    const r = await readyDraft(w, c);

    const answers = await Promise.all([completeDraft(c, r, P1), completeDraft(c, r, P2)]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 422]);
    const refused = answers.find((res) => res.status === 422);
    if (refused === undefined) throw new Error('no 422 answer');
    expectError(refused, 422, 'registration_expired');
    const winner = answers[0].status === 201 ? P1 : P2;
    const loser = winner === P1 ? P2 : P1;

    const rows = await accountRows(w);
    expect(rows).toHaveLength(1);
    const hash = rows[0]?.passwordHash ?? '';
    expect(await verifyPassword(hash, winner)).toBe(true);
    expect(await verifyPassword(hash, loser)).toBe(false);
    expect(await w.auditEvents('account.register')).toHaveLength(1);
    expect(await draftKeys(w)).toEqual([]);
  });

  it('TC-R1-06-21 2 drafts of 1 mobile number at the same time make 1 account', async () => {
    const w = world();
    const c = await w.c();
    // 2 OTP rounds for 9876500003: at T0 and at T0+60 (the cooldown).
    const r1 = await readyDraft(w, c, { email: 'a@example.test' });
    w.at(60);
    const r2 = await readyDraft(w, c, { email: 'b@example.test' });

    const answers = await Promise.all([completeDraft(c, r1, P1), completeDraft(c, r2, P2)]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
    const refused = answers.find((res) => res.status === 409);
    if (refused === undefined) throw new Error('no 409 answer');
    expectError(refused, 409, 'account_exists');
    expect(sessionCookiesOf(refused)).toEqual([]);

    const rows = await accountRows(w);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.mobile).toBe('9876500003');
    expect(await w.auditEvents('account.register')).toHaveLength(1);
    expectNoDatabaseText(answers.filter((res) => res.status !== 201));
    // A taken mobile number ends the draft: no draft stays.
    expect(await draftKeys(w)).toEqual([]);
    expectNoSecret(c.logs.text, [P1, P2, r1, r2, '9876500003', 'a@example.test']);
  });

  it('TC-R1-06-23 the registration number: 20 at the same time, the IST year, the end of the sequence', async () => {
    const w = world();
    const c = await w.c();
    const mobileOf = (index: number): string => `98765100${String(index).padStart(2, '0')}`;
    // The drafts of (a) and of (c) at T0.
    const drafts: string[] = [];
    for (let index = 0; index < 20; index += 1) {
      drafts.push(await readyDraft(w, c, { mobile: mobileOf(index) }));
    }
    const c1 = await readyDraft(w, c, { mobile: mobileOf(22) });
    const c2 = await readyDraft(w, c, { mobile: mobileOf(23) });

    // (a) 20 at the same time.
    const answers = await Promise.all(drafts.map((r) => completeDraft(c, r, P1)));
    expect(answers.map((res) => res.status)).toEqual(Array.from({ length: 20 }, () => 201));
    const numbers = answers.map(
      (res) => (res.body as { registrationNumber: string }).registrationNumber,
    );
    expect(new Set(numbers).size).toBe(20);
    for (const number of numbers) expect(number).toMatch(REGISTRATION_NUMBER_26);

    // (b) the last second of 2026 in IST and the first second of 2027 in IST.
    w.at(LAST_SECOND_2026_IST - 60);
    const b1 = await readyDraft(w, c, { mobile: mobileOf(20) });
    const b2 = await readyDraft(w, c, { mobile: mobileOf(21) });
    w.at(LAST_SECOND_2026_IST);
    const last = await completeDraft(c, b1, P1);
    expect(last.status).toBe(201);
    expect((last.body as { registrationNumber: string }).registrationNumber).toMatch(
      /^WBPRB26R[0-9]{7}$/,
    );
    w.at(LAST_SECOND_2026_IST + 1);
    const first = await completeDraft(c, b2, P1);
    expect(first.status).toBe(201);
    expect((first.body as { registrationNumber: string }).registrationNumber).toMatch(
      /^WBPRB27R[0-9]{7}$/,
    );

    // (c) the end of the sequence, in 2026 again (the drafts of T0 have not ended).
    w.at(120);
    await w.central((client) =>
      client.query("select setval('candidate_registration_no_seq', 9999998)"),
    );
    const end = await completeDraft(c, c1, P1);
    expect(end.status).toBe(201);
    expect(end.body).toStrictEqual({ registrationNumber: 'WBPRB26R9999999' });

    const draft = await draftOf(w, c2);
    const accounts = await accountCount(w);
    const counts = await w.auditCounts();
    const failedBefore = eventsOf(c, 'registration_failed').length;
    const over = await completeDraft(c, c2, P1);
    expectError(over, 500, 'internal_error');
    expect(sessionCookiesOf(over)).toEqual([]);
    expect(await accountCount(w)).toBe(accounts);
    expect(await w.auditCounts()).toEqual(counts);
    // The draft is back, with its end.
    expect(await draftOf(w, c2)).toStrictEqual(draft);

    const failed = eventsOf(c, 'registration_failed');
    expect(failed).toHaveLength(failedBefore + 1);
    const line = failed.at(-1);
    expect(line).toMatchObject({ errorCode: '2200H', requestId: over.headers['x-request-id'] });
    expectNoSecret(JSON.stringify(line), [
      'ANANYA MONDAL',
      mobileOf(23),
      `m${mobileOf(23)}@example.test`,
      '2003-08-14',
    ]);
    expectNoSecret(c.logs.text, [P1, c2, mobileOf(23), `m${mobileOf(23)}@example.test`]);
  }, 180_000);

  it('TC-R1-06-29 the registration number goes to the mobile number and the e-mail address', async () => {
    const w = world();
    const c = await w.c();
    const r = await readyDraft(w, c, { email: 'ananya@example.test' });
    await w.idle();
    const lastId = await lastLogId(w);

    w.at(120);
    const res = await completeDraft(c, r, P1);
    expect(res.status).toBe(201);
    expect(res.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    await w.idle();

    const notices = registeredNotices(w);
    expect(notices.sms).toHaveLength(1);
    expect(notices.sms[0]?.to).toBe('+919876500003');
    expect(notices.sms[0]?.dltTemplateId).toBe(REGISTERED_DLT_ID);
    expect(notices.sms[0]?.text).toContain('WBPRB26R0000001');
    expect(notices.email).toHaveLength(1);
    expect(notices.email[0]?.to).toBe('ananya@example.test');
    expect(notices.email[0]?.text).toContain('WBPRB26R0000001');

    const logRows = await logRowsAfter(w, lastId);
    expect(logRows).toEqual([
      expect.objectContaining({ status: 'sent' }),
      expect.objectContaining({ status: 'sent' }),
    ]);
    expect(logRows.map((row) => row.template_code).sort()).toEqual([
      'account_registered_email',
      'account_registered_sms',
    ]);

    const payloads = await w.jobPayloads();
    const registered = payloads.filter((p) => p.templateCode.startsWith('account_registered_'));
    expect(registered).toHaveLength(2);
    for (const payload of registered) {
      expect(payload.purpose).toBe('account_registered');
      expect(payload.variables).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    }
    expectNoSecret(JSON.stringify([w.fs.sent, w.fe.sent, payloads]), [P1, r]);
  });

  it('TC-R1-06-109 (Redis error) after the commit the notices still go, and the error gives 500 with changeCommitted', async () => {
    const w = world();
    await w.startW();
    const c = await w.c();
    const r = await readyDraft(w, c, { email: 'ananya@example.test' });
    await w.idle();

    // Just before the session is made, the session set of the new account becomes a text: the
    // session store fails (WRONGTYPE) after the account is committed.
    const sessions = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false }).sessions;
    const create = sessions.create.bind(sessions);
    sessions.create = async (...args: Parameters<typeof create>) => {
      const [accountId] = args;
      const set = `sess:acct:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
        .update(`account:${accountId}`)
        .digest('hex')}`;
      await w.redis.set(set, 'broken');
      return create(...args);
    };

    w.at(120);
    const res = await completeDraft(c, r, P1);
    expectError(res, 500, 'internal_error');
    expect(sessionCookiesOf(res)).toEqual([]);
    expectNoSecret(res.text, ['WBPRB26R0000001']);

    // The account exists, with its audit row.
    expect(await accountCount(w)).toBe(1);
    const [row] = await accountRows(w);
    expect(row?.registrationNo).toBe('WBPRB26R0000001');
    expect(await w.auditEvents('account.register')).toHaveLength(1);
    // The 2 notices with the registration number are queued and sent.
    await w.idle();
    const notices = registeredNotices(w);
    expect(notices.sms).toHaveLength(1);
    expect(notices.sms[0]?.text).toContain('WBPRB26R0000001');
    expect(notices.email).toHaveLength(1);
    expect(notices.email[0]?.text).toContain('WBPRB26R0000001');
    // 1 log line registration_failed with changeCommitted, and no secret in the log.
    const failed = eventsOf(c, 'registration_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      changeCommitted: true,
      errorName: 'ReplyError',
      requestId: res.headers['x-request-id'],
    });
    expectNoSecret(c.logs.text, [P1, r, 'WRONGTYPE']);
  });

  it('TC-R1-06-46 a password that breaks a rule keeps the draft', async () => {
    const w = world();
    const c = await w.c();
    const r = await readyDraft(w, c);
    const draft = await draftOf(w, r);

    const refused = await completeDraft(c, r, 'ananyamondal');
    expectError(refused, 422, 'password_personal_data');
    expect(Object.keys(refused.body as object).sort()).toEqual(['error', 'requestId']);
    expect(refused.text).not.toContain('ananyamondal');
    expect(await accountCount(w)).toBe(0);
    expect(await draftOf(w, r)).toStrictEqual(draft);

    const res = await completeDraft(c, r, P1);
    expect(res.status).toBe(201);
    expect(await accountCount(w)).toBe(1);
    expectNoSecret(c.logs.text, ['ananyamondal', P1]);
  });

  it('TC-R1-97-83 the server refuses 9 letters and accepts 10 letters', async () => {
    const w = world();
    const c = await w.c();
    const r = await readyDraft(w, c);
    const refused = await completeDraft(c, r, 'Abcdefgh1');
    expectError(refused, 422, 'password_too_short');
    expect(refused.text).not.toContain('Abcdefgh1');
    expect(await accountCount(w)).toBe(0);
    const res = await completeDraft(c, r, 'Abcdefgh12');
    expect(res.status).toBe(201);
    expect(await accountCount(w)).toBe(1);
    expectNoSecret(c.logs.text, ['Abcdefgh1', 'Abcdefgh12']);
  });

  it('TC-R1-06-47 a password in NFD and in NFC is the same password', async () => {
    const w = world();
    const c = await w.c();
    // The password of the test case, and a second password with U+09CB (BENGALI VOWEL SIGN O):
    // its NFD form has 2 code points (U+09C7 U+09BE), so NFD and NFC are different texts.
    const cases = [
      { mobile: '9876500003', password: 'কাঁথা-সেলাই-২০২৬-নকশা' },
      { mobile: '9876500004', password: 'শোলা-কাঁথা-২০২৬-নকশা' },
    ];
    const second = cases[1]?.password ?? '';
    expect(second.normalize('NFD')).not.toBe(second.normalize('NFC'));

    for (const { mobile, password } of cases) {
      const r = await readyDraft(w, c, { mobile });
      const res = await completeDraft(c, r, password.normalize('NFD'));
      expect(res.status).toBe(201);
      for (const form of ['NFC', 'NFD'] as const) {
        const login = await c.send('post', SESSION, {
          body: { login: mobile, password: password.normalize(form) },
        });
        expect(login.status).toBe(200);
      }
    }
  });

  it('TC-R1-06-100 a taken e-mail address gives 409 only after its OTP', async () => {
    const w = world();
    // A2 is WBPRB26R0000002, as in the conventions.
    await w.seedA1();
    const a2 = await w.seedA2();
    expect(a2.registrationNo).toBe('WBPRB26R0000002');
    const c = await w.c();
    const r2 = await startDraft(w, c);
    const draft = await draftOf(w, r2);
    expect(draft?.email).toBeUndefined();
    const tf = randomToken();
    const ta = await w.tok('registration', 'email', 'rahaman@example.test', { direct: true });
    w.at(60);
    const tb = await w.tok('registration', 'email', 'RAHAMAN@Example.test', { direct: true });
    const tc = await w.tok('registration', 'email', 'rahaman.sk@example.test', { direct: true });
    const a2Row = (await accountRows(w)).find((row) => row.id === a2.id);
    const before = await w.auditCounts();
    const answers: request.Response[] = [];

    // (a) a token of the form, but no token: the same body as for an address with no account.
    const a = await emailOf(c, {
      registrationId: r2,
      email: 'rahaman@example.test',
      verificationToken: tf,
    });
    expectError(a, 422, 'verification_invalid');
    const free = await emailOf(c, {
      registrationId: r2,
      email: 'free@example.test',
      verificationToken: randomToken(),
    });
    expectError(free, 422, 'verification_invalid');
    expect(withoutRequestId(a)).toBe(withoutRequestId(free));
    answers.push(a);

    // (b) and (c): 409, the token is consumed, the draft keeps no e-mail address.
    for (const [email, token] of [
      ['rahaman@example.test', ta],
      [' RAHAMAN@Example.test', tb],
    ] as const) {
      const res = await emailOf(c, { registrationId: r2, email, verificationToken: token });
      expectError(res, 409, 'account_exists');
      const consumed = await w.otpService().consumeVerification({
        purpose: 'registration',
        channel: 'email',
        recipient: 'rahaman@example.test',
        token,
      });
      expect(consumed).toBe(false);
      expect(await draftOf(w, r2)).toStrictEqual(draft);
      answers.push(res);
    }

    // (d) the draft has no e-mail address.
    const d = await completeDraft(c, r2, P1);
    expectError(d, 422, 'registration_incomplete');
    answers.push(d);
    // (e) another address.
    const e = await emailOf(c, {
      registrationId: r2,
      email: 'rahaman.sk@example.test',
      verificationToken: tc,
    });
    expect(e.status).toBe(204);
    answers.push(e);
    expect(await w.auditCounts()).toEqual(before);

    // (f) the complete.
    const f = await completeDraft(c, r2, P1);
    expect(f.status).toBe(201);
    answers.push(f);
    const rows = await accountRows(w);
    expect(rows.find((row) => row.mobile === '9876500003')?.email).toBe('rahaman.sk@example.test');
    expect(rows.find((row) => row.id === a2.id)).toStrictEqual(a2Row);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    expect(await w.auditEvents('account.register')).toHaveLength(1);

    for (const res of answers) {
      expect(res.text).not.toContain('SK. RAHAMAN');
      expect(res.text).not.toContain('WBPRB26R0000002');
    }
    expectNoSecret(c.logs.text, [tf, ta, tb, tc, r2, 'rahaman@example.test', P1]);
  });

  it('TC-R1-06-101 2 registrations with 1 e-mail address at the same time make 1 account', async () => {
    const w = world();
    const c = await w.c();
    const r1 = await readyDraft(w, c, { email: 'same@example.test' });
    // The OTP of the same address after the cooldown.
    w.at(60);
    const r2 = await readyDraft(w, c, { mobile: '9876500004', email: 'Same@Example.TEST' });
    const drafts = new Map([
      [r1, await draftOf(w, r1)],
      [r2, await draftOf(w, r2)],
    ]);
    expect(drafts.get(r2)?.email).toBe('same@example.test');
    const before = await w.auditCounts();

    const ids = [r1, r2];
    const answers = await Promise.all([completeDraft(c, r1, P1), completeDraft(c, r2, P2)]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
    const index = answers.findIndex((res) => res.status === 409);
    const refused = answers[index];
    const loser = ids[index];
    if (refused === undefined || loser === undefined) throw new Error('no 409 answer');
    expectError(refused, 409, 'account_exists');
    expect(sessionCookiesOf(refused)).toEqual([]);

    const rows = await accountRows(w);
    expect(rows.filter((row) => row.email === 'same@example.test')).toHaveLength(1);
    expect(rows).toHaveLength(1);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    expect(await w.auditEvents('account.register')).toHaveLength(1);
    const changes = await w.auditChanges('candidate_account');
    expect(changes.map((row) => row.operation)).toEqual(['INSERT']);
    expectNoDatabaseText([refused]);

    // The draft of the 409 answer is back without the e-mail address, with its old end.
    const old = drafts.get(loser);
    if (old === undefined) throw new Error('no draft');
    expect(await draftOf(w, loser)).toStrictEqual({
      name: old.name,
      dateOfBirth: old.dateOfBirth,
      mobile: old.mobile,
      expiresAt: old.expiresAt,
    });
    expect(await draftKeys(w)).toHaveLength(1);

    // A new e-mail step and a complete.
    w.at(120);
    await emailStep(w, c, loser, 'other@example.test');
    const again = await completeDraft(c, loser, P1);
    expect(again.status).toBe(201);
    expect((await accountRows(w)).map((row) => row.email).sort()).toEqual([
      'other@example.test',
      'same@example.test',
    ]);
  });
});
