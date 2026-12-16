// The login limit of the candidates (R1-46): a growing delay for 1 login subject and 1 IP address,
// a short lock of the account for all IP addresses, the same answers for a known and an unknown
// login, and 1 audit row account.login_locked for each new delay or lock.
import { describe, expect, it } from 'vitest';
import {
  P1,
  P2,
  P3,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionTokenOf,
  setCookiesOf,
  useAccountWorld,
} from './account-world.js';
import {
  IPA,
  IPB,
  candidateKeys,
  dummyOf,
  expectRefused,
  headerNames,
  ipn,
  loginFrom,
  recordingHasher,
  wrongLogin,
} from './login-lock-world.js';
import { withBlockedAudit } from './staff-world.js';

const world = useAccountWorld();
// P2 is the wrong password of A1 and the right password of A2: a wrong login of A2 uses P3.
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const LOCKED = 'account.login_locked';

async function setUp(options: { a2?: boolean } = {}) {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  const a2 = options.a2 === true ? await w.seedA2() : undefined;
  const calls = { hash: 0, verify: [] as string[] };
  const c = await w.c({ hasher: recordingHasher(calls) });
  return { w, a1, a2, c, calls };
}

describe('the login limit of the candidates', () => {
  it('TC-R1-46-20 a pair delay does not stop the owner on another IP address', async () => {
    const { w, c } = await setUp();
    for (let i = 0; i < 5; i += 1) {
      expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    }
    w.at(1);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 59);
    const other = await loginFrom(c, '9876500001', P1, IPB);
    expect(other.status).toBe(200);
    sessionTokenOf(other);
    expect(await w.auditEvents(LOCKED)).toHaveLength(1);
  });

  it('TC-R1-46-21 the delay grows 60, 120, 240, 480, 900; each new delay writes 1 log line, and 1 audit row in each window', async () => {
    const { w, a1, c } = await setUp();
    const counts = await w.auditCounts();
    const wrongAt = async (seconds: number) => {
      w.at(seconds);
      expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    };
    for (const seconds of [0, 1, 2, 3, 4]) await wrongAt(seconds);
    w.at(63);
    expectRefused(await wrongLogin(c, '9876500001', IPA), 1);
    for (const seconds of [64, 184, 424, 904, 1804]) await wrongAt(seconds);
    w.at(2703);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 1);
    w.at(2704);
    expect((await loginFrom(c, '9876500001', P1, IPA)).status).toBe(200);
    await wrongAt(2705);
    const keys = candidateKeys(w, `account:${a1.id}`, IPA);
    expect(await w.redis.hget(keys.pair, 'delayedUntil')).toBeNull();

    expect(eventsOf(c, 'login_locked').map((line) => line.seconds)).toEqual([
      60, 120, 240, 480, 900, 900,
    ]);
    // The rows of T0+4, T0+904 and T0+1804: the mark of a window lasts 900 s (TC-R1-46-73).
    const rows = await w.auditEvents(LOCKED);
    expect(rows.map((row) => row.new_value)).toEqual(
      [60, 900, 900].map((seconds) => ({ scope: 'account_ip', seconds })),
    );
    expect(await w.auditCounts()).toEqual({ event: counts.event + 3, change: counts.change });
  });

  it('TC-R1-46-22 the 20th try from all IP addresses locks the account for 60 s', async () => {
    const { w, c } = await setUp();
    let twentieth = '';
    for (let n = 1; n <= 20; n += 1) {
      const res = await wrongLogin(c, '9876500001', ipn(n));
      expectError(res, 401, 'unauthorized');
      twentieth = String(res.headers['x-request-id']);
    }
    w.at(1);
    expectRefused(await loginFrom(c, '9876500001', P1, ipn(21)), 59);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 59);
    w.at(59);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 1);
    w.at(60);
    expect((await loginFrom(c, '9876500001', P1, IPA)).status).toBe(200);
    const rows = await w.auditEvents(LOCKED);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      new_value: { scope: 'account', seconds: 60 },
      request_id: twentieth,
    });
    for (const key of await w.keys('login:lim:p:*')) {
      expect(await w.redis.hget(key, 'delayedUntil')).toBeNull();
    }
  });

  it('TC-R1-46-22 (b) a wrong login after the end of the account lock sets a new lock', async () => {
    const { w, c } = await setUp();
    for (let n = 1; n <= 20; n += 1) {
      expectError(await wrongLogin(c, '9876500001', ipn(n)), 401, 'unauthorized');
    }
    w.at(60);
    expectError(await wrongLogin(c, '9876500001', ipn(21)), 401, 'unauthorized');
    // 2 log lines, and 1 audit row in the window (TC-R1-46-73).
    expect(eventsOf(c, 'login_locked').filter((line) => line.scope === 'account')).toHaveLength(2);
    const rows = await w.auditEvents(LOCKED);
    expect(rows.map((row) => row.new_value)).toEqual([{ scope: 'account', seconds: 60 }]);
    w.at(61);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 59);
    for (const key of await w.keys('login:lim:p:*')) {
      expect(await w.redis.hget(key, 'delayedUntil')).toBeNull();
    }
  });

  it('TC-R1-46-23 the window is 900 s from the last try', async () => {
    const { w, c } = await setUp();
    for (let i = 0; i < 4; i += 1) {
      expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    }
    w.at(899);
    expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    w.at(900);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 59);
  });

  it('TC-R1-46-23 (b) a try 900 s after the last try is try 1 of a new window', async () => {
    const { w, c } = await setUp();
    for (let i = 0; i < 4; i += 1) {
      expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    }
    w.at(900);
    expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    w.at(901);
    expect((await loginFrom(c, '9876500001', P1, IPA)).status).toBe(200);
  });

  it('TC-R1-46-24 a wrong password and an unknown login give the same 401, also on the try that sets the delay', async () => {
    const { c, calls } = await setUp();
    const answers = new Map<string, Awaited<ReturnType<typeof wrongLogin>>[]>();
    for (const login of ['9876500001', '9876500003']) {
      const list = [];
      for (let i = 0; i < 5; i += 1) list.push(await wrongLogin(c, login, IPA));
      answers.set(login, list);
    }
    const compared = ['9876500001', '9876500003'].flatMap((login) => {
      const list = answers.get(login) ?? [];
      return [list[0], list[4]];
    });
    const names = compared.map((res) => {
      if (res === undefined) throw new Error('no answer');
      expectError(res, 401, 'unauthorized');
      expect(res.headers['retry-after']).toBeUndefined();
      return headerNames(res);
    });
    for (const list of names) expect(list).toEqual(names[0]);
    expect(calls.verify).toHaveLength(10);
  });

  it('TC-R1-46-25 a refused login gets the same 429 after 1 verify of the dummy hash', async () => {
    const { w, a2, c, calls } = await setUp({ a2: true });
    if (a2 === undefined) throw new Error('no A2');
    for (const login of ['9876500001', '9876500003']) {
      for (let i = 0; i < 5; i += 1) await wrongLogin(c, login, IPA);
    }
    for (let n = 1; n <= 20; n += 1) await loginFrom(c, '9876500002', P3, ipn(n));
    for (let n = 21; n <= 40; n += 1) await wrongLogin(c, '9876500004', ipn(n));
    calls.verify.length = 0;
    const counts = await w.auditCounts();
    const dummy = dummyOf(c);

    w.at(10);
    const refused = [
      await loginFrom(c, '9876500001', P2, IPA),
      await loginFrom(c, '9876500003', P2, IPA),
      await loginFrom(c, '9876500001', P1, IPA),
      // P2 is the right password of A2.
      await loginFrom(c, '9876500002', P2, IPB),
      await loginFrom(c, '9876500004', P2, IPB),
    ];
    const first = refused[0];
    if (first === undefined) throw new Error('no answer');
    for (const res of refused) {
      expectRefused(res, 50);
      expect(headerNames(res)).toEqual(headerNames(first));
    }
    expect(calls.verify).toEqual([dummy, dummy, dummy, dummy, dummy]);
    expect(await w.auditCounts()).toEqual(counts);

    w.at(60);
    expectError(await wrongLogin(c, '9876500001', IPA), 401, 'unauthorized');
    w.at(61);
    expectRefused(await loginFrom(c, '9876500001', P1, IPA), 119);
  });

  it('TC-R1-46-31 a new lock writes 1 audit row with the account or an anonymous actor, and a refused login writes none', async () => {
    const { w, a1, a2, c } = await setUp({ a2: true });
    if (a2 === undefined) throw new Error('no A2');
    const changes = (await w.auditChanges()).length;

    // (a) The account as the actor.
    for (let i = 0; i < 5; i += 1) await wrongLogin(c, 'WBPRB26R0000001', IPA);
    let rows = await w.auditEvents(LOCKED);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_role: 'candidate',
      actor_id: a1.id,
      object_type: 'candidate_account',
      object_id: a1.id,
      ip: IPA,
      device: UA,
      new_value: { scope: 'account_ip', seconds: 60 },
    });
    w.at(1);
    for (let i = 0; i < 3; i += 1) {
      expectRefused(await wrongLogin(c, 'WBPRB26R0000001', IPA), 59);
    }
    expect(await w.auditEvents(LOCKED)).toHaveLength(1);

    // (b) No account: an anonymous actor and no login text.
    w.at(0);
    for (let i = 0; i < 5; i += 1) await wrongLogin(c, '9876500003', IPA);
    rows = await w.auditEvents(LOCKED);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      actor_role: 'anonymous',
      actor_id: null,
      object_id: null,
      new_value: { scope: 'account_ip', seconds: 60 },
    });
    expect(JSON.stringify(rows[1])).not.toContain('9876500003');

    // (c) The account lock, then a try that sets both.
    for (let n = 1; n <= 5; n += 1) {
      for (let i = 0; i < 4; i += 1) {
        expectError(await loginFrom(c, '9876500002', P3, ipn(n)), 401, 'unauthorized');
      }
    }
    const ofA2 = async () => (await w.auditEvents(LOCKED)).filter((row) => row.object_id === a2.id);
    expect((await ofA2()).map((row) => row.new_value)).toEqual([{ scope: 'account', seconds: 60 }]);
    w.at(60);
    const both = await loginFrom(c, '9876500002', P3, ipn(5));
    expectError(both, 401, 'unauthorized');
    // The new account lock has its log line; its audit row was written at T0 (TC-R1-46-73).
    const a2Rows = await ofA2();
    expect(a2Rows.map((row) => row.new_value)).toEqual([
      { scope: 'account', seconds: 60 },
      { scope: 'account_ip', seconds: 60 },
    ]);
    expect(a2Rows[1]?.request_id).toBe(both.headers['x-request-id']);
    const bothLines = eventsOf(c, 'login_locked').filter(
      (line) => line.requestId === both.headers['x-request-id'],
    );
    expect(bothLines.map((line) => line.scope)).toEqual(['account_ip', 'account']);

    // (d) A failed audit write of a new delay gives 500, and the delay stays. A1 has the audit
    // row of its window (a), so the test uses a login text with no row yet.
    await withBlockedAudit(w, LOCKED, async () => {
      for (let i = 0; i < 4; i += 1) {
        expectError(await wrongLogin(c, '9876500004', IPB), 401, 'unauthorized');
      }
      expectError(await wrongLogin(c, '9876500004', IPB), 500, 'internal_error');
    });
    const errors = eventsOf(c, 'login_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toHaveProperty('errorName');
    for (const key of ['loginMasked', 'password', 'ip']) expect(errors[0]).not.toHaveProperty(key);
    expectError(await wrongLogin(c, '9876500004', IPB), 429, 'too_many_requests');
    expect(await w.auditChanges()).toHaveLength(changes);
  });

  it('TC-R1-46-34 (candidate) a stopped Redis gives 500 and runs no hash', async () => {
    const { w, c, calls } = await setUp();
    await w.ra.stopServer();
    try {
      const res = await loginFrom(c, '9876500001', P1, IPA);
      expectError(res, 500, 'internal_error');
      for (const text of setCookiesOf(res)) expect(text).not.toMatch(/^__Host-prb_session=/);
      expect(calls.verify).toHaveLength(0);
      const errors = eventsOf(c, 'login_error');
      expect(errors).toHaveLength(1);
      expect(errors[0]).toHaveProperty('errorName');
      expect(c.logs.text).not.toContain('9876500001');
      expectNoSecret(c.logs.text, [P1]);
    } finally {
      await w.ra.startServer();
    }
  });

  it('TC-R1-46-73 (candidate) at most 1 audit row for each subject, scope and window; each lock keeps its log line', async () => {
    const { w, a1, c } = await setUp();
    const rowsOf = async (scope: string) =>
      (await w.auditEvents(LOCKED)).filter(
        (row) => (row.new_value as { scope: string }).scope === scope,
      );
    // A login text with no account: the delay of 60 s, then of 120 s: 2 log lines, 1 row.
    for (let i = 0; i < 5; i += 1) {
      expectError(await wrongLogin(c, '9876500003', IPA), 401, 'unauthorized');
    }
    w.at(64);
    expectError(await wrongLogin(c, '9876500003', IPA), 401, 'unauthorized');
    expect(eventsOf(c, 'login_locked').map((line) => line.seconds)).toEqual([60, 120]);
    expect(await rowsOf('account_ip')).toHaveLength(1);
    expect((await rowsOf('account_ip'))[0]).toMatchObject({ object_id: null });
    // The account lock of A1 at T0+64 and again at T0+124: 2 log lines, 1 row.
    for (let n = 1; n <= 20; n += 1) {
      expectError(await wrongLogin(c, '9876500001', ipn(n)), 401, 'unauthorized');
    }
    w.at(124);
    expectError(await wrongLogin(c, '9876500001', ipn(21)), 401, 'unauthorized');
    const accountLines = () =>
      eventsOf(c, 'login_locked').filter((line) => line.scope === 'account');
    expect(accountLines()).toHaveLength(2);
    expect(await rowsOf('account')).toHaveLength(1);
    expect((await rowsOf('account'))[0]).toMatchObject({ object_id: a1.id });
    // The mark of the window ends 900 s after its row (T0+964): the next lock writes a row.
    w.at(963);
    expectError(await wrongLogin(c, '9876500001', ipn(22)), 401, 'unauthorized');
    expect(accountLines()).toHaveLength(3);
    expect(await rowsOf('account')).toHaveLength(1);
    w.at(1023);
    expectError(await wrongLogin(c, '9876500001', ipn(23)), 401, 'unauthorized');
    expect(accountLines()).toHaveLength(4);
    expect(await rowsOf('account')).toHaveLength(2);
    // The marks are keyed hashes: no login text in Redis.
    const marks = await w.keys('login:lim:m:*');
    expect(marks).toHaveLength(2);
    for (const name of marks) expect(name).toMatch(/^login:lim:m:[0-9a-f]{64}$/);
    expect(await w.dump()).not.toContain('9876500003');
  });
});
