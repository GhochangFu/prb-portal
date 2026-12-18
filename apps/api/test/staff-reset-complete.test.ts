// The complete of the staff password reset (R1-45): POST /admin/v1/password-reset/complete and
// the steps after the reset. The reset gives no session and never skips the 2FA (Review Focus); it
// ends all sessions and all trusts of the account, clears the login limit (1 staff.login_unlock row
// when a delay or a lock was active) and keeps the second-factor lock. No secret goes to a log
// line, an audit row, a metric, Redis or an answer. Real PostgreSQL and Redis (the staff world).
import { createOtpService, type EnqueueInput } from '@prb/notify';
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { testPassword } from '@prb/testing';
import type request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { routesOf } from './helpers.js';
import { IPC, ipn, step1Of, wrongCodes } from './login-lock-staff-world.js';
import { jar, lockStaff, staffSignIn, step1On, step2On } from './login-trust-staff-world.js';
import {
  N1,
  N2,
  RC,
  RESET_OTP,
  RQ,
  RV,
  clearResetKeys,
  codeOf,
  expectAcc,
  resetApp,
  resetTo,
  seedReset,
  tokenFor,
} from './staff-reset-world.js';
import {
  IPA,
  IPB,
  ME,
  PENDING_COOKIE,
  Q1,
  Q2,
  Q3,
  Q4,
  Q5,
  Q6,
  Q7,
  Q8,
  Q9,
  SECOND_FACTOR,
  STAFF,
  STAFF_COOKIE,
  UA,
  code,
  eventsOf,
  expectError,
  expectNoSecret,
  records,
  setCookiesOf,
  staffRow,
  staffSessionKeys,
  useStaffWorld,
  withBlockedAudit,
  type ApiApp,
  type Row,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const telemetry = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-api-admin', exporter: 'memory' },
);
const memory = telemetry.memory as TelemetryMemory;

afterAll(async () => {
  await telemetry.shutdown();
});

const PA1 = 'pa1@prb.example.test';
const RESET = 'staff.password_reset';
const UNLOCK = 'staff.login_unlock';
// The keys of each log line of the logger (pino and the base of the group).
const LOGGER_KEYS = ['level', 'time', 'pid', 'hostname', 'group', 'msg'];

function expectInvalid(res: request.Response): void {
  expectError(res, 422, 'verification_invalid');
}

// 204, an empty body and no Set-Cookie (no session, no pending and no trust cookie).
function expectDone(res: request.Response): void {
  expect(res.status).toBe(204);
  expect(res.text).toBe('');
  expect(setCookiesOf(res)).toEqual([]);
}

// The own keys of a log line (without the keys of the logger), sorted.
function ownKeys(line: Record<string, unknown>): string[] {
  return Object.keys(line)
    .filter((key) => !LOGGER_KEYS.includes(key))
    .sort();
}

async function hashOf(w: StaffWorld, seeded: Seeded): Promise<string> {
  return String((await staffRow(w, seeded.account.id))?.password_hash);
}

async function verifies(m: ApiApp, hash: string, password: string): Promise<boolean> {
  return m.runtime().hasher.verify(hash, password);
}

// The rows of staff_recovery_code of the account, read as the superuser.
async function recoveryRows(w: StaffWorld, accountId: string): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select code_hash, used_at from public.staff_recovery_code where account_id = $1 order by code_hash',
          [accountId],
        )
      ).rows,
  );
}

// PA1 with no 2FA, then the enrolment: the secret and the 10 recovery codes.
async function enrolledPa1(
  w: StaffWorld,
  m: ApiApp,
  password: string = Q3,
): Promise<{ seeded: Seeded; secret: string; recoveryCodes: string[] }> {
  const seeded = await w.seedAccount({
    email: PA1,
    name: 'ARUP SEN',
    role: 'prb_admin',
    password,
    enrolled: false,
  });
  const { secret, recoveryCodes } = await w.enrol(m, seeded);
  return { seeded: { ...seeded, totpSecret: secret }, secret, recoveryCodes };
}

describe('POST /admin/v1/password-reset/complete', () => {
  it('TC-R1-45-30 the reset sets the new password, gives no cookie, and the next sign-in still asks the 2FA', async () => {
    const w = world();
    const { m, jobs } = await resetApp(w);
    const { seeded: pa1, secret, recoveryCodes } = await enrolledPa1(w, m);
    const r1 = recoveryCodes[0] ?? '';
    const rowBefore = await staffRow(w, pa1.account.id);
    const recoveryBefore = await recoveryRows(w, pa1.account.id);
    const before = await w.auditCounts();
    w.at(10);
    expectAcc(await RQ(m, PA1, { ip: IPC }));
    const verify = await RV(m, PA1, codeOf(jobs, PA1), { ip: IPC });
    expect(verify.status).toBe(200);
    const token = (verify.body as { verificationToken: string }).verificationToken;
    const res = await RC(m, PA1, token, N1, { ip: IPC });
    expectDone(res);

    const row = await staffRow(w, pa1.account.id);
    const hash = String(row?.password_hash);
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifies(m, hash, N1)).toBe(true);
    expect(row?.password_must_change).toBe(false);
    expect(row?.first_password_expires_at).toBeNull();
    expect(row?.totp_secret_enc).toEqual(rowBefore?.totp_secret_enc);
    expect(row?.totp_enabled_at).toEqual(rowBefore?.totp_enabled_at);
    expect(await recoveryRows(w, pa1.account.id)).toEqual(recoveryBefore);

    // The audit rows of the 3 steps: the request, the reset (and no unlock: no limit was active).
    expect(await w.auditCounts()).toEqual({ event: before.event + 2, change: before.change + 1 });
    const events = await w.auditEvents(RESET);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_type: 'staff_account',
      object_id: pa1.account.id,
      ip: IPC,
      device: UA,
      request_id: res.headers['x-request-id'],
    });
    expect(JSON.stringify([events[0]?.old_value, events[0]?.new_value])).not.toContain(
      '$argon2id$',
    );
    const changes = (await w.auditChanges('staff_account')).filter(
      (one) => one.request_id === res.headers['x-request-id'],
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      operation: 'UPDATE',
      old_row: { password_hash: { redacted: true, changed: true } },
      new_row: { password_hash: { redacted: true, changed: true }, password_must_change: false },
    });
    expect(JSON.stringify(changes)).not.toContain('$argon2id$');
    const notices = jobs.list.filter((job) => job.templateCode === 'account_security_notice_email');
    expect(notices).toEqual([
      expect.objectContaining({ channel: 'email', recipient: PA1, variables: {} }),
    ]);

    // The next sign-in: the old password is refused, the new password still asks the 2FA.
    w.at(60);
    expectError(await step1Of(m, PA1, Q3), 401, 'unauthorized');
    const device = jar();
    const first = await step1On(m, device, PA1, N1, IPA);
    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual({ next: 'totp' });
    const cookies = setCookiesOf(first);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]?.startsWith(`${PENDING_COOKIE}=`)).toBe(true);
    const second = await step2On(m, device, { code: code(secret, w.step()) }, IPA);
    expect(second.status).toBe(204);
    expect(setCookiesOf(second).some((text) => text.startsWith(`${STAFF_COOKIE}=`))).toBe(true);
    // The recovery code also gives a session.
    const other = jar();
    expect((await step1On(m, other, PA1, N1, IPA)).status).toBe(200);
    const recovery = await step2On(m, other, { recoveryCode: r1 }, IPA);
    expect(recovery.status).toBe(204);
    expect(setCookiesOf(recovery).some((text) => text.startsWith(`${STAFF_COOKIE}=`))).toBe(true);
  });

  it('TC-R1-45-31 the new password obeys the staff rules and is not the current password', async () => {
    const w = world();
    // Q3 of the test with a letter with an accent (é in NFC).
    const q3 = `${Q3}-caf\u00e9`;
    const pa1 = await w.seedAccount({
      email: PA1,
      name: 'ARUP SEN',
      role: 'prb_admin',
      password: q3,
      enrolled: true,
    });
    const { m, jobs } = await resetApp(w);
    const token = await tokenFor(m, jobs, PA1);
    const hash = await hashOf(w, pa1);
    const before = await w.auditCounts();
    const refused: [string, string][] = [
      ['Abcdefghij1', 'password_too_short'],
      ['a'.repeat(257), 'password_too_long'],
      ['Xpa1-long-password-2026', 'password_personal_data'],
      ['long-password-arup-77', 'password_personal_data'],
      [q3, 'password_same'],
      [q3.normalize('NFD'), 'password_same'],
    ];
    expect(q3.normalize('NFD')).not.toBe(q3);
    for (const [password, error] of refused) {
      const res = await RC(m, PA1, token, password);
      expectError(res, 422, error);
      expect(await hashOf(w, pa1)).toBe(hash);
      expect(await w.auditCounts()).toEqual(before);
    }
    expectDone(await RC(m, PA1, token, 'Abcdefghij12'));

    // A new run with a new token: 256 code points.
    w.at(60);
    const again = await tokenFor(m, jobs, PA1);
    expectDone(await RC(m, PA1, again, '\u{1F511}'.repeat(256)));
    expect(await verifies(m, await hashOf(w, pa1), '\u{1F511}'.repeat(256))).toBe(true);
  });

  it('TC-R1-45-32 the Bengali name is personal data, and the password is NFC before the hash', async () => {
    const w = world();
    const pb1 = await seedReset(w, 'PB1');
    const { m, jobs } = await resetApp(w);
    const token = await tokenFor(m, jobs, 'pb1@prb.example.test');
    for (const password of ['আমার-রিনা-পাসওয়ার্ড-২০২৬', 'দাসবাবু-নতুন-২০২৬']) {
      expectError(
        await RC(m, 'pb1@prb.example.test', token, password),
        422,
        'password_personal_data',
      );
    }
    const bengali = 'কখগঘঙচছজঝঞটঠ';
    expect(Array.from(bengali)).toHaveLength(12);
    expectDone(await RC(m, 'pb1@prb.example.test', token, bengali));
    const res = await step1Of(m, pb1.account.email, bengali.normalize('NFD'));
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-45-33 (a) the token is valid 1 time until its end', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const token = await tokenFor(m, jobs, PA1);
    w.at(599.999);
    expectDone(await RC(m, PA1, token, N1));
    expectInvalid(await RC(m, PA1, token, N2));
    const hash = await hashOf(w, pa1);
    expect(await verifies(m, hash, N1)).toBe(true);
    expect(await verifies(m, hash, N2)).toBe(false);
  });

  it('TC-R1-45-33 (b) the token ends after 600 s', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const token = await tokenFor(m, jobs, PA1);
    const hash = await hashOf(w, pa1);
    const before = await w.auditCounts();
    w.at(600);
    expectInvalid(await RC(m, PA1, token, N1));
    expect(await hashOf(w, pa1)).toBe(hash);
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-45-33 (c) a token of another e-mail, a random token and a candidate token are refused', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    await w.seed('PU1');
    const { m, jobs } = await resetApp(w);
    const session = await w.login(m, pa1);
    const token = await tokenFor(m, jobs, PA1);
    // A token of the candidate reset (purpose password_reset) on the same Redis and OTP key.
    const runtime = m.runtime();
    const candidateJobs: EnqueueInput[] = [];
    const candidate = createOtpService({
      redis: runtime.redis,
      config: runtime.otpConfig,
      notifier: {
        enqueue: (input) => {
          candidateJobs.push(input);
          return Promise.resolve({ jobId: 'test' });
        },
      },
      directory: { hasAccount: () => Promise.resolve(true) },
      now: () => w.now(),
    });
    const target = { purpose: 'password_reset', channel: 'sms', recipient: '9876500001' } as const;
    await candidate.requestOtp({ ...target, ip: IPB });
    const verified = await candidate.verifyOtp({
      ...target,
      code: candidateJobs[0]?.variables.code ?? '',
      ip: IPB,
    });
    if (!('verified' in verified) || !verified.verified) throw new Error('no candidate token');

    const hash = await hashOf(w, pa1);
    const before = await w.auditCounts();
    const sessions = await staffSessionKeys(w);
    const trusts = await w.keys('staff:trust:*');
    expectInvalid(await RC(m, 'pu1@prb.example.test', token, N1));
    expectInvalid(await RC(m, PA1, testPassword('x').padEnd(43, 'A').slice(0, 43), N1));
    expectError(await RC(m, PA1, 'abc', N1), 400, 'bad_request');
    expectInvalid(await RC(m, PA1, verified.verificationToken, N1));
    expect(await hashOf(w, pa1)).toBe(hash);
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffSessionKeys(w)).toEqual(sessions);
    expect(await w.keys('staff:trust:*')).toEqual(trusts);
    expect((await m.send('get', ME, { cookie: session })).status).toBe(200);
    // The token of PA1 is still valid.
    expectDone(await RC(m, PA1, token, N1));
  });

  for (const [part, change] of [
    ['a', 'disable'],
    ['b', 'role'],
    ['c', 'totp-reset'],
  ] as const) {
    it(`TC-R1-45-34 (${part}) after the ${change} of PU1 by SA1, the token of PU1 is refused`, async () => {
      const w = world();
      const sa1 = await w.seed('SA1');
      // PU1 with no grant: a role change of an account with grants gives 409 grants_exist.
      const pu1 = await w.seedAccount({
        email: 'pu1@prb.example.test',
        name: 'MITA ROY',
        role: 'prb_user',
        password: Q4,
        enrolled: true,
      });
      const { m, jobs } = await resetApp(w);
      const cookie = await w.login(m, sa1, { ip: IPB });
      const token = await tokenFor(m, jobs, 'pu1@prb.example.test');
      const path = `${STAFF}/${pu1.account.id}`;
      const reason = 'Order 12/2026';
      const res =
        change === 'disable'
          ? await m.send('post', `${path}/disable`, { cookie, body: { reason }, ip: IPB })
          : change === 'role'
            ? await m.send('put', `${path}/role`, {
                cookie,
                body: { role: 'vle_operator', reason },
                ip: IPB,
              })
            : await m.send('post', `${path}/totp-reset`, { cookie, body: { reason }, ip: IPB });
      expect([200, 204]).toContain(res.status);
      const hash = await hashOf(w, pu1);
      expectInvalid(await RC(m, 'pu1@prb.example.test', token, N1));
      expect(await hashOf(w, pu1)).toBe(hash);
      expect(await w.auditEvents(RESET)).toEqual([]);
    });
  }

  it('TC-R1-45-35 a super admin resets with self-service and the 2FA still applies', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const { m, jobs } = await resetApp(w);
    const rowBefore = await staffRow(w, sa1.account.id);
    const res = await resetTo(m, jobs, 'sa1@prb.example.test', N1, { ip: IPB });
    expectDone(res);
    expect(jobs.resets().map((job) => job.recipient)).toEqual(['sa1@prb.example.test']);
    const first = await step1Of(m, 'sa1@prb.example.test', N1, IPB);
    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual({ next: 'totp' });
    const reset = { ...sa1, password: N1 };
    expect((await w.login(m, reset, { ip: IPB })).startsWith(`${STAFF_COOKIE}=`)).toBe(true);
    const requested = await w.auditEvents('staff.password_reset_requested');
    const done = await w.auditEvents(RESET);
    for (const row of [...requested, ...done]) {
      expect(row).toMatchObject({ object_id: sa1.account.id, actor_role: 'anonymous' });
    }
    expect(requested.map((row) => row.new_value)).toEqual([{ result: 'sent' }]);
    expect(done).toHaveLength(1);
    const rowAfter = await staffRow(w, sa1.account.id);
    expect(rowAfter?.role).toBe(rowBefore?.role);
    expect(rowAfter?.status).toBe(rowBefore?.status);
  });

  it('TC-R1-45-36 the reset ends all sessions of the account, not of another account', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const { m, jobs } = await resetApp(w);
    const d1 = await w.login(m, pa1, { ip: IPA });
    w.at(31);
    const d2 = await w.login(m, pa1, { ip: IPB });
    const d3 = await w.login(m, pu1, { ip: IPC });
    const generation = Number(await m.runtime().sessions.generation(pa1.account.id));
    w.at(40);
    const res = await resetTo(m, jobs, PA1, N1);
    expectDone(res);
    expectError(await m.send('get', ME, { cookie: d1 }), 401, 'unauthorized');
    expectError(await m.send('get', ME, { cookie: d2 }), 401, 'unauthorized');
    expect((await m.send('get', ME, { cookie: d3 })).status).toBe(200);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    // (lead review) 2 ends: before the write and after the commit.
    expect(Number(await m.runtime().sessions.generation(pa1.account.id))).toBe(generation + 2);
    const lines = eventsOf(m, 'staff_password_reset_completed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: pa1.account.id,
      requestId: res.headers['x-request-id'],
    });
    expect(ownKeys(lines[0] ?? {})).toEqual(['accountId', 'event', 'requestId']);
  });

  it('TC-R1-45-37 the reset ends all trusts of the account: no trust passes the lock', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const d1 = jar();
    const d2 = jar();
    await staffSignIn(m, w, d1, pa1, IPA, -600);
    w.at(-560);
    await staffSignIn(m, w, d2, pa1, IPB, -560);
    expect(d1.staffTrust()).toBeDefined();
    expect(d2.staffTrust()).toBeDefined();
    w.at(-10);
    // The reset on D1 (its cookies go with the 3 requests).
    const cookie = d1.header() ?? '';
    const answers = [await RQ(m, PA1, { ip: IPC, cookie })];
    const verify = await RV(m, PA1, codeOf(jobs, PA1), { ip: IPC, cookie });
    answers.push(verify);
    const token = (verify.body as { verificationToken: string }).verificationToken;
    answers.push(await RC(m, PA1, token, N1, { ip: IPC, cookie }));
    expectDone(answers[2] ?? verify);
    for (const res of answers) {
      expect(setCookiesOf(res).some((text) => text.startsWith('__Host-prb_staff_trust='))).toBe(
        false,
      );
    }
    const revoked = eventsOf(m, 'staff_login_trust_revoked');
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({ by: 'password_reset', accountId: pa1.account.id });

    await lockStaff(m, w, PA1, { at: 0 });
    w.at(1);
    for (const [device, ip] of [
      [d1, IPA],
      [d2, IPB],
    ] as const) {
      const res = await step1On(m, device, PA1, N1, ip);
      expectError(res, 429, 'too_many_requests');
      expect(res.headers['retry-after']).toBe('59');
    }
    w.at(60);
    const open = await step1On(m, d1, PA1, N1, IPA);
    expect(open.status).toBe(200);
    expect(open.body).toStrictEqual({ next: 'totp' });
    const audit = JSON.stringify(await w.auditEvents());
    for (const value of [d1.staffTrust(), d2.staffTrust()]) {
      if (value !== undefined) expect(audit).not.toContain(value);
    }
  });

  it('TC-R1-45-38 the reset clears the login delay and the second-factor lock (1 unlock row)', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    for (let i = 0; i < 5; i += 1) expect((await step1Of(m, PA1, Q2, IPA)).status).toBe(401);
    const { res: first, pending } = await w.step1(m, pa1, { ip: IPB });
    expect(first.status).toBe(200);
    if (pending === undefined) throw new Error('no pending cookie');
    for (const wrong of wrongCodes(pa1.totpSecret ?? '', w.step(), 5)) {
      const res = await m.send('post', SECOND_FACTOR, {
        body: { code: wrong },
        cookie: pending,
        ip: IPB,
      });
      expect([401, 429]).toContain(res.status);
    }
    w.at(10);
    const reset = await resetTo(m, jobs, PA1, N1, { ip: IPC });
    expectDone(reset);
    const unlocks = await w.auditEvents(UNLOCK);
    expect(unlocks).toHaveLength(1);
    const [done] = await w.auditEvents(RESET);
    expect(unlocks[0]).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_id: pa1.account.id,
      new_value: { by: 'password_reset' },
      request_id: done?.request_id,
    });
    expect(done?.request_id).toBe(reset.headers['x-request-id']);

    // Owner answer Q6: the second-factor lock is cleared too, at once.
    w.at(11);
    const open = await step1Of(m, PA1, N1, IPA);
    expect(open.status).toBe(200);
    expect(open.body).toStrictEqual({ next: 'totp' });
    expect((await w.login(m, { ...pa1, password: N1 }, { ip: IPA })).length).toBeGreaterThan(0);
  });

  it('TC-R1-45-38 (2FA only) a second-factor lock alone gives 1 unlock row and is cleared', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const { res: first, pending } = await w.step1(m, pa1, { ip: IPB });
    expect(first.status).toBe(200);
    if (pending === undefined) throw new Error('no pending cookie');
    for (const wrong of wrongCodes(pa1.totpSecret ?? '', w.step(), 5)) {
      const res = await m.send('post', SECOND_FACTOR, {
        body: { code: wrong },
        cookie: pending,
        ip: IPB,
      });
      expect([401, 429]).toContain(res.status);
    }
    w.at(10);
    expectDone(await resetTo(m, jobs, PA1, N1, { ip: IPC }));
    const unlocks = await w.auditEvents(UNLOCK);
    expect(unlocks).toHaveLength(1);
    expect(unlocks[0]).toMatchObject({ new_value: { by: 'password_reset' } });
    w.at(11);
    const open = await step1Of(m, PA1, N1, IPB);
    expect(open.status).toBe(200);
    expect(open.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-45-38 (no lock) a reset with no count writes no unlock row', async () => {
    const w = world();
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    expectDone(await resetTo(m, jobs, PA1, N1));
    expect(await w.auditEvents(UNLOCK)).toEqual([]);
  });

  it('TC-R1-45-39 a pending login of before the reset gives no session', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const d1 = jar();
    expect((await step1On(m, d1, PA1, Q3, IPA)).status).toBe(200);
    w.at(10);
    expectDone(await resetTo(m, jobs, PA1, N1));
    w.at(20);
    const second = await step2On(m, d1, { code: code(pa1.totpSecret ?? '', w.step()) }, IPA);
    expect(second.status).toBe(401);
    expect(setCookiesOf(second).some((text) => text.startsWith(`${STAFF_COOKIE}=`))).toBe(false);
    expectError(await m.send('get', ME, { cookie: d1.header() ?? '' }), 401, 'unauthorized');
    expect(await w.auditEvents('staff.login')).toEqual([]);
  });

  it('TC-R1-45-40 a reset during step 2 stops the new session', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const { sessions } = m.runtime();
    const create = sessions.create.bind(sessions);
    for (let run = 0; run < 20; run += 1) {
      // Each run at its own TOTP step (no replay) and with no limit of the reset.
      w.at(run * 61);
      await clearResetKeys(w);
      const device = jar();
      expect(
        (await step1On(m, device, PA1, run === 0 ? Q3 : `${N1}-${String(run - 1)}`, IPA)).status,
      ).toBe(200);
      const next = `${N1}-${String(run)}`;
      let resetStatus = 0;
      const spy = vi.spyOn(sessions, 'create').mockImplementationOnce(async (...args) => {
        resetStatus = (await resetTo(m, jobs, PA1, next)).status;
        return create(...args);
      });
      const second = await step2On(m, device, { code: code(pa1.totpSecret ?? '', w.step()) }, IPA);
      spy.mockRestore();
      expect(resetStatus, `run ${String(run)}`).toBe(204);
      expect(second.status, `run ${String(run)}`).toBe(401);
      const cookies = setCookiesOf(second);
      expect(cookies.some((text) => text.startsWith(`${STAFF_COOKIE}=`))).toBe(false);
      expect(cookies.some((text) => text.startsWith('__Host-prb_staff_trust='))).toBe(false);
      expect(await staffSessionKeys(w)).toEqual([]);
    }
    expect(await w.auditEvents('staff.login')).toEqual([]);
  });

  it('TC-R1-45-41 2 completes of 1 token at the same time give 1 change', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    for (let run = 0; run < 20; run += 1) {
      await clearResetKeys(w);
      const token = await tokenFor(m, jobs, PA1);
      const first = testPassword('staff');
      const second = testPassword('staff');
      const before = {
        events: (await w.auditEvents(RESET)).length,
        changes: (await w.auditChanges('staff_account')).length,
      };
      const answers = await Promise.all([RC(m, PA1, token, first), RC(m, PA1, token, second)]);
      const statuses = answers.map((res) => res.status);
      expect([...statuses].sort(), `run ${String(run)}`).toEqual([204, 422]);
      const winner = statuses[0] === 204 ? first : second;
      const loser = winner === first ? second : first;
      for (const res of answers) if (res.status === 422) expectInvalid(res);
      const hash = await hashOf(w, pa1);
      expect(await verifies(m, hash, winner)).toBe(true);
      expect(await verifies(m, hash, loser)).toBe(false);
      expect((await w.auditEvents(RESET)).length).toBe(before.events + 1);
      expect((await w.auditChanges('staff_account')).length).toBe(before.changes + 1);
    }
  });

  it('TC-R1-45-43 a failed audit write changes no password, keeps the token, and the sessions are already ended', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const d1 = await w.login(m, pa1);
    const token = await tokenFor(m, jobs, PA1);
    const hash = await hashOf(w, pa1);
    const changes = (await w.auditChanges('staff_account')).length;
    const res = await withBlockedAudit(w, RESET, () => RC(m, PA1, token, N1));
    expectError(res, 500, 'internal_error');
    expect(await hashOf(w, pa1)).toBe(hash);
    expect(await w.auditEvents(RESET)).toEqual([]);
    expect((await w.auditChanges('staff_account')).length).toBe(changes);
    // (lead review) The sessions end before the write: a failure never leaves them valid.
    expect((await m.send('get', ME, { cookie: d1 })).status).toBe(401);
    expect((await step1Of(m, PA1, Q3)).status).toBe(200);
    const lines = eventsOf(m, 'staff_password_reset_failed');
    expect(lines).toHaveLength(1);
    expect(ownKeys(lines[0] ?? {})).toEqual(
      expect.arrayContaining(['errorName', 'event', 'requestId']),
    );
    for (const key of ownKeys(lines[0] ?? {})) {
      expect(['errorCode', 'errorName', 'event', 'requestId']).toContain(key);
    }
    // (lead review) The token is used only in the transaction of the change: it stays valid.
    expectDone(await RC(m, PA1, token, N1));
    expect(await verifies(m, await hashOf(w, pa1), N1)).toBe(true);
  });

  it('TC-R1-45-44 (a) a failed end of the sessions before the write changes nothing and keeps the token', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const token = await tokenFor(m, jobs, PA1);
    const hash = await hashOf(w, pa1);
    const spy = vi
      .spyOn(m.runtime().sessions, 'endAll')
      .mockRejectedValueOnce(Object.assign(new Error('redis down'), { code: 'ECONNRESET' }));
    const res = await RC(m, PA1, token, N1);
    spy.mockRestore();
    expectError(res, 500, 'internal_error');
    expect(await hashOf(w, pa1)).toBe(hash);
    expect(await w.auditEvents(RESET)).toEqual([]);
    const failed = eventsOf(m, 'staff_password_reset_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ errorName: 'Error', errorCode: 'ECONNRESET' });
    expect(failed[0]).not.toHaveProperty('changeCommitted');
    expectDone(await RC(m, PA1, token, N1));
  });

  it('TC-R1-45-44 (b) a failed revoke of the trusts before the write changes nothing and keeps the token', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const token = await tokenFor(m, jobs, PA1);
    const hash = await hashOf(w, pa1);
    const spy = vi
      .spyOn(m.runtime().loginTrust, 'revokeAll')
      .mockRejectedValueOnce(Object.assign(new Error('redis down'), { code: 'ECONNRESET' }));
    const res = await RC(m, PA1, token, N1);
    spy.mockRestore();
    expectError(res, 500, 'internal_error');
    expect(await hashOf(w, pa1)).toBe(hash);
    expect(await w.auditEvents(RESET)).toEqual([]);
    expectDone(await RC(m, PA1, token, N1));
  });

  it('TC-R1-45-44 (c) the end of the sessions and trusts after the write is tried again', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const d1 = await w.login(m, pa1);
    const { sessions, loginTrust } = m.runtime();
    const realEnd = sessions.endAll.bind(sessions);
    const realRevoke = loginTrust.revokeAll.bind(loginTrust);
    let ends = 0;
    let revokes = 0;
    const endSpy = vi.spyOn(sessions, 'endAll').mockImplementation(async (id) => {
      ends += 1;
      // The first call (before the write) works; the next one (after the write) fails 1 time.
      if (ends === 2) throw Object.assign(new Error('redis down'), { code: 'ECONNRESET' });
      await realEnd(id);
    });
    const revokeSpy = vi.spyOn(loginTrust, 'revokeAll').mockImplementation(async (id) => {
      revokes += 1;
      if (revokes === 2) throw Object.assign(new Error('redis down'), { code: 'ECONNRESET' });
      await realRevoke(id);
    });
    const res = await resetTo(m, jobs, PA1, N1);
    endSpy.mockRestore();
    revokeSpy.mockRestore();
    expectDone(res);
    expect(ends).toBe(3);
    expect(revokes).toBe(3);
    expect(eventsOf(m, 'staff_password_reset_failed')).toEqual([]);
    expectError(await m.send('get', ME, { cookie: d1 }), 401, 'unauthorized');
  });

  it('TC-R1-45-44 (d) a lasting failure after the write gives 500, but the old sessions ended before the write', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const d2 = jar();
    await staffSignIn(m, w, d2, pa1, IPB, -600);
    w.at(0);
    const d1 = await w.login(m, pa1);
    const { sessions } = m.runtime();
    const realEnd = sessions.endAll.bind(sessions);
    let ends = 0;
    const spy = vi.spyOn(sessions, 'endAll').mockImplementation(async (id) => {
      ends += 1;
      if (ends > 1) throw Object.assign(new Error('redis down'), { code: 'ECONNRESET' });
      await realEnd(id);
    });
    const res = await resetTo(m, jobs, PA1, N1);
    spy.mockRestore();
    expectError(res, 500, 'internal_error');
    expect(ends).toBe(4);
    expect(await verifies(m, await hashOf(w, pa1), N1)).toBe(true);
    expect(await w.auditEvents(RESET)).toHaveLength(1);
    const failed = eventsOf(m, 'staff_password_reset_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      errorName: 'Error',
      errorCode: 'ECONNRESET',
      changeCommitted: true,
    });
    // The sessions and the trusts of before the reset are gone all the same.
    expectError(await m.send('get', ME, { cookie: d1 }), 401, 'unauthorized');
    expect(eventsOf(m, 'staff_login_trust_revoked').length).toBeGreaterThan(0);
    const first = await step1Of(m, PA1, N1);
    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-45-45 no secret in a log line, an audit row, a metric, Redis or an answer', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    await w.seed('VO1');
    const { m, jobs } = await resetApp(w, { telemetry });
    memory.clear();
    const answers: request.Response[] = [];
    const keep = async (res: Promise<request.Response>): Promise<request.Response> => {
      const done = await res;
      answers.push(done);
      return done;
    };
    const emails = [PA1, 'nobody@prb.example.test', 'vo1@prb.example.test'];
    // The requests (-10, -11) and the limit (-16).
    for (const [index, email] of emails.entries()) await keep(RQ(m, email, { ip: ipn(index + 1) }));
    for (const second of [1, 2, 3, 4, 5]) {
      w.at(second);
      await keep(RQ(m, 'nobody@prb.example.test'));
    }
    // The verify (-21): a wrong code, then the right code.
    const code1 = codeOf(jobs, PA1);
    await keep(RV(m, PA1, code1 === '000000' ? '000001' : '000000', { ip: ipn(7) }));
    const verified = await keep(RV(m, PA1, code1, { ip: ipn(7) }));
    const token1 = (verified.body as { verificationToken: string }).verificationToken;
    // The rules (-31) and a login delay (-38), then the reset (-30).
    await keep(RC(m, PA1, token1, 'Abcdefghij1'));
    await keep(RC(m, PA1, token1, Q3));
    for (let i = 0; i < 5; i += 1) await keep(step1Of(m, PA1, Q2, IPA));
    await keep(RC(m, PA1, token1, N1));
    const session = await w.login(m, { ...pa1, password: N1 }, { ip: IPB });
    // 2 completes at the same time (-41).
    w.at(120);
    await clearResetKeys(w);
    expect((await keep(RQ(m, PA1))).status).toBe(202);
    const verified2 = await keep(RV(m, PA1, codeOf(jobs, PA1)));
    const token2 = (verified2.body as { verificationToken: string }).verificationToken;
    answers.push(...(await Promise.all([RC(m, PA1, token2, N2), RC(m, PA1, token2, Q9)])));

    const codes = jobs.resets().map((job) => job.variables.code ?? '');
    expect(codes.length).toBeGreaterThanOrEqual(2);
    const hashes = [await hashOf(w, pa1)];
    const secrets = [
      ...codes,
      token1,
      token2,
      N1,
      N2,
      Q1,
      Q2,
      Q3,
      Q4,
      Q5,
      Q6,
      Q7,
      Q8,
      Q9,
      '$argon2id$',
      ...hashes,
      ...emails,
      session.slice(STAFF_COOKIE.length + 1),
    ];
    const points = await memory.points();
    const spans = memory.spans.map((span) => ({ name: span.name, attributes: span.attributes }));
    expectNoSecret(m.logs.lines.join('\n'), secrets);
    expectNoSecret(JSON.stringify(records(m)), secrets);
    const requestIds = new Set(answers.map((res) => String(res.headers['x-request-id'])));
    const rows = (await w.auditEvents()).filter((row) => row.action !== 'test.seed');
    const changes = (await w.auditChanges()).filter((row) =>
      requestIds.has(String(row.request_id)),
    );
    expect(rows.length).toBeGreaterThan(0);
    expectNoSecret(JSON.stringify(rows), secrets);
    // The trigger rows (design 14 point 2) keep the stored row of staff_account, with its e-mail
    // column: the e-mail is data of the account there, not a value of the request. No other secret.
    expect(changes.length).toBeGreaterThan(0);
    expectNoSecret(
      JSON.stringify(changes),
      secrets.filter((secret) => !emails.includes(secret)),
    );
    expectNoSecret(JSON.stringify([points, spans]), secrets);
    expectNoSecret(await w.dump(), secrets);
    const answerSecrets = [...codes, N1, N2, Q3, Q9, '$argon2id$', ...hashes];
    for (const res of answers) {
      expectNoSecret(JSON.stringify({ headers: res.headers, body: res.text }), answerSecrets);
    }
  });

  it('TC-R1-45-46 a lost Redis gives 500 with no detail on each reset route', async () => {
    const w = world();
    const pa1 = await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const hash = await hashOf(w, pa1);
    await w.stopRedis();
    const answers = [
      await RQ(m, PA1),
      await RV(m, PA1, '123456'),
      await RC(m, PA1, 'A'.repeat(43), N1),
    ];
    for (const res of answers) {
      expectError(res, 500, 'internal_error');
      expect(res.text).not.toMatch(/stack|redis|localhost|127\.0\.0\.1/i);
    }
    expect(jobs.list).toEqual([]);
    expect(await hashOf(w, pa1)).toBe(hash);
    const lines = eventsOf(m, 'staff_password_reset_failed');
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      for (const key of ownKeys(line)) {
        expect(['errorCode', 'errorName', 'event', 'requestId']).toContain(key);
      }
    }
  });

  it('TC-R1-45-47 the reset is self-service: no route names an account, and a session cookie gives no other right', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const { m, jobs } = await resetApp(w);
    const st = await w.login(m, sa1);
    // (a) The 3 reset routes are public routes of the group (the full list: TC-R1-07-56).
    const routes = routesOf(m.app);
    for (const step of ['otp', 'verify', 'complete']) {
      expect(routes).toContain(`POST /admin/v1/password-reset/${step}`);
    }
    expect(routes.filter((route) => route.includes('password-reset'))).toHaveLength(3);
    expectError(
      await m.send('post', `${STAFF}/${pu1.account.id}/password-reset`, {
        cookie: st,
        body: { reason: 'Order 12/2026' },
      }),
      404,
      'not_found',
    );
    expectError(await m.send('get', RESET_OTP, { cookie: st }), 404, 'not_found');
    const token = await tokenFor(m, jobs, 'pu1@prb.example.test');
    expectError(
      await RC(m, 'pu1@prb.example.test', token, N1, { origin: 'https://evil.example' }),
      403,
      'forbidden',
    );
    expectError(await RC(m, 'pu1@prb.example.test', token, N1, { origin: null }), 403, 'forbidden');
    const res = await RC(m, 'pu1@prb.example.test', token, N1, { cookie: st });
    expectDone(res);
    const [row] = await w.auditEvents(RESET);
    expect(row).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_id: pu1.account.id,
    });
  });
});
