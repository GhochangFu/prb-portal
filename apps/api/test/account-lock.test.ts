// The login limit and the rehash at the login (R1-06, changed by R1-46: 5 wrong tries from 1 IP
// address delay the login for 60 s; owner answer Q13). The limit state is only in Redis: a login and
// a log out write no PostgreSQL row, and a new delay writes 1 audit row. The rules are the same for
// a login text with no account.
import { hashPassword, verifyPassword } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { PasswordHasher } from '../src/account/account.runtime.js';
import { UUID_V4 } from './helpers.js';
import { candidateKeys } from './login-lock-world.js';
import {
  A1,
  A2,
  ARGON2,
  IPA,
  P1,
  P2,
  P3,
  SESSION,
  UA,
  countingHasher,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionTokenOf,
  useAccountWorld,
  type ApiApp,
  type AccountWorld,
  type Row,
  DEVICE_SET_COOKIE,
  SESSION_COOKIE,
  setCookiesOf,
  sessionCookiesOf,
} from './account-world.js';

const world = useAccountWorld();

const REDACTED_CHANGED = { redacted: true, changed: true };
const ARGON2_T1 = { memoryKib: 19456, timeCost: 1, parallelism: 1 };
const HASH_T2_PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';
const DELAY_SECONDS = 60;

function loginOf(app: ApiApp, login: string, password: string): Promise<request.Response> {
  return app.send('post', SESSION, { body: { login, password } });
}

// A 401 of a wrong login (no session cookie).
async function expectWrong(app: ApiApp, login: string, password = P2): Promise<void> {
  const res = await loginOf(app, login, password);
  expectError(res, 401, 'unauthorized');
}

// A 429 too_many_requests with the header Retry-After.
function expectLocked(res: request.Response, retryAfter: number): void {
  expectError(res, 429, 'too_many_requests');
  expect(res.headers['retry-after']).toBe(String(retryAfter));
  // The only cookie is the device cookie of the bot check (a new device): no session cookie.
  expect(setCookiesOf(res)).toEqual([expect.stringMatching(DEVICE_SET_COOKIE)]);
}

async function storedOf(
  w: AccountWorld,
  id: string,
): Promise<{ passwordHash: string; passwordChangedAt: Date }> {
  return w.central(async (c) => {
    const result = await c.query<{ password_hash: string; password_changed_at: Date }>(
      'select password_hash, password_changed_at from public.candidate_account where id = $1',
      [id],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no account');
    return { passwordHash: row.password_hash, passwordChangedAt: row.password_changed_at };
  });
}

// The count of rows of each table of the schema public of prb_central.
async function tableCounts(w: AccountWorld): Promise<Row[]> {
  return w.central(async (c) => {
    const result = await c.query<Row>(
      "select table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
    );
    return result.rows;
  });
}

// Deletes the login counters (a reset of the test, not a step of the portal). Returns the count
// of the account keys.
async function resetCounters(w: AccountWorld): Promise<number> {
  const accounts = await w.keys('login:lim:a:*');
  const keys = await w.keys('login:lim:*');
  if (keys.length > 0) await w.redis.del(...keys);
  return accounts.length;
}

describe('the rehash at the login', () => {
  it('TC-R1-06-43 a login makes the hash again when the settings are higher', async () => {
    const w = world();
    const a1 = await w.seedAccount({ ...A1, argon2: ARGON2_T1 });
    expect(a1.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=1,p=1\$/);
    const before = await storedOf(w, a1.id);
    const counts = await w.auditCounts();
    // The audit rows of the seed come before the rows of the login.
    const seedChanges = (await w.auditChanges('candidate_account')).length;
    const c = await w.c();

    const res = await loginOf(c, '9876500001', P1);
    expect(res.status).toBe(200);
    const token = sessionTokenOf(res);

    const after = await storedOf(w, a1.id);
    expect(after.passwordHash.startsWith(HASH_T2_PREFIX)).toBe(true);
    expect(await verifyPassword(after.passwordHash, P1)).toBe(true);
    expect(after.passwordChangedAt.getTime()).toBe(before.passwordChangedAt.getTime());
    expect(await w.auditCounts()).toEqual({
      event: counts.event + 1,
      change: counts.change + 1,
    });

    const events = await w.auditEvents('account.password_rehash');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: a1.id,
      actor_role: 'candidate',
      object_type: 'candidate_account',
      object_id: a1.id,
      ip: IPA,
      device: UA,
      request_id: res.headers['x-request-id'],
      old_value: null,
      new_value: null,
    });
    expect(events[0]?.request_id).toMatch(UUID_V4);
    const changes = (await w.auditChanges('candidate_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    const change = changes[0] as {
      operation: string;
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(change.operation).toBe('UPDATE');
    expect(change.old_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(change.new_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(change.new_row.password_changed_at).toEqual(change.old_row.password_changed_at);
    expectNoSecret(JSON.stringify([...events, ...changes]), [
      P1,
      a1.passwordHash,
      after.passwordHash,
    ]);
    expectNoSecret(c.logs.text, [P1, a1.passwordHash, after.passwordHash, token]);

    // A second login: the hash has the settings, so no new hash and no new audit row.
    const counts2 = await w.auditCounts();
    expect((await loginOf(c, '9876500001', P1)).status).toBe(200);
    expect((await storedOf(w, a1.id)).passwordHash).toBe(after.passwordHash);
    expect(await w.auditCounts()).toEqual(counts2);

    // A bad stored text never verifies, and gives no error that holds the text.
    for (const stored of [HASH_T2_PREFIX, '$argon2i$v=19$m=19456,t=2,p=1$AAAA$AAAA', 'plain']) {
      expect(await verifyPassword(stored, P1)).toBe(false);
    }
  });

  it('TC-R1-06-43 (race) a rehash does not write over a newer password hash', async () => {
    const w = world();
    const a1 = await w.seedAccount({ ...A1, argon2: ARGON2_T1 });
    const newer = await hashPassword(P3, ARGON2);
    // The hash of the rehash is made, then another change of the password writes the row first
    // (with no trigger: only the race matters here).
    const racing = (inner: PasswordHasher): PasswordHasher => ({
      ...inner,
      async hash(password) {
        const result = await inner.hash(password);
        await w.pg.guardOff('prb_central', (admin) =>
          admin.query('update public.candidate_account set password_hash = $1 where id = $2', [
            newer,
            a1.id,
          ]),
        );
        return result;
      },
    });
    const counts = await w.auditCounts();
    const c = await w.c({ hasher: racing });

    expect((await loginOf(c, '9876500001', P1)).status).toBe(200);
    expect((await storedOf(w, a1.id)).passwordHash).toBe(newer);
    expect(await w.auditCounts()).toEqual(counts);
    expect(await w.auditEvents('account.password_rehash')).toEqual([]);
    const lines = eventsOf(c, 'password_rehash_skipped');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: a1.id });
    expectNoSecret(c.logs.text, [P1, P3, a1.passwordHash, newer]);
  });

  it('TC-R1-06-43 (failure) a failed rehash gives 1 log line and the login works', async () => {
    const w = world();
    const a1 = await w.seedAccount({ ...A1, argon2: ARGON2_T1 });
    const failing = (inner: PasswordHasher): PasswordHasher => ({
      ...inner,
      hash: () => Promise.reject(new Error('hash_failed')),
    });
    const counts = await w.auditCounts();
    const c = await w.c({ hasher: failing });

    expect((await loginOf(c, '9876500001', P1)).status).toBe(200);
    expect((await storedOf(w, a1.id)).passwordHash).toBe(a1.passwordHash);
    expect(await w.auditCounts()).toEqual(counts);
    const lines = eventsOf(c, 'password_rehash_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: a1.id });
    expectNoSecret(c.logs.text, [P1, a1.passwordHash]);

    // An error of the check of the stored hash is also a failed rehash, not a failed login.
    const badCheck = (inner: PasswordHasher): PasswordHasher => ({
      ...inner,
      needsRehash: () => {
        throw new Error('check_failed');
      },
    });
    const c2 = await w.c({ hasher: badCheck });
    expect((await loginOf(c2, '9876500001', P1)).status).toBe(200);
    expect(eventsOf(c2, 'password_rehash_failed')).toHaveLength(1);
    expect(await w.auditCounts()).toEqual(counts);
  });
});

describe('the login lock', () => {
  it('TC-R1-06-52 5 wrong tries delay the login for 60 s', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });
    const steps: [number, string][] = [
      [0, '9876500001'],
      [10, '9876500001'],
      [20, '9876500001'],
      [30, 'WBPRB26R0000001'],
      [40, 'WBPRB26R0000001'],
    ];
    for (const [seconds, login] of steps) {
      w.at(seconds);
      await expectWrong(c, login);
    }
    expect(calls.verify).toBe(5);

    // R1-72: the 5 tries of the 2 login texts set the delay of the hidden layer (the account). The
    // mobile number gets the 401 of a wrong password, not a 429.
    w.at(99);
    const hidden = await loginOf(c, '9876500001', P1);
    expectError(hidden, 401, 'unauthorized');
    expect(hidden.headers['retry-after']).toBeUndefined();
    expect(sessionCookiesOf(hidden)).toEqual([]);
    expect(calls.verify).toBe(6);

    w.at(100);
    expect((await loginOf(c, '9876500001', P1)).status).toBe(200);

    const locked = eventsOf(c, 'login_locked');
    expect(locked).toHaveLength(1);
    expect(locked[0]).toMatchObject({
      accountId: a1.id,
      loginMasked: 'WBPRB26*******',
      scope: 'account_ip',
      seconds: 60,
    });
    expect(locked[0]).not.toHaveProperty('ip');
    expect(locked[0]?.requestId).toMatch(UUID_V4);
    expect(await w.auditEvents('account.login_locked')).toHaveLength(1);
    expectNoSecret(c.logs.text, [P1, P2, a1.passwordHash]);
  });

  it('TC-R1-06-53 the lock rules do not show an account', async () => {
    const w = world();
    await w.seedA1();
    await w.seedA2();
    const c = await w.c();

    // (a) A login text with no account and a login of an account get the same answers.
    for (const [login, password] of [
      ['9876500003', P1],
      ['9876500002', P1],
    ] as const) {
      for (let i = 0; i < 5; i += 1) await expectWrong(c, login, password);
      expectLocked(await loginOf(c, login, password), DELAY_SECONDS);
    }
    const lockedLines = eventsOf(c, 'login_locked');
    expect(lockedLines.map((line) => line.loginMasked)).toEqual(['98******03', '98******02']);
    expect(lockedLines[0]).not.toHaveProperty('accountId');

    // (b) A right password sets the count to 0.
    for (let round = 0; round < 2; round += 1) {
      for (let i = 0; i < 4; i += 1) await expectWrong(c, '9876500001');
      expect((await loginOf(c, '9876500001', P1)).status).toBe(200);
    }

    // (c) The wrong tries leave the window 900 s after the last wrong try.
    for (let i = 0; i < 4; i += 1) await expectWrong(c, '9876500001');
    w.at(901);
    await expectWrong(c, '9876500001');
    w.at(902);
    expect((await loginOf(c, '9876500001', P1)).status).toBe(200);
  });

  it('TC-R1-06-54 10 wrong logins at the same time take 5 tries', async () => {
    const w = world();
    await w.seedA1();
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });

    const answers = await Promise.all(
      Array.from({ length: 10 }, () => loginOf(c, '9876500001', P2)),
    );
    const statuses = answers.map((res) => res.status).sort();
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429]);
    for (const res of answers) {
      if (res.status === 429) expectLocked(res, DELAY_SECONDS);
      else expectError(res, 401, 'unauthorized');
    }
    expect(calls.verify).toBe(10);
    expect(eventsOf(c, 'login_locked')).toHaveLength(1);

    expectLocked(await loginOf(c, '9876500001', P1), DELAY_SECONDS);
    expect(calls.verify).toBe(11);
  });

  it('TC-R1-06-54 (500) 5 takes with a failed hash set the 60 s delay', async () => {
    const w = world();
    await w.seedA1();
    // The verify fails 5 times: each login takes a try and gives 500. The 5th take sets the delay,
    // and the delay is recorded after the error (R1-46 planner decision P6).
    let failing = 5;
    const c = await w.c({
      hasher: (inner: PasswordHasher): PasswordHasher => ({
        ...inner,
        hash: (password) => inner.hash(password),
        verify: (stored, password) => {
          if (failing > 0) {
            failing -= 1;
            return Promise.reject(new Error('verify_failed'));
          }
          return inner.verify(stored, password);
        },
        needsRehash: (stored) => inner.needsRehash(stored),
      }),
    });
    for (let i = 0; i < 5; i += 1) {
      w.at(i * 10);
      expectError(await loginOf(c, '9876500001', P1), 500, 'internal_error');
    }
    expect(eventsOf(c, 'login_error')).toHaveLength(5);
    expect(eventsOf(c, 'login_locked')).toHaveLength(1);
    expect(await w.auditEvents('account.login_locked')).toHaveLength(1);

    // The delay of the 5th take (T0+40) ends at T0+100.
    w.at(50);
    expectLocked(await loginOf(c, '9876500001', P1), 50);
    // At T0+99.5: Retry-After 1 (rounded up).
    w.at(99.5);
    expectLocked(await loginOf(c, '9876500001', P1), 1);
    // At T0+100 the delay ends: the login works.
    w.at(100);
    expect((await loginOf(c, '9876500001', P1)).status).toBe(200);
  });

  it('TC-R1-06-55 a login and a log out write no row, and a lock writes 1 audit event', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const counts = await w.auditCounts();
    const tables = await tableCounts(w);
    const tokens: string[] = [];

    const first = await loginOf(c, '9876500001', P1);
    expect(first.status).toBe(200);
    tokens.push(sessionTokenOf(first));
    for (let i = 0; i < 5; i += 1) await expectWrong(c, '9876500001');
    // R1-72: the registration number has its own visible subject; the hidden delay gives 401.
    expectError(await loginOf(c, 'WBPRB26R0000001', P1), 401, 'unauthorized');
    const lockedKeys = await w.keys('*');

    w.at(941);
    const cookie = await w.login(c, '9876500001', P1);
    tokens.push(cookie.slice(`${SESSION_COOKIE}=`.length));
    expect((await c.send('delete', SESSION, { cookie })).status).toBe(204);
    const endKeys = await w.keys('*');

    expect(await w.auditCounts()).toEqual({ event: counts.event + 1, change: counts.change });
    const notAudit = (rows: Row[]) => rows.filter((row) => row.table_name !== 'audit_event');
    expect(notAudit(await tableCounts(w))).toEqual(notAudit(tables));
    expect(lockedKeys.some((key) => /^sess:[0-9a-f]{64}$/.test(key))).toBe(true);
    // R1-72: 3 subjects (login:9876500001, login:WBPRB26R0000001 and the account), 2 keys each.
    expect(lockedKeys.filter((key) => /^login:lim:a:[0-9a-f]{64}$/.test(key))).toHaveLength(3);
    expect(lockedKeys.filter((key) => /^login:lim:p:[0-9a-f]{64}$/.test(key))).toHaveLength(3);
    expect(lockedKeys.some((key) => key.startsWith('login:try:'))).toBe(false);
    expect(endKeys.some((key) => /^sess:[0-9a-f]{64}$/.test(key))).toBe(true);
    for (const key of [...lockedKeys, ...endKeys]) {
      for (const text of ['9876500001', 'WBPRB26R0000001', a1.id, ...tokens]) {
        expect(key.includes(text), key).toBe(false);
      }
    }
    for (const event of ['login_succeeded', 'login_failed', 'login_locked', 'logout']) {
      expect(eventsOf(c, event).length, event).toBeGreaterThan(0);
    }
    expectNoSecret(c.logs.text + (await w.dump()), [P1, P2, a1.passwordHash, ...tokens]);
  });

  it('TC-R1-06-56 no fixed password and no master password', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.seedA2();
    const wrong = ['000000', '666666', 'admin12345', 'Wbprb@12345', A2.password, a1.passwordHash];
    for (const nodeEnv of ['test', 'development'] as const) {
      const c = await w.c({ nodeEnv });
      for (const [index, password] of wrong.entries()) {
        // The 4 tries before made 2 counters: the login text and the account (R1-72).
        if (index > 0 && index % 4 === 0) expect(await resetCounters(w)).toBe(2);
        await expectWrong(c, '9876500001', password);
      }
      expect(await resetCounters(w)).toBe(2);
      expect((await loginOf(c, '9876500001', P1)).status, nodeEnv).toBe(200);
      expectNoSecret(c.logs.text, [P1, P2, a1.passwordHash]);
    }
  });

  it('TC-R1-06-115 a right login at the same time as a wrong login at count 3 leaves no lock', async () => {
    const w = world();
    const a1 = await w.seedA1();
    // The verify of P1 waits (after the inner verify) until the test lets it go.
    let reached: () => void = () => undefined;
    let release: () => void = () => undefined;
    const atVerify = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let armed = false;
    const held = (inner: PasswordHasher): PasswordHasher => ({
      hash: (password) => inner.hash(password),
      async verify(stored, password) {
        const result = await inner.verify(stored, password);
        if (armed && password === P1) {
          armed = false;
          reached();
          await gate;
        }
        return result;
      },
      needsRehash: (stored) => inner.needsRehash(stored),
      dummyHash: inner.dummyHash,
    });
    const c = await w.c({ hasher: held });
    const keys = candidateKeys(w, `account:${a1.id}`, IPA);
    for (let i = 0; i < 3; i += 1) await expectWrong(c, '9876500001');
    expect(await w.redis.hget(keys.account, 'count')).toBe('3');

    // L1 (P1) takes the 4th try and waits in the verify.
    armed = true;
    const l1 = loginOf(c, '9876500001', P1).then((res) => res);
    await atVerify;
    // L2 (P2) takes the 5th try and sets the delay.
    expectError(await loginOf(c, '9876500001', P2), 401, 'unauthorized');
    expect(await w.redis.hget(keys.pair, 'delayedUntil')).not.toBeNull();
    release();
    const right = await l1;
    expect(right.status).toBe(200);
    expect(sessionTokenOf(right)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The verified right password removed the delay and the account count too.
    expect(await w.redis.exists(keys.pair)).toBe(0);
    expect(await w.redis.hget(keys.account, 'count')).toBeNull();

    const next = await loginOf(c, '9876500001', P1);
    expect(next.status).toBe(200);
  });
});
