// The login of a candidate (R1-06, owner decision 9): the login text is the mobile number or the
// registration number, one error for a wrong login text and for a wrong password, and a strict
// body that is refused before any hash.
import { describe, expect, it } from 'vitest';
import type { PasswordHasher } from '../src/account/account.runtime.js';
import { UUID_V4 } from './helpers.js';
import {
  ACCOUNT,
  IPA,
  P1,
  P2,
  SESSION,
  SESSION_SET_COOKIE,
  eventsOf,
  expectError,
  expectNoSecret,
  setCookiesOf,
  useAccountWorld,
} from './account-world.js';

const world = useAccountWorld();

const A1_DATA = {
  registrationNumber: 'WBPRB26R0000001',
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

// A hasher that counts the calls of hash and verify.
function countingHasher(calls: { hash: number; verify: number }) {
  return (inner: PasswordHasher): PasswordHasher => ({
    hash(password) {
      calls.hash += 1;
      return inner.hash(password);
    },
    verify(stored, password) {
      calls.verify += 1;
      return inner.verify(stored, password);
    },
    needsRehash: (stored) => inner.needsRehash(stored),
    dummyHash: inner.dummyHash,
  });
}

describe('the login', () => {
  it('TC-R1-06-48 a login with the mobile number or the registration number', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const tokens: string[] = [];
    // A login writes no PostgreSQL row (owner decision: log lines only).
    const before = await w.auditCounts();
    for (const login of ['9876500001', '+91 98765 00001', 'WBPRB26R0000001', 'wbprb26r0000001']) {
      const res = await c.send('post', SESSION, { body: { login, password: P1 } });
      expect(res.status, login).toBe(200);
      expect(res.body).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
      const cookies = setCookiesOf(res);
      expect(cookies).toHaveLength(1);
      const match = SESSION_SET_COOKIE.exec(cookies[0] ?? '');
      expect(match).not.toBeNull();
      tokens.push(match?.[1] ?? '');
    }
    expect(new Set(tokens).size).toBe(4);
    expect(await w.auditCounts()).toEqual(before);
    for (const token of tokens) {
      const res = await c.send('get', ACCOUNT, { cookie: `prb_session=${token}` });
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual(A1_DATA);
    }
    const lines = eventsOf(c, 'login_succeeded');
    expect(lines).toHaveLength(4);
    expect(lines.map((line) => line.accountId)).toEqual([a1.id, a1.id, a1.id, a1.id]);
    expect(lines.map((line) => line.loginMasked)).toEqual([
      '98******01',
      '98******01',
      'WBPRB26*******',
      'WBPRB26*******',
    ]);
    for (const line of lines) {
      expect(line.ip).toBe(IPA);
      expect(line.requestId).toMatch(UUID_V4);
    }
    expectNoSecret(c.logs.text, [P1, a1.passwordHash, ...tokens]);
  });

  it('TC-R1-06-49 one error for a wrong login text and for a wrong password', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const cases = [
      { login: '9876500001', password: P2 },
      { login: 'WBPRB26R0000001', password: P2 },
      { login: '9876500003', password: P1 },
      { login: 'WBPRB26R0009999', password: P1 },
    ];
    const headerNames: string[][] = [];
    for (const body of cases) {
      const res = await c.send('post', SESSION, { body });
      expectError(res, 401, 'unauthorized');
      expect(setCookiesOf(res)).toEqual([]);
      headerNames.push(Object.keys(res.headers).sort());
    }
    for (const names of headerNames) expect(names).toEqual(headerNames[0]);
    const lines = eventsOf(c, 'login_failed');
    expect(lines).toHaveLength(4);
    expect(lines.map((line) => line.loginMasked)).toEqual([
      '98******01',
      'WBPRB26*******',
      '98******03',
      'WBPRB26*******',
    ]);
    for (const line of lines) {
      expect(line.ip).toBe(IPA);
      expect(line.requestId).toMatch(UUID_V4);
      expect(line).not.toHaveProperty('accountId');
    }
    expect(eventsOf(c, 'login_succeeded')).toEqual([]);
    expect(await w.keys('sess:*')).toEqual([]);
    expectNoSecret(c.logs.text, [P1, P2]);
  });

  it('TC-R1-06-50 a bad login body gives 400 before any hash', async () => {
    const w = world();
    await w.seedA1();
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });
    const long = `${P1}${'x'.repeat(129 - P1.length)}`;
    expect(Array.from(long)).toHaveLength(129);
    const bad = [
      { login: '', password: P1 }, // (a)
      { login: 'ananya@example.test', password: P1 }, // (b)
      { login: "' OR '1'='1", password: P1 }, // (c)
      { login: '৯৮৭৬৫০০০০১', password: P1 }, // (d)
      { login: '9876500001', password: '' }, // (e)
      { login: '9876500001', password: long }, // (f)
      { login: '9876500001', password: P1, accountId: '00000000-0000-4000-8000-000000000000' }, // (h)
    ];
    const texts: string[] = [];
    for (const body of bad) {
      const res = await c.send('post', SESSION, { body });
      expectError(res, 400, 'bad_request');
      expect(setCookiesOf(res)).toEqual([]);
      texts.push(res.text);
    }
    // (g) a body of 1 MB.
    const big = await c.send('post', SESSION, {
      body: { login: '9876500001', password: 'y'.repeat(1024 * 1024) },
    });
    expectError(big, 413, 'payload_too_large');
    texts.push(big.text);
    for (const text of texts) expect(text).not.toMatch(/syntax|relation|pg|stack|\bat \S+ \(/i);
    expect(calls).toEqual({ hash: 0, verify: 0 });
    expect(eventsOf(c, 'login_succeeded')).toEqual([]);
    expect(await w.keys('sess:*')).toEqual([]);
    expectNoSecret(c.logs.text, [P1, long]);

    // The spy counts: a valid body with a wrong password runs 1 verify.
    const wrong = await c.send('post', SESSION, { body: { login: '9876500001', password: P2 } });
    expectError(wrong, 401, 'unauthorized');
    expect(calls).toEqual({ hash: 0, verify: 1 });
  });
});
