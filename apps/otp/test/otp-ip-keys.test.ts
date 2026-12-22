// The routes of the OTP service with the keyed hash of the IP limit key in the Redis key names
// (R1-71, Review Focus 5): the hashed key is of the address of the trusted proxy only, the limits
// of R1-05 give the same answers, and a request or a refused call writes no table row and no key.
import { windowNumber } from '@prb/notify';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from './helpers.js';
import {
  IPA,
  KEYRE,
  REQUEST,
  VERIFY,
  expectAccepted,
  expectError,
  expectInvalid,
  expectLimited,
  expectNoClear,
  ipCounterKey,
  tableCounts,
  useOtpApiWorld,
} from './otp-world.js';
import type { OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

const sms = (recipient: string, purpose = 'registration') => ({
  purpose,
  channel: 'sms',
  recipient,
});
const numbers = (first: number, count: number) =>
  Array.from({ length: count }, (_, i) => String(first + i));

// The expected name of the counter of the address in the window of the clock of the world.
function key(w: OtpApiWorld, kind: 'req' | 'verify', ip: string): string {
  return ipCounterKey(w.env.OTP_HMAC_KEY, kind, ip, windowNumber(w.now(), 600));
}

// A code that is not the code of the job.
function wrongOf(code: string): string {
  return code === '000000' ? '000001' : '000000';
}

// 3 bad bodies of BAD_BODIES of otp-request.test.ts: no purpose, the channel fax, and a mobile
// number with the first digit 5.
const BAD_BODIES: Record<string, string>[] = [
  { channel: 'sms', recipient: '9876500001' },
  { purpose: 'registration', channel: 'fax', recipient: '9876500001' },
  { purpose: 'registration', channel: 'sms', recipient: '5876500001' },
];

describe('the IP hash on the routes of the OTP service', () => {
  it('TC-R1-71-20 the hashed key is of the address of the trusted proxy only', async () => {
    const w = world();
    const app = await w.candidate({ trustProxyHops: 1 });
    const forwarded = '198.51.100.99, 203.0.113.7';
    expectAccepted(await app.post(REQUEST, sms('9876540031'), forwarded));
    expect(await w.redis.get(key(w, 'req', IPA))).toBe('1');
    expect(await w.redis.exists(key(w, 'req', '198.51.100.99'))).toBe(0);
    expect(await w.keys('*198.51.100.99*')).toEqual([]);

    const before = await w.keys('otp:ip:*');
    const bad = await request(app.server)
      .post(REQUEST)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', "203.0.113.7'; drop table notification_log; --")
      .send(sms('9876540032'));
    expectError(bad, 400, 'bad_request');
    expect(await w.keys('otp:ip:*')).toEqual(before);

    const code = w.codeOf(await w.jobOf('9876540031'));
    expectInvalid(await app.post(VERIFY, { ...sms('9876540031'), code: wrongOf(code) }, forwarded));
    expect(await w.redis.get(key(w, 'verify', IPA))).toBe('1');

    for (const name of await w.keys('otp:ip:*')) expect(name).toMatch(KEYRE);
    expectNoClear(await w.dump());
    const found = await w.central(async (c) => {
      const result = await c.query<{ found: boolean }>(
        "select to_regclass('public.notification_log') is not null as found",
      );
      return result.rows[0]?.found;
    });
    expect(found).toBe(true);
  });

  it('TC-R1-71-21 the routes give 429 with Retry-After 600 at the IP limits', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '30', OTP_VERIFY_IP_LIMIT: '2' });
    const app = await w.candidate();
    for (const mobile of numbers(9876550000, 30)) {
      expectAccepted(await app.post(REQUEST, sms(mobile), IPA));
    }
    expectLimited(await app.post(REQUEST, sms('9876550030'), IPA), 600);
    const code = w.codeOf(await w.jobOf('9876550000'));
    const wrong = { ...sms('9876550000'), code: wrongOf(code) };
    expectInvalid(await app.post(VERIFY, wrong, IPA));
    expectInvalid(await app.post(VERIFY, wrong, IPA));
    expectLimited(await app.post(VERIFY, wrong, IPA), 600);
  });

  it('TC-R1-71-26 a request and a verify write no audit row and no table row', async () => {
    const w = world();
    const app = await w.candidate();
    const audit = await w.auditCounts();
    const tables = await tableCounts(w);
    expectAccepted(await app.post(REQUEST, sms('9876557000'), IPA));
    const code = w.codeOf(await w.jobOf('9876557000'));
    const res = await app.post(VERIFY, { ...sms('9876557000'), code }, IPA);
    expect(res.status).toBe(200);
    expect(await w.auditCounts()).toEqual(audit);
    expect(await tableCounts(w)).toEqual(tables);
  });

  it('TC-R1-71-27 a refused call writes no IP key, and the routes do not change', async () => {
    const w = world();
    const app = await w.candidate();
    for (const body of BAD_BODIES) {
      expectError(await app.post(REQUEST, body, IPA), 400, 'bad_request');
      expectError(await app.post(VERIFY, { ...body, code: '000000' }, IPA), 400, 'bad_request');
    }
    expect(await w.keys('otp:ip:*')).toEqual([]);
  });
});
