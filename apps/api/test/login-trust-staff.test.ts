// The trusted devices of the staff login (R1-70): only step 2 and the enrolment verify set the
// staff trust cookie. A trusted device passes the account lock of step 1, and no other check: the
// pair delay, the IP limit, the second-factor lock and step 2 stay. A trust cookie gives no signal
// that an account exists, and it is not a session.
import { withAudit } from '@prb/audit';
import {
  insertRecoveryCodes,
  newRecoveryCodes,
  normalizeRecoveryCode,
  recoveryCodeHash,
} from '@prb/staff';
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { STAFF_TRUST_COOKIE, makeTrustValue } from '../src/common/login-trust/trust-cookie.js';
import { TELEMETRY_OFF } from './account-world.js';
import { IPC, headerNames, ipn, recordingHasher, wrongCodes } from './login-lock-staff-world.js';
import { STAFF_TRUST_CLEAR } from './login-trust-world.js';
import {
  STAFF_TRUST_RECORD_KEY,
  STAFF_TRUST_SET_COOKIE,
  codeOf,
  enrolOn,
  jar,
  lockStaff,
  staffRedisCommands,
  staffSendOn,
  staffSignIn,
  staffTrustOf,
  step1On,
  step2On,
  type Jar,
} from './login-trust-staff-world.js';
import {
  IPA,
  IPB,
  ME,
  PENDING_SET_COOKIE,
  Q1,
  Q2,
  Q4,
  SECOND_FACTOR,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF,
  eventsOf,
  expectError,
  setCookiesOf,
  useStaffWorld,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();
const NOBODY = 'nobody@prb.example.test';

// 429 too_many_requests with the Retry-After, and no cookie.
function expectRefused(res: request.Response, retryAfter: number): void {
  expectError(res, 429, 'too_many_requests');
  expect(res.headers['retry-after']).toBe(String(retryAfter));
  expect(setCookiesOf(res)).toEqual([]);
}

// The record keys of the staff trusts in Redis.
async function recordKeys(w: StaffWorld): Promise<string[]> {
  return (await w.keys('staff:trust:*')).filter((key) => STAFF_TRUST_RECORD_KEY.test(key));
}

// A value with 1 character changed at the position (another character of the base64url set).
function changedAt(value: string, at: number): string {
  const next = value.charAt(at) === 'A' ? 'B' : 'A';
  return `${value.slice(0, at)}${next}${value.slice(at + 1)}`;
}

// 1 unused recovery code of the account, written as the enrolment writes it.
async function recoveryCodeOf(w: StaffWorld, m: ApiApp, seeded: Seeded): Promise<string> {
  const [code = ''] = newRecoveryCodes();
  const normal = normalizeRecoveryCode(code);
  if (normal === undefined) throw new Error('not a recovery code');
  const runtime = m.runtime();
  const hash = recoveryCodeHash(runtime.recoveryKey, seeded.account.id, normal);
  await withAudit(
    runtime.db,
    {
      actorId: null,
      actorRole: 'system',
      action: 'test.seed',
      objectType: 'staff_account',
      ip: null,
    },
    (trx) =>
      insertRecoveryCodes(trx, { accountId: seeded.account.id, hashes: [hash], now: w.now() }),
  );
  return code;
}

// The trust scripts are loaded in Redis, so that each request sends the same commands.
async function warmUp(m: ApiApp): Promise<void> {
  await m.runtime().loginTrust.check(makeTrustValue('warm-up').token, {
    id: 'x',
    passwordHash: 'y',
  });
}

describe('the trusted devices of the staff login', () => {
  it('TC-R1-70-40 only step 2 and the enrolment verify set the staff trust cookie', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const bare = await w.seedAccount({
      email: 'bare@prb.example.test',
      name: 'NEW SUPER ADMIN',
      role: 'super_admin',
      enrolled: false,
    });
    const m = await w.m();
    const r1 = await recoveryCodeOf(w, m, sa1);
    const before = await w.auditCounts();
    w.at(0);

    // D1: step 1, a wrong code, a right code.
    const d1 = jar();
    const first = await step1On(m, d1, sa1.account.email, Q1, IPA);
    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual({ next: 'totp' });
    expect(setCookiesOf(first)).toHaveLength(1);
    expect(setCookiesOf(first)[0]).toMatch(PENDING_SET_COOKIE);
    const [wrong = ''] = wrongCodes(sa1.totpSecret ?? '', w.step(), 1);
    const refused = await step2On(m, d1, { code: wrong }, IPA);
    expectError(refused, 401, 'second_factor_invalid');
    expect(staffTrustOf(refused)).toBeUndefined();
    const ok = await step2On(m, d1, { code: codeOf(w, sa1) }, IPA);
    expect(ok.status).toBe(204);
    const cookies = setCookiesOf(ok);
    expect(cookies).toHaveLength(3);
    expect(cookies.filter((text) => SESSION_SET_COOKIE.test(text))).toHaveLength(1);
    expect(cookies.filter((text) => /Max-Age=0$/.test(text))).toHaveLength(1);
    const trusts = cookies.filter((text) => STAFF_TRUST_SET_COOKIE.test(text));
    expect(trusts).toHaveLength(1);
    expect(trusts[0]).not.toContain('Domain');

    // D2: step 1, then the recovery code.
    const d2 = jar();
    expect((await step1On(m, d2, sa1.account.email, Q1, IPB)).status).toBe(200);
    const recovered = await step2On(m, d2, { recoveryCode: r1 }, IPB);
    expect(recovered.status).toBe(204);
    const recoveredCookies = setCookiesOf(recovered);
    expect(recoveredCookies).toHaveLength(3);
    expect(recoveredCookies.filter((text) => SESSION_SET_COOKIE.test(text))).toHaveLength(1);
    expect(recoveredCookies.filter((text) => STAFF_TRUST_SET_COOKIE.test(text))).toHaveLength(1);

    // D3: the enrolment of an account with no 2FA.
    const d3 = jar();
    const { verify } = await enrolOn(m, w, d3, bare, IPC);
    expect(verify.status).toBe(200);
    expect((verify.body as { recoveryCodes: string[] }).recoveryCodes).toHaveLength(10);
    expect(setCookiesOf(verify).filter((text) => STAFF_TRUST_SET_COOKIE.test(text))).toHaveLength(
      1,
    );

    // Step 1 only, then the log out: no trust; the log out only clears the trust cookie (owner
    // decision Q4 = b).
    const records = (await recordKeys(w)).length;
    expect(records).toBe(3);
    const d4 = jar();
    const only = await step1On(m, d4, sa1.account.email, Q1, ipn(9));
    expect(only.status).toBe(200);
    expect(staffTrustOf(only)).toBeUndefined();
    const out = await staffSendOn(m, d4, 'delete', SESSION, { ip: ipn(9) });
    expect(out.status).toBe(204);
    expect(setCookiesOf(out)).toContain(STAFF_TRUST_CLEAR);
    expect(d4.staffTrust()).toBeUndefined();
    expect(await recordKeys(w)).toHaveLength(records);

    // Each session has exactly its 1 login event of R1-07, with no trust data.
    const logins = await w.auditEvents('staff.login');
    expect(logins).toHaveLength(1);
    expect(logins[0]?.new_value).toBeNull();
    const used = await w.auditEvents('staff.recovery_code_used');
    expect(used).toHaveLength(1);
    expect(used[0]?.new_value).toStrictEqual({ login: true, secondFactor: 'recovery_code' });
    const enrolled = await w.auditEvents('staff.totp_enrolled');
    expect(enrolled).toHaveLength(1);
    expect(enrolled[0]?.new_value).toStrictEqual({
      login: true,
      secondFactor: 'totp',
      enrolled: true,
    });
    const rows = await w.auditEvents();
    expect(rows.length).toBeGreaterThan(before.event);
    expect(JSON.stringify(rows)).not.toContain('trust');
  });

  it('TC-R1-70-41 a trusted staff device passes the account lock, and step 2 stays', async () => {
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-admin',
      exporter: 'memory',
      memory,
    });
    try {
      const w = world();
      const sa1 = await w.seed('SA1');
      const m = await w.m({ telemetry });
      const d1 = jar();
      const d2 = jar();
      const ts1 = await staffSignIn(m, w, d1, sa1, IPA, -3600);
      await lockStaff(m, w, sa1.account.email);
      const counts = await w.auditCounts();
      const logins = (await w.auditEvents('staff.login')).length;
      w.at(1);
      const other = await step1On(m, d2, sa1.account.email, Q1, IPB);
      expectRefused(other, 59);

      const first = await step1On(m, d1, sa1.account.email, Q1, IPA);
      expect(first.status).toBe(200);
      expect(first.body).toStrictEqual({ next: 'totp' });
      expect(setCookiesOf(first)).toHaveLength(1);
      expect(setCookiesOf(first)[0]).toMatch(PENDING_SET_COOKIE);
      expect(staffTrustOf(first)).toBeUndefined();
      const second = await step2On(m, d1, { code: codeOf(w, sa1) }, IPA);
      expect(second.status).toBe(204);
      expect(setCookiesOf(second).filter((text) => SESSION_SET_COOKIE.test(text))).toHaveLength(1);
      const next = staffTrustOf(second);
      expect(next).toBeDefined();
      expect(next).not.toBe(ts1);

      expect(await w.auditEvents('staff.login')).toHaveLength(logins + 1);
      expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change });
      const lines = eventsOf(m, 'staff_login_lock_trusted');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        accountId: sa1.account.id,
        requestId: first.headers['x-request-id'],
      });
      for (const key of ['ip', 'emailMasked', 'cookie', 'token']) {
        expect(lines[0]).not.toHaveProperty(key);
      }
      const points = (await memory.points())
        .filter(
          (point) => point.service === 'prb-api-admin' && point.metric === 'prb.login.trusted',
        )
        .map(({ attributes, sum }) => ({ attributes, sum }));
      expect(points).toEqual([{ attributes: { group: 'staff' }, sum: 1 }]);

      // A new lock: the saved TS1 is no longer valid (step 2 replaced it).
      await lockStaff(m, w, sa1.account.email, { first: 21, at: 2 });
      w.at(3);
      const replay = jar({ [STAFF_TRUST_COOKIE]: ts1 });
      expectRefused(await step1On(m, replay, sa1.account.email, Q1, IPA), 59);
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-70-42 (a) the pair delay stays for a trusted staff device, and a trusted try is a try', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, sa1, IPA, -3600);
    await lockStaff(m, w, sa1.account.email);
    const failedBefore = (await w.auditEvents('staff.login_failed')).length;
    for (let s = 1; s <= 4; s += 1) {
      w.at(s);
      expectError(await step1On(m, d1, sa1.account.email, Q2, IPA), 401, 'unauthorized');
    }
    expect(await w.auditEvents('staff.login_failed')).toHaveLength(failedBefore + 4);
    w.at(5);
    const ok = await step1On(m, d1, sa1.account.email, Q1, IPA);
    expect(ok.status).toBe(200);
    expect(ok.body).toStrictEqual({ next: 'totp' });
    const second = await step2On(m, d1, { code: codeOf(w, sa1) }, IPA);
    expect(second.status).toBe(204);
    expect(staffTrustOf(second)).toBeDefined();
    const lockedBefore = (await w.auditEvents('staff.login_locked')).length;
    for (let s = 6; s <= 10; s += 1) {
      w.at(s);
      expectError(await step1On(m, d1, sa1.account.email, Q2, IPA), 401, 'unauthorized');
    }
    const locked = (await w.auditEvents('staff.login_locked')).slice(lockedBefore);
    expect(locked).toHaveLength(1);
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    w.at(11);
    expectRefused(await step1On(m, d1, sa1.account.email, Q1, IPA), 59);
  });

  it('TC-R1-70-42 (b) the IP limit stays for a trusted staff device', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    const d1 = jar();
    await staffSignIn(m, w, d1, sa1, IPA, -3600);
    await lockStaff(m, w, sa1.account.email);
    for (let n = 1; n <= 20; n += 1) {
      const res = await m.send('post', SESSION, {
        body: { email: `nobody${String(n)}@prb.example.test`, password: Q2 },
        ip: IPA,
      });
      expectError(res, 401, 'unauthorized');
    }
    calls.verify.length = 0;
    expectError(await step1On(m, d1, sa1.account.email, Q1, IPA), 429, 'too_many_requests');
    expect(calls.verify).toEqual([]);
  });

  it('TC-R1-70-42 (c) the second-factor lock stays for a trusted staff device', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, sa1, IPA, -3600);
    w.at(-30);
    const other = jar();
    expect((await step1On(m, other, sa1.account.email, Q1, IPB)).status).toBe(200);
    for (const wrong of wrongCodes(sa1.totpSecret ?? '', w.step(), 5)) {
      expectError(await step2On(m, other, { code: wrong }, IPB), 401, 'second_factor_invalid');
    }
    await lockStaff(m, w, sa1.account.email);
    w.at(1);
    const res = await step1On(m, d1, sa1.account.email, Q1, IPA);
    expectError(res, 429, 'too_many_requests');
    expect(setCookiesOf(res)).toEqual([]);
  });

  it('TC-R1-70-43 a staff trust cookie gives no signal that an account exists', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    const ts1 = await staffSignIn(m, w, jar(), sa1, IPA, -3600);
    const tu1 = await staffSignIn(m, w, jar(), pu1, IPA, -3500);
    await lockStaff(m, w, sa1.account.email);
    await lockStaff(m, w, NOBODY, { first: 21 });
    const dummy = m.runtime().hasher.dummyHash;
    await warmUp(m);
    const counts = await w.auditCounts();
    w.at(10);
    const cases: [Record<string, string>, string, string][] = [
      [{ [STAFF_TRUST_COOKIE]: tu1 }, sa1.account.email, Q1],
      [{ [STAFF_TRUST_COOKIE]: ts1 }, NOBODY, Q2],
      [{}, NOBODY, Q2],
      [
        { [STAFF_TRUST_COOKIE]: makeTrustValue('a-candidate-key-of-the-test').value },
        sa1.account.email,
        Q1,
      ],
      [{ [STAFF_TRUST_COOKIE]: changedAt(ts1, 5) }, sa1.account.email, Q1],
    ];
    const lists: unknown[][] = [];
    let names: string[] | undefined;
    for (const [cookies, email, password] of cases) {
      calls.verify.length = 0;
      const spy = staffRedisCommands(m);
      let res: request.Response;
      try {
        res = await step1On(m, jar(cookies), email, password, IPA);
      } finally {
        spy.restore();
      }
      expectRefused(res, 50);
      names ??= headerNames(res);
      expect(headerNames(res)).toEqual(names);
      expect(calls.verify).toEqual([dummy]);
      lists.push(spy.list.map(({ name, keys }) => ({ name, keys })));
    }
    expect(lists[0]).toEqual(lists[1]);
    expect(await w.auditCounts()).toEqual(counts);
  });

  it('TC-R1-70-44 the trust is of the staff account, not of the e-mail text', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, sa1, IPA, -3600);
    await lockStaff(m, w, sa1.account.email);
    w.at(1);
    const res = await step1On(m, d1, ' SA1@PRB.Example.Test ', Q1, IPA);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'totp' });
  });

  it('TC-R1-70-46 the login unlock keeps the trust, and a trust never opens a disabled account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const d1 = jar();
    await staffSignIn(m, w, d1, pu1, IPA, -3600);
    w.at(-600);
    const admin = await w.login(m, sa1, { ip: IPC });
    await lockStaff(m, w, pu1.account.email);

    // (a) The unlock, a new lock, and the trust still passes it.
    w.at(1);
    const unlock = await m.send('post', `${STAFF}/${pu1.account.id}/login-unlock`, {
      body: { reason: 'Locked by an attack, ticket 4412' },
      cookie: admin,
      ip: IPC,
    });
    expect(unlock.status).toBe(204);
    expect(await w.auditEvents('staff.login_unlock')).toHaveLength(1);
    await lockStaff(m, w, pu1.account.email, { first: 21, at: 2 });
    w.at(3);
    const passed = await step1On(m, d1, pu1.account.email, Q4, IPA);
    expect(passed.status).toBe(200);
    expect(passed.body).toStrictEqual({ next: 'totp' });

    // (b) A disabled account: the same 401 as with no cookie.
    w.at(4);
    const disable = await m.send('post', `${STAFF}/${pu1.account.id}/disable`, {
      body: { reason: 'Left the board' },
      cookie: admin,
      ip: IPC,
    });
    expect(disable.status).toBe(200);
    await lockStaff(m, w, pu1.account.email, { first: 41, at: 5 });
    w.at(6);
    const trusted = await step1On(m, d1, pu1.account.email, Q4, IPA);
    expectError(trusted, 401, 'unauthorized');
    w.at(200);
    const plain = await m.send('post', SESSION, {
      body: { email: pu1.account.email, password: Q4 },
      ip: IPB,
    });
    expectError(plain, 401, 'unauthorized');
    expect(headerNames(trusted)).toEqual(headerNames(plain));
    expect(Object.keys(trusted.body as object).sort()).toEqual(
      Object.keys(plain.body as object).sort(),
    );
  });

  it('TC-R1-70-48 (b) the staff trust cookie is not a session and skips no step', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const tu1 = await staffSignIn(m, w, jar(), pu1, IPA, -3600);
    w.at(0);
    const only: Jar = jar({ [STAFF_TRUST_COOKIE]: tu1 });
    expectError(await staffSendOn(m, only, 'get', ME, { ip: IPA }), 401, 'unauthorized');
    expectError(
      await staffSendOn(m, only, 'post', SECOND_FACTOR, {
        body: { code: codeOf(w, pu1) },
        ip: IPA,
      }),
      401,
      'unauthorized',
    );
  });
});
