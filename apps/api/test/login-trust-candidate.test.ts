// The trusted devices of the candidate login (R1-70): a device that signed in before logs in during
// an account lock of R1-46. The trust skips only the account lock: the pair delay, the bot check
// and the password check still apply, a trusted try is a try, and a cookie gives no signal that an
// account exists.
import {
  createTelemetryMemory,
  startTelemetry,
  type Telemetry,
  type TelemetryMemory,
} from '@prb/telemetry';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { makeTrustValue, TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import {
  sendOf,
  solutionOf,
  registrationFlow,
  type FlowContext,
  type Send,
} from './account-flows.js';
import {
  P1,
  P2,
  P3,
  SESSION,
  SESSION_COOKIE,
  TELEMETRY_OFF,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionTokenOf,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import {
  IPA,
  IPB,
  IPC,
  candidateKeys,
  dummyOf,
  expectRefused,
  headerNames,
  ipn,
  recordingHasher,
  runtimeOf,
} from './login-lock-world.js';
import {
  TRUST_RECORD_KEY,
  TRUST_SET_COOKIE,
  jar,
  lock,
  loginOn,
  redisCommands,
  sendOn,
  tokenOfValue,
  trustOf,
  type Jar,
} from './login-trust-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const A1_LOGIN = '9876500001';
const A2_LOGIN = '9876500002';
const LOCKED = 'account.login_locked';
// P2 is the right password of A2 (account-world.ts): a wrong login of A2 uses P3.

async function setUp(
  options: { a2?: boolean; telemetry?: Telemetry; config?: Record<string, string> } = {},
) {
  const w = world();
  w.configure({ ...BOT_FREE, ...options.config });
  const a1 = await w.seedA1();
  const a2 = options.a2 === true ? await w.seedA2() : undefined;
  const calls = { hash: 0, verify: [] as string[] };
  const c = await w.c({
    hasher: recordingHasher(calls),
    ...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
  });
  return { w, a1, a2, c, calls };
}

// A normal sign-in on the device at w.at(at) (default T0-3600). Gives the trust value (TA1 of the
// test-case file for A1 on D1).
async function signIn(
  c: ApiApp,
  w: AccountWorld,
  device: Jar,
  login: string,
  password: string,
  ip: string,
  at = -3600,
): Promise<string> {
  w.at(at);
  const res = await loginOn(c, device, login, password, ip);
  expect(res.status).toBe(200);
  const value = trustOf(res);
  if (value === undefined) throw new Error('no trust cookie');
  return value;
}

// The body of an answer with no requestId.
function bodyOf(res: request.Response): unknown {
  const body = { ...(res.body as Record<string, unknown>) };
  delete body.requestId;
  return body;
}

// The row count of each table of prb_central (1 fixed query: the counts come from query_to_xml).
async function rowCounts(w: AccountWorld): Promise<Record<string, number>> {
  return w.central(async (client) => {
    const result = await client.query<{ name: string; n: number }>(
      "select table_schema || '.' || table_name as name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', table_schema, table_name), false, true, '')))[1]::text::int as n from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema') order by 1",
    );
    return Object.fromEntries(result.rows.map(({ name, n }) => [name, n]));
  });
}

// The points of prb.login.trusted of the candidate group.
async function trustedPoints(memory: TelemetryMemory) {
  return (await memory.points())
    .filter(
      (point) => point.service === 'prb-api-candidate' && point.metric === 'prb.login.trusted',
    )
    .map(({ attributes, sum }) => ({ attributes, sum }));
}

// A value with 1 character changed at the position (another character of the base64url set).
function changedAt(value: string, at: number): string {
  const next = value.charAt(at) === 'A' ? 'B' : 'A';
  return `${value.slice(0, at)}${next}${value.slice(at + 1)}`;
}

describe('the trusted devices of the candidate login', () => {
  it('TC-R1-70-20 only a successful login sets the trust cookie', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    w.at(0);
    // (a) to (d): no trust cookie.
    const wrong = await loginOn(c, d1, A1_LOGIN, P2, IPA);
    expectError(wrong, 401, 'unauthorized');
    const unknown = await loginOn(c, d1, '9876500003', P1, IPA);
    expectError(unknown, 401, 'unauthorized');
    const evil = await sendOn(c, d1, 'post', SESSION, {
      body: { login: A1_LOGIN, password: P1 },
      ip: IPA,
      origin: 'https://evil.example',
    });
    expect(evil.status).toBe(403);
    const bad = await sendOn(c, d1, 'post', SESSION, { body: { login: A1_LOGIN }, ip: IPA });
    expectError(bad, 400, 'bad_request');
    for (const res of [wrong, unknown, evil, bad]) expect(trustOf(res)).toBeUndefined();

    // (e) A successful login: 1 trust cookie, no PostgreSQL row.
    const counts = await w.auditCounts();
    const rows = await rowCounts(w);
    const ok = await loginOn(c, d1, A1_LOGIN, P1, IPA);
    expect(ok.status).toBe(200);
    expect(ok.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    sessionTokenOf(ok);
    const trusts = setCookiesOf(ok).filter((text) => text.startsWith(`${TRUST_COOKIE}=`));
    expect(trusts).toHaveLength(1);
    expect(trusts[0]).toMatch(TRUST_SET_COOKIE);
    expect(trusts[0]).not.toContain('Domain');
    expect(await w.auditCounts()).toEqual(counts);
    expect(await rowCounts(w)).toEqual(rows);
    expect(
      (await w.keys('login:trust:*')).filter((key) => TRUST_RECORD_KEY.test(key)),
    ).toHaveLength(1);

    // (f) A login that the bot check refuses (the IP address has used its 1 free request).
    w.configure({ BOT_CHECK_IP_FREE: '1' });
    const guarded = await w.c();
    await guarded.send('post', SESSION, { body: { login: '9876500003', password: P2 }, ip: IPB });
    const refused = await guarded.send('post', SESSION, {
      body: { login: A1_LOGIN, password: P1 },
      ip: IPB,
    });
    expectError(refused, 428, 'bot_check_required');
    expect(trustOf(refused)).toBeUndefined();
  });

  it('TC-R1-70-20 (g) registration step 3 sets no trust cookie', async () => {
    const w = world();
    w.configure(BOT_FREE);
    await w.startW();
    const o = await w.o();
    const c = await w.c();
    const answers: { path: string; cookies: string[] }[] = [];
    const record =
      (send: Send): Send =>
      async (method, path, options) => {
        const answer = await send(method, path, options);
        const value = answer.headers['set-cookie'];
        const cookies = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
        answers.push({ path, cookies: cookies.map(String) });
        return answer;
      };
    let clock = 0;
    const ctx: FlowContext = {
      w,
      c: record(sendOf(c)),
      o: sendOf(o),
      pause: (seconds) => {
        clock += seconds;
        w.at(clock);
        return Promise.resolve();
      },
    };
    await registrationFlow(ctx);
    const registration = answers.filter((answer) => answer.path.includes('/registration/'));
    expect(registration.length).toBeGreaterThanOrEqual(3);
    for (const answer of registration) {
      for (const text of answer.cookies) expect(text.startsWith(`${TRUST_COOKIE}=`)).toBe(false);
    }
  });

  it('TC-R1-70-21 a trusted device logs in during an account lock', async () => {
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    try {
      const { w, a1, c, calls } = await setUp({ telemetry });
      const d1 = jar();
      const d2 = jar();
      const ta1 = await signIn(c, w, d1, A1_LOGIN, P1, IPA);
      await lock(c, w, A1_LOGIN);
      const counts = await w.auditCounts();
      w.at(1);
      expectRefused(await loginOn(c, d2, A1_LOGIN, P1, IPB), 59);

      calls.verify.length = 0;
      const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
      sessionTokenOf(res);
      const next = trustOf(res);
      if (next === undefined) throw new Error('no new trust');
      expect(next).not.toBe(ta1);
      expect(calls.verify).toEqual([a1.passwordHash]);

      const lines = eventsOf(c, 'login_lock_trusted');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ accountId: a1.id, requestId: res.headers['x-request-id'] });
      for (const key of ['ip', 'loginMasked', 'cookie', 'token']) {
        expect(lines[0]).not.toHaveProperty(key);
      }
      expectNoSecret(c.logs.text, [ta1, next, tokenOfValue(ta1), tokenOfValue(next)]);
      expect(await trustedPoints(memory)).toEqual([{ attributes: { group: 'candidate' }, sum: 1 }]);
      expect(await w.auditCounts()).toEqual(counts);

      // The successful login ended the lock.
      expect((await loginOn(c, d2, A1_LOGIN, P1, IPB)).status).toBe(200);

      // A new lock: the saved TA1 is no longer valid (the login replaced it).
      await lock(c, w, A1_LOGIN, { first: 21, at: 2 });
      w.at(3);
      const replay = jar({ [TRUST_COOKIE]: ta1 });
      expectRefused(await loginOn(c, replay, A1_LOGIN, P1, IPA), 59);
    } finally {
      await telemetry.shutdown();
    }
  });

  it('TC-R1-70-22 a wrong password with a trust counts, and the 5th ends the trust', async () => {
    const { w, a1, c, calls } = await setUp();
    const d1 = jar();
    const d2 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    await lock(c, w, A1_LOGIN);
    const lockedBefore = eventsOf(c, 'login_locked').length;
    const rowsBefore = (await w.auditEvents(LOCKED)).length;

    for (let s = 1; s <= 5; s += 1) {
      w.at(s);
      expectError(await loginOn(c, d1, A1_LOGIN, P2, IPA), 401, 'unauthorized');
    }
    const locked = eventsOf(c, 'login_locked').slice(lockedBefore);
    expect(locked.filter((line) => line.scope === 'account')).toHaveLength(5);
    expect(locked.filter((line) => line.scope === 'account_ip')).toHaveLength(1);
    expect(locked).toHaveLength(6);
    const rows = (await w.auditEvents(LOCKED)).slice(rowsBefore);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      new_value: { scope: 'account_ip', seconds: 60 },
      actor_role: 'candidate',
      actor_id: a1.id,
    });
    const revoked = eventsOf(c, 'login_trust_revoked');
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({ accountId: a1.id, by: 'trusted_failures' });

    const dummy = dummyOf(c);
    const tries: [number, Jar, string, number][] = [
      [6, d1, IPA, 59],
      [7, d1, IPB, 58],
      [8, d2, IPC, 57],
    ];
    for (const [at, device, ip, retry] of tries) {
      w.at(at);
      calls.verify.length = 0;
      expectRefused(await loginOn(c, device, A1_LOGIN, P1, ip), retry);
      expect(calls.verify).toEqual([dummy]);
    }
  });

  it('TC-R1-70-23 the trusted-try limit ends a trust after 5 wrong tries, with no signal', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    await lock(c, w, A1_LOGIN);
    w.at(1);
    for (let n = 31; n <= 34; n += 1) {
      expectError(await loginOn(c, d1, A1_LOGIN, P2, ipn(n)), 401, 'unauthorized');
    }
    const ok = await loginOn(c, d1, A1_LOGIN, P1, ipn(35));
    expect(ok.status).toBe(200);
    expect(trustOf(ok)).toBeDefined();
  });

  it('TC-R1-70-23 (run 2) the 5th wrong try ends the trust', async () => {
    const { w, a1, c } = await setUp({ a2: true });
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    await lock(c, w, A1_LOGIN);
    w.at(1);
    let fifth: request.Response | undefined;
    for (let n = 31; n <= 35; n += 1) {
      fifth = await loginOn(c, d1, A1_LOGIN, P2, ipn(n));
      expectError(fifth, 401, 'unauthorized');
    }
    if (fifth === undefined) throw new Error('no answer');
    const revoked = eventsOf(c, 'login_trust_revoked');
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({ accountId: a1.id, by: 'trusted_failures' });
    // The trusted wrong tries at T0+1 set a new account lock to T0+61.
    w.at(2);
    const res = await loginOn(c, d1, A1_LOGIN, P1, ipn(36));
    expectRefused(res, 59);
    expect(trustOf(res)).toBeUndefined();

    // The 5th 401 and a 401 with no cookie (A2, no lock) are equal.
    const plain = await c.send('post', SESSION, { body: { login: A2_LOGIN, password: P3 } });
    expect(plain.status).toBe(fifth.status);
    expect(headerNames(plain)).toEqual(headerNames(fifth));
    expect(bodyOf(plain)).toEqual(bodyOf(fifth));
  });

  it('TC-R1-70-24 the bot check still applies to a trusted login', async () => {
    const { w, a1, c, calls } = await setUp({
      config: { BOT_CHECK_IP_FREE: '1', BOT_CHECK_DEVICE_FREE: '1000' },
    });
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    await lock(c, w, A1_LOGIN);
    // 1 request of IPA before: the free request of the address.
    await c.send('post', SESSION, { body: { login: '9876500003', password: P2 }, ip: IPA });
    w.at(1);
    const key = candidateKeys(w, `account:${a1.id}`, IPA).account;
    const state = await w.redis.hgetall(key);
    calls.verify.length = 0;
    const spy = redisCommands(c);
    try {
      const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
      expectError(res, 428, 'bot_check_required');
      expect(await w.redis.hgetall(key)).toEqual(state);
      expect(calls.verify).toEqual([]);
      expect(trustOf(res)).toBeUndefined();
      expect(spy.trustCount()).toBe(0);
    } finally {
      spy.restore();
    }
    const solved = await sendOn(c, d1, 'post', SESSION, {
      body: { login: A1_LOGIN, password: P1, botCheck: await solutionOf(sendOf(c), 'login') },
      ip: IPA,
    });
    expect(solved.status).toBe(200);
    sessionTokenOf(solved);
    expect(trustOf(solved)).toBeDefined();
  });

  it('TC-R1-70-25 a trust of another account does not pass the lock', async () => {
    const { w, a1, c, calls } = await setUp({ a2: true });
    const d1 = jar();
    const d3 = jar();
    await signIn(c, w, d3, A2_LOGIN, P2, IPB);
    const ta1 = await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    await lock(c, w, A1_LOGIN);
    w.at(1);
    const key = candidateKeys(w, `account:${a1.id}`, IPA).account;
    const dummy = dummyOf(c);
    const plain = await c.send('post', SESSION, {
      body: { login: A1_LOGIN, password: P1 },
      ip: IPC,
    });
    expectRefused(plain, 59);
    // (a) and (b): D3 with the trust of A2.
    for (const password of [P1, P2]) {
      calls.verify.length = 0;
      const res = await loginOn(c, d3, A1_LOGIN, password, IPB);
      expectRefused(res, 59);
      expect(headerNames(res)).toEqual(headerNames(plain));
      expect(calls.verify).toEqual([dummy]);
      expect(await w.redis.hget(key, 'count')).toBe('20');
      expect(trustOf(res)).toBeUndefined();
    }
    // (c) D1 logs in A2: D1 gets a trust of A2.
    const other = await loginOn(c, d1, A2_LOGIN, P2, IPA);
    expect(other.status).toBe(200);
    expect(trustOf(other)).toBeDefined();
    // (d) D1 now has no trust of A1.
    w.at(2);
    expectRefused(await loginOn(c, d1, A1_LOGIN, P1, IPA), 58);
    // (e) The saved TA1 is still valid.
    w.at(3);
    const saved = jar({ [TRUST_COOKIE]: ta1 });
    expect((await loginOn(c, saved, A1_LOGIN, P1, IPA)).status).toBe(200);
    // TA2 stayed valid.
    await lock(c, w, A2_LOGIN, { first: 41, at: 10, password: P3 });
    w.at(11);
    expect((await loginOn(c, d3, A2_LOGIN, P2, IPB)).status).toBe(200);
  });

  it('TC-R1-70-26 (a) a trust is valid until the end of its life', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA, 30 - 2592000);
    await lock(c, w, A1_LOGIN);
    w.at(29.999);
    const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
    expect(res.status).toBe(200);
    expect(trustOf(res)).toBeDefined();
  });

  it('TC-R1-70-26 (b) a trust ends at the end of its life', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA, 30 - 2592000);
    await lock(c, w, A1_LOGIN);
    w.at(30);
    const res = await loginOn(c, d1, A1_LOGIN, P1, IPA);
    expectRefused(res, 30);
    expect(trustOf(res)).toBeUndefined();
  });

  it('TC-R1-70-26 (c) a new sign-in gives a new full life', async () => {
    const { w, c } = await setUp();
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA, 30 - 2592000);
    await signIn(c, w, d1, A1_LOGIN, P1, IPA, -86400);
    await lock(c, w, A1_LOGIN);
    w.at(30);
    expect((await loginOn(c, d1, A1_LOGIN, P1, IPA)).status).toBe(200);
  });

  it('TC-R1-70-27 a forged or malformed trust cookie is a request with no trust cookie', async () => {
    const { w, c, calls } = await setUp();
    const d1 = jar();
    const ta1 = await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    const session = d1.get(SESSION_COOKIE) ?? '';
    await lock(c, w, A1_LOGIN);
    w.at(1);
    const forged = makeTrustValue('another-key-of-the-test').value;
    const headers: (string | undefined)[] = [
      undefined,
      `${TRUST_COOKIE}=${changedAt(ta1, 5)}`,
      `${TRUST_COOKIE}=${changedAt(ta1, 60)}`,
      `${TRUST_COOKIE}=${ta1.slice(1)}`,
      `${TRUST_COOKIE}=${'A'.repeat(4096)}`,
      `${TRUST_COOKIE}=`,
      `prb_trust=${ta1}`,
      `__Host-prb_staff_trust=${ta1}`,
      `${TRUST_COOKIE}=${session}`,
      `${TRUST_COOKIE}=${forged}`,
      `${TRUST_COOKIE}=${ta1}; ${TRUST_COOKIE}=${forged}`,
      `${TRUST_COOKIE}=${forged}; ${TRUST_COOKIE}=${ta1}`,
    ];
    const dummy = dummyOf(c);
    let first: { names: string[]; commands: unknown[] } | undefined;
    for (const cookie of headers) {
      calls.verify.length = 0;
      const spy = redisCommands(c);
      let res: request.Response;
      try {
        res = await c.send('post', SESSION, {
          body: { login: A1_LOGIN, password: P1 },
          ip: IPA,
          ...(cookie === undefined ? {} : { cookie }),
        });
      } finally {
        spy.restore();
      }
      expectRefused(res, 59);
      expect(trustOf(res)).toBeUndefined();
      expect(calls.verify).toEqual([dummy]);
      // No check of a trust: the same Redis commands as a request with no trust cookie.
      expect(spy.trustScripts()).toBe(0);
      const seen = { names: headerNames(res), commands: [...spy.list] };
      first ??= seen;
      expect(seen).toEqual(first);
    }
    expect((await loginOn(c, d1, A1_LOGIN, P1, IPA)).status).toBe(200);
  });

  it('TC-R1-70-28 a trust cookie gives no signal that an account exists', async () => {
    const { w, c, calls } = await setUp({ a2: true });
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA);
    await lock(c, w, A2_LOGIN, { password: P3 });
    await lock(c, w, '9876500003');
    const dummy = dummyOf(c);
    // The scripts of the trust are loaded in Redis, so that each request sends the same commands.
    await runtimeCheck(c);
    w.at(10);
    const none = jar();
    const refused: [Jar, string, string][] = [
      [d1, '9876500003', P1],
      [d1, A2_LOGIN, P2],
      [none, '9876500003', P2],
      [d1, '9876500003', P2],
    ];
    const lists: unknown[][] = [];
    let names: string[] | undefined;
    for (const [device, login, password] of refused) {
      calls.verify.length = 0;
      const spy = redisCommands(c);
      let res: request.Response;
      try {
        res = await loginOn(c, device, login, password, IPA);
      } finally {
        spy.restore();
      }
      expectRefused(res, 50);
      expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
      names ??= headerNames(res);
      expect(headerNames(res)).toEqual(names);
      expect(trustOf(res)).toBeUndefined();
      expect(calls.verify).toEqual([dummy]);
      lists.push(spy.list.map(({ name, keys }) => ({ name, keys })));
    }
    expect(lists[0]).toEqual(lists[1]);

    w.at(100);
    const wrong: [Jar, string, string][] = [
      [d1, '9876500004', P2],
      [d1, A2_LOGIN, P3],
      [none, '9876500004', P2],
    ];
    const answers: request.Response[] = [];
    for (const [device, login, password] of wrong) {
      calls.verify.length = 0;
      const res = await loginOn(c, device, login, password, IPB);
      expectError(res, 401, 'unauthorized');
      expect(calls.verify).toHaveLength(1);
      answers.push(res);
    }
    for (const res of answers) expect(bodyOf(res)).toEqual(bodyOf(answers[0] as request.Response));

    // TA1 did not change.
    await lock(c, w, A1_LOGIN, { first: 21, at: 200 });
    w.at(201);
    expect((await loginOn(c, d1, A1_LOGIN, P1, IPA)).status).toBe(200);
  });

  it('TC-R1-70-29 the trust is of the account, not of the login text', async () => {
    const { w, c, calls } = await setUp();
    const texts = ['+91 98765 00001', '+919876500001', 'wbprb26r0000001', 'WBPRB26R0000001'];
    for (const [index, text] of texts.entries()) {
      const base = index * 5000;
      const d1 = jar();
      await signIn(c, w, d1, A1_LOGIN, P1, IPA, base);
      await lock(c, w, A1_LOGIN, { at: base + 100 });
      w.at(base + 101);
      const res = await loginOn(c, d1, text, P1, IPA);
      expect(res.status, text).toBe(200);
      expect(trustOf(res)).toBeDefined();
    }
    const d1 = jar();
    await signIn(c, w, d1, A1_LOGIN, P1, IPA, 30000);
    calls.verify.length = 0;
    const spy = redisCommands(c);
    let res: request.Response;
    try {
      res = await loginOn(c, d1, '৯৮৭৬৫০০০০১', P1, IPA);
    } finally {
      spy.restore();
    }
    expectError(res, 400, 'bad_request');
    expect(calls.verify).toEqual([]);
    expect(spy.trustCount()).toBe(0);
    expect(trustOf(res)).toBeUndefined();
  });
});

// 1 check of a random token: Redis then has the script of the check.
async function runtimeCheck(c: ApiApp): Promise<void> {
  await runtimeOf(c).loginTrust.check(makeTrustValue('warm-up').token, {
    id: 'x',
    passwordHash: 'y',
  });
}
