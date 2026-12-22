// The login limit of the candidates (R1-46): the spellings of 1 login text, the IP address of the
// request (TRUST_PROXY_HOPS, IPv6 /64, IPv4-mapped), the hash work of each path, and the metric
// counters.
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import { describe, expect, it } from 'vitest';
import {
  P1,
  P2,
  P3,
  TELEMETRY_OFF,
  expectError,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  type Row,
} from './account-world.js';
import {
  IPA,
  IPB,
  IPC,
  dummyOf,
  ipn,
  loginFrom,
  recordingHasher,
  wrongLogin,
} from './login-lock-world.js';

// P2 is the wrong password of A1 and the right password of A2: a wrong login of A2 uses P3.
const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };

async function setUp() {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  const a2 = await w.seedA2();
  const calls = { hash: 0, verify: [] as string[] };
  const c = await w.c({ hasher: recordingHasher(calls) });
  return { w, a1, a2, c, calls };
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

describe('the login limit of the candidates: login text and IP address', () => {
  it('TC-R1-46-26 the spellings of 1 login text are 1 subject, and a bad login text takes no try', async () => {
    const { w, c, calls } = await setUp();
    // (a) The spellings of 1 login text are 1 subject. The mobile number and the registration
    // number are 2 subjects (R1-72): the 5th try of the account sets the hidden delay, so the
    // registration number gets the 401 of a wrong password.
    for (const login of [
      '9876500001',
      '9876500001',
      '+91 98765 00001',
      '+919876500001',
      'wbprb26r0000001',
    ]) {
      expectError(await wrongLogin(c, login, IPA), 401, 'unauthorized');
    }
    const hidden = await loginFrom(c, 'WBPRB26R0000001', P1, IPA);
    expectError(hidden, 401, 'unauthorized');
    expect(hidden.headers['retry-after']).toBeUndefined();

    // (b) 2 spellings of 1 unknown number: 1 subject.
    for (const login of [
      '9876500003',
      '9876500003',
      '9876500003',
      '+91 98765 00003',
      '+91 98765 00003',
    ]) {
      expectError(await wrongLogin(c, login, IPA), 401, 'unauthorized');
    }
    expectError(await wrongLogin(c, '9876500003', IPA), 429, 'too_many_requests');

    // (c) Bengali digits are not a login text (the parser of R1-06): 400 and no take.
    const before = await w.dump();
    const verifies = calls.verify.length;
    for (let i = 0; i < 10; i += 1) {
      expectError(await loginFrom(c, '৯৮৭৬৫০০০০১', P1, IPA), 400, 'bad_request');
    }
    expect(calls.verify).toHaveLength(verifies);
    expect(await w.dump()).toBe(before);
  });

  it('TC-R1-46-27 the IP address is the X-Forwarded-For entry of the trusted proxy only', async () => {
    const { w, c, calls } = await setUp();
    // (a) The attacker changes the first entry; the entry of the proxy stays.
    for (let n = 1; n <= 5; n += 1) {
      const ip = `10.0.0.${String(n)}, 203.0.113.7`;
      expectError(await wrongLogin(c, '9876500001', ip), 401, 'unauthorized');
    }
    expectError(
      await loginFrom(c, '9876500001', P1, '10.0.0.6, 203.0.113.7'),
      429,
      'too_many_requests',
    );
    expect((await loginFrom(c, '9876500001', P1, '203.0.113.8')).status).toBe(200);

    // (b) With 0 hops the header is not read: each request has the connection address.
    w.configure({ TRUST_PROXY_HOPS: '0' });
    const c0 = await w.c();
    for (let n = 10; n <= 14; n += 1) {
      const res = await loginFrom(c0, '9876500002', P3, `203.0.113.${String(n)}`);
      expectError(res, 401, 'unauthorized');
    }
    expectError(await loginFrom(c0, '9876500002', P2, '203.0.113.15'), 429, 'too_many_requests');

    // (c) A header with SQL text: 400, and nothing changes.
    const dump = await w.dump();
    const tables = await tableCounts(w);
    const verifies = calls.verify.length;
    const res = await loginFrom(c, '9876500001', P1, "1.2.3.4'; drop table candidate_account;--");
    expectError(res, 400, 'bad_request');
    expect(await w.dump()).toBe(dump);
    expect(await tableCounts(w)).toEqual(tables);
    expect(calls.verify).toHaveLength(verifies);
    expect(res.text).not.toMatch(/drop|table|select|syntax/i);
  });

  it('TC-R1-46-28 an IPv6 /64 is 1 IP key, and an IPv4-mapped address is its IPv4 address', async () => {
    const { w, c } = await setUp();
    // (a) The /64.
    for (let n = 1; n <= 5; n += 1) {
      const res = await wrongLogin(c, '9876500001', `2001:db8:1:2::${String(n)}`);
      expectError(res, 401, 'unauthorized');
    }
    expectError(
      await loginFrom(c, '9876500001', P1, '2001:db8:1:2::ffff'),
      429,
      'too_many_requests',
    );
    expect((await loginFrom(c, '9876500001', P1, '2001:db8:1:3::1')).status).toBe(200);

    // (b) An IPv4-mapped address.
    for (let i = 0; i < 4; i += 1) {
      expectError(await loginFrom(c, '9876500002', P3, '203.0.113.7'), 401, 'unauthorized');
    }
    expectError(await loginFrom(c, '9876500002', P3, '::ffff:203.0.113.7'), 401, 'unauthorized');
    expectError(await loginFrom(c, '9876500002', P2, '203.0.113.7'), 429, 'too_many_requests');

    // (c) A zone ID: 400 and no take.
    const dump = await w.dump();
    expectError(await loginFrom(c, '9876500001', P1, 'fe80::1%eth0'), 400, 'bad_request');
    expect(await w.dump()).toBe(dump);
  });

  it('TC-R1-46-50 (candidate) each path runs exactly 1 verify and makes no hash', async () => {
    const { a1, c, calls } = await setUp();
    const dummy = dummyOf(c);
    // 1 request of a path: exactly 1 verify with the stored hash, and no new hash.
    const path = async (send: () => Promise<unknown>, stored: string) => {
      const before = calls.verify.length;
      await send();
      expect(calls.verify.slice(before)).toEqual([stored]);
      expect(calls.hash).toBe(0);
    };

    // (1) A known login with a wrong password.
    await path(() => wrongLogin(c, '9876500001', IPA), a1.passwordHash);
    // (2) An unknown login.
    await path(() => wrongLogin(c, '9876500003', IPA), dummy);
    // (3a) and (3b) A known login with a delay, with a wrong and with the right password.
    for (let i = 0; i < 5; i += 1) await wrongLogin(c, '9876500001', IPB);
    await path(() => expectStatus(wrongLogin(c, '9876500001', IPB), 429), dummy);
    await path(() => expectStatus(loginFrom(c, '9876500001', P1, IPB), 429), dummy);
    // (3c) An unknown login with a delay.
    for (let i = 0; i < 5; i += 1) await wrongLogin(c, '9876500003', IPB);
    await path(() => expectStatus(wrongLogin(c, '9876500003', IPB), 429), dummy);
    // (3d) A known login with an account lock.
    for (let n = 1; n <= 20; n += 1) await loginFrom(c, '9876500002', P3, ipn(n));
    await path(() => expectStatus(loginFrom(c, '9876500002', P2, IPC), 429), dummy);

    // The dummy hash has the same Argon2id parameters as the stored hashes.
    expect(dummy.slice(0, 31)).toBe(a1.passwordHash.slice(0, 31));
    expect(dummy.slice(0, 31)).toBe('$argon2id$v=19$m=19456,t=2,p=1$');

    // 10 requests of (3a) at the same time.
    const before = calls.verify.length;
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => wrongLogin(c, '9876500001', IPB)),
    );
    for (const res of answers) expect(res.status).toBe(429);
    expect(calls.verify.slice(before)).toEqual(Array.from({ length: 10 }, () => dummy));
    expect(calls.hash).toBe(0);
  });

  it('TC-R1-46-33 (candidate) the login counters count the wrong tries, the new locks and the refused requests', async () => {
    const w = world();
    w.configure(BOT_FREE);
    await w.seedA1();
    await w.seedA2();
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    try {
      const c: ApiApp = await w.c({ telemetry });
      for (let i = 0; i < 5; i += 1) await wrongLogin(c, '9876500001', IPA);
      for (let i = 0; i < 2; i += 1) await expectStatus(wrongLogin(c, '9876500001', IPA), 429);
      for (let n = 1; n <= 20; n += 1) await loginFrom(c, '9876500002', P3, ipn(n));
      expect((await loginFrom(c, '9876500001', P1, IPB)).status).toBe(200);

      const points = (await memory.points()).filter(
        (point) => point.service === 'prb-api-candidate' && point.metric.startsWith('prb.login.'),
      );
      expect(points.map(({ metric, attributes, sum }) => ({ metric, attributes, sum }))).toEqual(
        expect.arrayContaining([
          {
            metric: 'prb.login.failures',
            attributes: { group: 'candidate', step: 'password' },
            sum: 25,
          },
          {
            metric: 'prb.login.locks',
            attributes: { group: 'candidate', scope: 'account_ip' },
            sum: 1,
          },
          {
            metric: 'prb.login.locks',
            attributes: { group: 'candidate', scope: 'account' },
            sum: 1,
          },
          { metric: 'prb.login.refused', attributes: { group: 'candidate' }, sum: 2 },
        ]),
      );
      expect(points).toHaveLength(4);
    } finally {
      await telemetry.shutdown();
    }
  });
});

// The answer has the status.
async function expectStatus(
  answer: Promise<{ status: number }>,
  status: number,
): Promise<{ status: number }> {
  const res = await answer;
  expect(res.status).toBe(status);
  return res;
}
