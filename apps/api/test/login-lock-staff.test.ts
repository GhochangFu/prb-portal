// The login limit of staff step 1 (R1-46): the delay per account and IP address, the account lock
// for all IP addresses, the same answer for a known and an unknown e-mail, a stopped Redis, the
// hash work of each path and the login counters.
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { afterAll, describe, expect, it } from 'vitest';
import {
  IPC,
  headerNames,
  ipn,
  recordingHasher,
  step1Of,
  wrongCodes,
} from './login-lock-staff-world.js';
import {
  IPA,
  IPB,
  Q1,
  Q2,
  SECOND_FACTOR,
  eventsOf,
  expectActor,
  expectError,
  expectNoSecret,
  setCookiesOf,
  useStaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const NOBODY = 'nobody@prb.example.test';

const telemetry = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-api-admin', exporter: 'memory' },
);
const memory = telemetry.memory as TelemetryMemory;

afterAll(async () => {
  await telemetry.shutdown();
});

describe('staff step 1 with the login limit', () => {
  it('TC-R1-46-40 a wrong step 1 delays the account for 1 IP address only, with staff.login_locked rows', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const answers = [];
    for (const second of [0, 1, 2, 3, 4, 64]) {
      w.at(second);
      const { res } = await w.step1(m, sa1, { password: Q2, ip: IPA });
      expectError(res, 401, 'unauthorized');
      answers.push(res);
    }
    w.at(65);
    const before = await w.auditCounts();
    const { res: refused, pending } = await w.step1(m, sa1, { ip: IPA });
    expectError(refused, 429, 'too_many_requests');
    expect(refused.headers['retry-after']).toBe('119');
    expect(pending).toBeUndefined();
    expect(await w.auditCounts()).toEqual(before);
    const other = await w.step1(m, sa1, { ip: IPB });
    expect(other.res.status).toBe(200);
    expect(other.res.body).toStrictEqual({ next: 'totp' });
    w.at(100);
    let nobodyLast;
    for (let n = 0; n < 5; n += 1) {
      nobodyLast = await step1Of(m, NOBODY, Q2, IPA);
      expectError(nobodyLast, 401, 'unauthorized');
    }
    const failed = (await w.auditEvents('staff.login_failed')).filter(
      (row) => row.object_id === sa1.account.id,
    );
    expect(failed).toHaveLength(6);
    // 3 log lines; the delay of 120 s at T0+64 has no audit row: the row of T0+4 is the row of
    // the window of SA1 (TC-R1-46-73).
    expect(eventsOf(m, 'staff_login_locked').map((line) => line.seconds)).toEqual([60, 120, 60]);
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(2);
    expectActor(locked[0] ?? {}, sa1.account, IPA, answers[4] as never);
    expect(locked[0]).toMatchObject({ object_type: 'staff_account', object_id: sa1.account.id });
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    expect(locked[1]).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_id: null,
      request_id: nobodyLast?.headers['x-request-id'],
    });
    expect(locked[1]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
  });

  it('TC-R1-46-41 the 20th wrong step 1 locks the account for 60 s', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    for (let n = 1; n <= 20; n += 1) {
      expectError((await w.step1(m, sa1, { password: Q2, ip: ipn(n) })).res, 401, 'unauthorized');
    }
    w.at(1);
    const refused = (await w.step1(m, sa1, { ip: IPA })).res;
    expectError(refused, 429, 'too_many_requests');
    expect(refused.headers['retry-after']).toBe('59');
    w.at(60);
    const ok = (await w.step1(m, sa1, { ip: IPA })).res;
    expect(ok.status).toBe(200);
    expect(ok.body).toStrictEqual({ next: 'totp' });
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(1);
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account', seconds: 60 });
  });

  it('TC-R1-46-41 (b) the IP limit of R1-07 stays, and it is not a login lock', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    for (let n = 1; n <= 20; n += 1) {
      const res = await step1Of(m, `nobody${String(n)}@prb.example.test`, Q2, IPA);
      expectError(res, 401, 'unauthorized');
    }
    const verified = calls.verify.length;
    expectError((await w.step1(m, sa1, { ip: IPA })).res, 429, 'too_many_requests');
    expect(calls.verify.length).toBe(verified);
    const locked = (await w.auditEvents('staff.login_locked')).filter(
      (row) => row.object_id === sa1.account.id,
    );
    expect(locked).toEqual([]);
    expect((await w.step1(m, sa1, { ip: IPB })).res.status).toBe(200);
  });

  it('TC-R1-46-42 staff step 1 gives the same 401 and the same 429 for a known and an unknown e-mail', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    const dummy = m.runtime().hasher.dummyHash;
    let known;
    for (let n = 0; n < 5; n += 1) {
      known = (await w.step1(m, sa1, { password: Q2, ip: IPA })).res;
      expectError(known, 401, 'unauthorized');
    }
    let unknown;
    for (const email of [
      'Nobody@PRB.example.test',
      'Nobody@PRB.example.test',
      'Nobody@PRB.example.test',
      ' nobody@prb.example.test',
      ' nobody@prb.example.test',
    ]) {
      unknown = await step1Of(m, email, Q2, IPA);
      expectError(unknown, 401, 'unauthorized');
    }
    if (known === undefined || unknown === undefined) throw new Error('no answer');
    expect(headerNames(known)).toEqual(headerNames(unknown));
    expect(known.headers['retry-after']).toBeUndefined();
    expect(unknown.headers['retry-after']).toBeUndefined();

    calls.verify.length = 0;
    w.at(10);
    const answers = [
      (await w.step1(m, sa1, { password: Q2, ip: IPA })).res,
      await step1Of(m, NOBODY, Q2, IPA),
      (await w.step1(m, sa1, { ip: IPA })).res,
    ];
    for (const res of answers) {
      expectError(res, 429, 'too_many_requests');
      expect(res.headers['retry-after']).toBe('50');
      expect(headerNames(res)).toEqual(headerNames(answers[0] ?? res));
      expect(setCookiesOf(res)).toEqual([]);
    }
    expect(calls.verify).toEqual([dummy, dummy, dummy]);
  });

  it('TC-R1-46-34 (staff) a stopped Redis gives 500 and runs no hash', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    await w.stopRedis();
    const { res } = await w.step1(m, sa1, { ip: IPA });
    expectError(res, 500, 'internal_error');
    expect(setCookiesOf(res)).toEqual([]);
    expect(calls.verify).toHaveLength(0);
    const errors = eventsOf(m, 'staff_login_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toHaveProperty('errorName');
    expect(m.logs.text).not.toContain('sa1@prb.example.test');
    expectNoSecret(m.logs.text, [Q1]);
  });

  it('TC-R1-46-50 (staff) each path runs exactly 1 verify and makes no hash', async () => {
    const w = world();
    w.configure({ STAFF_LOGIN_IP_LIMIT: '1000' });
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const calls = { hash: 0, verify: [] as string[] };
    const m = await w.m({ hasher: recordingHasher(calls) });
    const dummy = m.runtime().hasher.dummyHash;
    expect(dummy.slice(0, 31)).toBe(sa1.account.passwordHash.slice(0, 31));
    expect(dummy.slice(0, 31)).toBe('$argon2id$v=19$m=19456,t=2,p=1$');

    const one = async (send: () => Promise<{ status: number }>, status: number) => {
      const before = calls.verify.length;
      const res = await send();
      expect(res.status).toBe(status);
      expect(calls.verify.length).toBe(before + 1);
      return calls.verify.at(-1);
    };
    // (1) A known e-mail with a wrong password.
    expect(await one(async () => (await w.step1(m, sa1, { password: Q2, ip: IPA })).res, 401)).toBe(
      sa1.account.passwordHash,
    );
    // (2) An unknown e-mail.
    expect(await one(() => step1Of(m, NOBODY, Q2, IPA), 401)).toBe(dummy);
    // (3a), (3b) A delay of SA1 at IPB.
    for (let n = 0; n < 5; n += 1) {
      expect((await w.step1(m, sa1, { password: Q2, ip: IPB })).res.status).toBe(401);
    }
    expect(await one(async () => (await w.step1(m, sa1, { password: Q2, ip: IPB })).res, 429)).toBe(
      dummy,
    );
    expect(await one(async () => (await w.step1(m, sa1, { ip: IPB })).res, 429)).toBe(dummy);
    // (3c) A delay of an unknown e-mail at IPB.
    for (let n = 0; n < 5; n += 1) {
      expect((await step1Of(m, NOBODY, Q2, IPB)).status).toBe(401);
    }
    expect(await one(() => step1Of(m, NOBODY, Q2, IPB), 429)).toBe(dummy);
    // (3d) The account lock of PA1.
    for (let n = 1; n <= 20; n += 1) {
      expect((await w.step1(m, pa1, { password: Q2, ip: ipn(n) })).res.status).toBe(401);
    }
    expect(await one(async () => (await w.step1(m, pa1, { ip: IPC })).res, 429)).toBe(dummy);
    expect(calls.hash).toBe(0);

    const before = calls.verify.length;
    const answers = await Promise.all(
      Array.from(
        { length: 10 },
        async () => (await w.step1(m, sa1, { password: Q2, ip: IPB })).res,
      ),
    );
    for (const res of answers) expect(res.status).toBe(429);
    const added = calls.verify.slice(before);
    expect(added).toHaveLength(10);
    for (const stored of added) expect(stored).toBe(dummy);
    expect(calls.hash).toBe(0);
  });

  it('TC-R1-46-33 (staff) the login counters count the wrong tries, the new locks and the refused requests', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m({ telemetry });
    for (let n = 0; n < 5; n += 1) {
      expect((await w.step1(m, sa1, { password: Q2, ip: IPA })).res.status).toBe(401);
    }
    expect((await w.step1(m, sa1, { ip: IPA })).res.status).toBe(429);
    const { res, pending } = await w.step1(m, sa1, { ip: IPB });
    expect(res.status).toBe(200);
    if (pending === undefined || sa1.totpSecret === null) throw new Error('no pending cookie');
    for (const value of wrongCodes(sa1.totpSecret, w.step(), 2)) {
      const second = await m.send('post', SECOND_FACTOR, {
        body: { code: value },
        cookie: pending,
        ip: IPB,
      });
      expectError(second, 401, 'second_factor_invalid');
    }
    const points = (await memory.points())
      .filter((point) => point.metric.startsWith('prb.login.'))
      .map((point) => ({ metric: point.metric, attributes: point.attributes, sum: point.sum }));
    expect(points).toEqual(
      expect.arrayContaining([
        { metric: 'prb.login.failures', attributes: { group: 'staff', step: 'password' }, sum: 5 },
        {
          metric: 'prb.login.failures',
          attributes: { group: 'staff', step: 'second_factor' },
          sum: 2,
        },
        { metric: 'prb.login.locks', attributes: { group: 'staff', scope: 'account_ip' }, sum: 1 },
        { metric: 'prb.login.refused', attributes: { group: 'staff' }, sum: 1 },
      ]),
    );
    expect(points).toHaveLength(4);
  });

  it('TC-R1-46-40 (error after succeed) a right password that clears the delay and then fails records no lock', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    for (let n = 0; n < 4; n += 1) {
      const { res } = await w.step1(m, sa1, { password: Q2, ip: IPA });
      expectError(res, 401, 'unauthorized');
    }
    // The 5th take sets the delay, the right password clears it, then the pending store fails.
    const runtime = m.runtime();
    const create = runtime.pending.create.bind(runtime.pending);
    runtime.pending.create = () => Promise.reject(new Error('pending_failed'));
    try {
      const { res } = await w.step1(m, sa1, { ip: IPA });
      expectError(res, 500, 'internal_error');
    } finally {
      runtime.pending.create = create;
    }
    expect(await w.auditEvents('staff.login_locked')).toHaveLength(0);
    expect(eventsOf(m, 'staff_login_locked')).toHaveLength(0);
    // No delay is there: the next right password goes on.
    const { res } = await w.step1(m, sa1, { ip: IPA });
    expect(res.status).toBe(200);
  });

  it('TC-R1-46-73 (staff) an unknown e-mail writes at most 1 staff.login_locked row in the window', async () => {
    const w = world();
    const m = await w.m();
    for (let n = 0; n < 5; n += 1) {
      expectError(await step1Of(m, NOBODY, Q2, IPA), 401, 'unauthorized');
    }
    w.at(64);
    expectError(await step1Of(m, NOBODY, Q2, IPA), 401, 'unauthorized');
    expect(eventsOf(m, 'staff_login_locked').map((line) => line.seconds)).toEqual([60, 120]);
    const rows = await w.auditEvents('staff.login_locked');
    expect(rows.map((row) => row.new_value)).toStrictEqual([{ scope: 'account_ip', seconds: 60 }]);
    w.at(904);
    expectError(await step1Of(m, NOBODY, Q2, IPA), 401, 'unauthorized');
    expect(await w.auditEvents('staff.login_locked')).toHaveLength(2);
    const marks = await w.keys('staff:lim:m:*');
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatch(/^staff:lim:m:[0-9a-f]{64}$/);
    expect(await w.dump()).not.toContain('nobody');
  });
});
