// The limits of the request route in Redis: the resend cooldown, the limit for each recipient and
// the limit for each IP address, also for requests at the same time (R1-05).
import {
  ipLimitKey,
  otpIpCounterKey,
  otpRecipientCounterKey,
  recipientHash,
  windowNumber,
} from '@prb/notify';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from './helpers.js';
import {
  IPA,
  IPB,
  REQUEST,
  expectAccepted,
  expectError,
  expectLimited,
  useOtpApiWorld,
} from './otp-world.js';
import type { CandidateApp, OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

const sms = (recipient: string, purpose = 'registration') => ({
  purpose,
  channel: 'sms',
  recipient,
});
const numbers = (first: number, count: number) =>
  Array.from({ length: count }, (_, i) => String(first + i));

function recipientCounter(w: OtpApiWorld, mobile: string): Promise<string | null> {
  const hash = recipientHash(w.env.OTP_HMAC_KEY, 'sms', mobile);
  return w.redis.get(otpRecipientCounterKey(hash, windowNumber(w.now(), 3600)));
}

function ipCounter(w: OtpApiWorld, ip: string): Promise<string | null> {
  return w.redis.get(otpIpCounterKey('req', ipLimitKey(ip), windowNumber(w.now(), 600)));
}

async function requestAll(app: CandidateApp, mobiles: string[], ip: string): Promise<void> {
  for (const mobile of mobiles) expectAccepted(await app.post(REQUEST, sms(mobile), ip));
}

describe('limits of POST /candidate/v1/otp/request', () => {
  it('TC-R1-05-28 (OTP service) the resend cooldown is for all purposes of 1 recipient', async () => {
    const w = world();
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    w.at(59);
    expectLimited(await app.post(REQUEST, sms('9876500001')), 1);
    w.at(60);
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    w.at(70);
    expectLimited(await app.post(REQUEST, sms('9876500001', 'password_reset')), 50);
    expectAccepted(
      await app.post(REQUEST, {
        purpose: 'registration',
        channel: 'email',
        recipient: 'known@example.test',
      }),
    );
  });

  it('TC-R1-05-29 (OTP service) 5 requests for 1 mobile number in the window, then 429 until the window ends', async () => {
    const w = world();
    const app = await w.candidate();
    for (const [i, seconds] of [0, 60, 120, 180, 240].entries()) {
      w.at(seconds);
      const ip = i % 2 === 0 ? IPA : IPB;
      const purpose = i % 2 === 0 ? 'registration' : 'password_reset';
      expectAccepted(await app.post(REQUEST, sms('9876500001', purpose), ip));
    }
    w.at(300);
    expectLimited(await app.post(REQUEST, sms('9876500001')), 3300);
    w.at(3599);
    expectLimited(await app.post(REQUEST, sms('9876500001')), 1);
    w.at(3600);
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
  });

  // Owner decision O12: the default of OTP_IP_LIMIT is 120.
  it('TC-R1-05-30 (OTP service) 120 requests from 1 IP address in the window; a refused request counts nothing', async () => {
    const w = world();
    const app = await w.candidate();
    await requestAll(app, numbers(9876510000, 120), IPA);
    expectLimited(await app.post(REQUEST, sms('9876510120'), IPA), 600);
    expectAccepted(await app.post(REQUEST, sms('9876510121'), IPB));
    w.at(599);
    expectLimited(await app.post(REQUEST, sms('9876510122'), IPA), 1);
    w.at(600);
    expectAccepted(await app.post(REQUEST, sms('9876510122'), IPA));
    expectAccepted(await app.post(REQUEST, sms('9876510120'), IPB));
    expect(await recipientCounter(w, '9876510120')).toBe('1');
  });

  it('TC-R1-05-31 (OTP service) the IPv6 addresses of 1 /64 share 1 limit', async () => {
    const w = world();
    const app = await w.candidate();
    await requestAll(app, numbers(9876520000, 120), '2001:db8:1:2::10');
    expectLimited(await app.post(REQUEST, sms('9876520120'), '2001:db8:1:2::11'), 600);
    expectAccepted(await app.post(REQUEST, sms('9876520121'), '2001:db8:1:3::10'));
  });

  it('TC-R1-05-31 (OTP service) an IPv4-mapped IPv6 address and its IPv4 address share 1 limit', async () => {
    const w = world();
    const app = await w.candidate();
    await requestAll(app, numbers(9876520200, 120), '::ffff:203.0.113.7');
    expectLimited(await app.post(REQUEST, sms('9876520320'), '203.0.113.7'), 600);
  });

  // The test case has the IP limit 30 (before owner decision O12): the test sets it.
  it('TC-R1-05-32 the limit uses the address of the connection or of the trusted proxy only', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '30' });
    const direct = await w.candidate({ trustProxyHops: 0 });
    const mobiles = numbers(9876540000, 31);
    for (const [i, mobile] of mobiles.entries()) {
      const res = await direct.post(REQUEST, sms(mobile), `198.51.100.${String(i + 1)}`);
      if (i < 30) expectAccepted(res);
      else expect(res.status).toBe(429);
    }

    const proxied = await w.candidate({ trustProxyHops: 1 });
    expectAccepted(await proxied.post(REQUEST, sms('9876540031'), '198.51.100.99, 203.0.113.7'));
    expect(await ipCounter(w, '203.0.113.7')).toBe('1');
    expect(await w.keys('*198.51.100.99*')).toEqual([]);

    const attack = await request(proxied.server)
      .post(REQUEST)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', "203.0.113.7'; drop table notification_log; --")
      .send(sms('9876540032'));
    expectError(attack, 400, 'bad_request');
    const exists = await w.central(async (c) => {
      const result = await c.query<{ found: boolean }>(
        "select to_regclass('public.notification_log') is not null as found",
      );
      return result.rows[0]?.found;
    });
    expect(exists).toBe(true);
  });

  it('TC-R1-05-35 (OTP service) 20 requests at the same time for 1 recipient give 1 OTP', async () => {
    const w = world();
    const app = await w.candidate();
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => app.post(REQUEST, sms('9876500001'), IPA)),
    );
    expect(answers.filter((res) => res.status === 202)).toHaveLength(1);
    expect(answers.filter((res) => res.status === 429)).toHaveLength(19);
    expect(await w.jobs()).toHaveLength(1);
    expect(await recipientCounter(w, '9876500001')).toBe('1');
    expect(await ipCounter(w, IPA)).toBe('1');
  });

  // The test case has the IP limit 30 (before owner decision O12): the test sets it.
  it('TC-R1-05-36 (OTP service) 40 requests at the same time from 1 IP address give 30 OTPs', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '30' });
    const app = await w.candidate();
    const mobiles = numbers(9876530000, 40);
    const answers = await Promise.all(mobiles.map((mobile) => app.post(REQUEST, sms(mobile), IPA)));
    expect(answers.filter((res) => res.status === 202)).toHaveLength(30);
    expect(answers.filter((res) => res.status === 429)).toHaveLength(10);
    expect(await w.keys('otp:state:*')).toHaveLength(30);
    expect(await w.jobs()).toHaveLength(30);
    expect(await ipCounter(w, IPA)).toBe('30');
    const refused = mobiles.filter((_, i) => answers[i]?.status === 429);
    expect(refused).toHaveLength(10);
    for (const mobile of refused) expect(await recipientCounter(w, mobile)).toBeNull();
  });
});
