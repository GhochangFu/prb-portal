// The limits of the request route in Redis: the resend cooldown, the limit for each recipient and
// the limit for each IP address, also for requests at the same time (R1-05).
import { otpRecipientCounterKey, recipientHash, windowNumber } from '@prb/notify';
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
  ipCounterKey,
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
  return w.redis.get(otpRecipientCounterKey('registration', hash, windowNumber(w.now(), 3600)));
}

function ipCounter(w: OtpApiWorld, ip: string): Promise<string | null> {
  return w.redis.get(ipCounterKey(w.env.OTP_HMAC_KEY, 'req', ip, windowNumber(w.now(), 600)));
}

async function requestAll(app: CandidateApp, mobiles: string[], ip: string): Promise<void> {
  for (const mobile of mobiles) expectAccepted(await app.post(REQUEST, sms(mobile), ip));
}

describe('limits of POST /candidate/v1/otp/request', () => {
  it('TC-R1-05-28 (OTP service) the resend cooldown is for all purposes of 1 recipient but password_reset', async () => {
    const w = world();
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    w.at(59);
    expectLimited(await app.post(REQUEST, sms('9876500001')), 1);
    w.at(60);
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    w.at(70);
    expectLimited(await app.post(REQUEST, sms('9876500001')), 50);
    expectAccepted(await app.post(REQUEST, sms('9876500001', 'password_reset')));
    expectAccepted(
      await app.post(REQUEST, {
        purpose: 'registration',
        channel: 'email',
        recipient: 'known@example.test',
      }),
    );
  });

  it('TC-R1-122-10 TC-R1-122-15 the limit of the day gives 429 with the wait to the end of the day', async () => {
    const w = world();
    w.configure({ OTP_RECIPIENT_DAY_LIMIT: '1' });
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876500001')));
    w.at(60);
    // The day ends at 00:00 IST, 8 hours 30 minutes after the first request.
    const refused = await app.post(REQUEST, sms('9876500001'));
    expectError(refused, 429, 'daily_limit_reached');
    expect(refused.headers['retry-after']).toBe(String(30_600 - 60));
    expectAccepted(await app.post(REQUEST, sms('9876500003')));
  });

  it.each([
    ['with an account', '9876500001'],
    ['with no account', '9876500003'],
  ])(
    'TC-R1-122-13 (%s) the answer for password_reset does not show a limit',
    async (_case, recipient) => {
      const w = world();
      const app = await w.candidate();
      const body = sms(recipient, 'password_reset');
      const first = await app.post(REQUEST, body);
      const jobs = await w.queue.getJobs();
      const second = await app.post(REQUEST, body);
      for (const res of [first, second]) {
        expectAccepted(res);
        expect(res.headers['retry-after']).toBeUndefined();
      }
      const names = (res: request.Response) =>
        Object.keys(res.headers as Record<string, unknown>)
          .filter((name) => name !== 'set-cookie')
          .sort();
      expect(names(second)).toEqual(names(first));
      expect(await w.queue.getJobs()).toHaveLength(jobs.length);
      const lines = app.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(
        lines.filter((line) => line.event === 'otp_request').map((line) => line.result),
      ).toEqual(['accepted', 'limited']);
    },
  );

  it('TC-R1-05-29 (OTP service) 5 requests for 1 mobile number in the window, then 429 until the window ends', async () => {
    const w = world();
    const app = await w.candidate();
    for (const [i, seconds] of [0, 60, 120, 180, 240].entries()) {
      w.at(seconds);
      const ip = i % 2 === 0 ? IPA : IPB;
      expectAccepted(await app.post(REQUEST, sms('9876500001'), ip));
    }
    w.at(300);
    expectLimited(await app.post(REQUEST, sms('9876500001')), 3300);
    // TC-R1-122-20: the reset has its own count.
    expectAccepted(await app.post(REQUEST, sms('9876500001', 'password_reset')));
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
