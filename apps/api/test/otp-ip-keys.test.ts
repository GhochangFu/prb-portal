// The IP limit of the OTP service in the 2 API groups with the keyed hash of the IP limit key in
// the Redis key names (R1-71, Review Focus 5): the candidate group and the admin group write only
// hashed IP keys, the staff reset request gives the same 202 at the IP limit, and a call with no
// session writes no IP key.
import { windowNumber } from '@prb/notify';
import { dumpRedis } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { A1, IPA, IPB, expectError, useAccountWorld } from './account-world.js';
import { RESET_OTP } from './account-flows.js';
import { KEYRE, expectNoClear, ipCounterKey } from './otp-ip-keys-world.js';
import { RQ, expectAcc, resetApp } from './staff-reset-world.js';
import { useStaffWorld } from './staff-world.js';

const accounts = useAccountWorld({ queueRedis: 'own' });
const staff = useStaffWorld();

const CONTACT_OTP = '/candidate/v1/account/contact-change/otp';

describe('the IP hash of the OTP limit in the API groups', () => {
  it('TC-R1-71-23 (candidate) the candidate group writes only hashed IP keys, on REDIS_URL', async () => {
    const w = accounts();
    w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' });
    await w.seedA1();
    const c = await w.c();
    const token = await w.tok('registration', 'sms', '9123456780', { direct: true });
    const start = await c.send('post', '/candidate/v1/registration/start', {
      body: {
        name: 'Ananya Mondal',
        dateOfBirth: '2003-08-14',
        mobile: '9123456780',
        verificationToken: token,
      },
      ip: IPA,
    });
    expect(start.status).toBe(201);
    const reset = await c.send('post', RESET_OTP, { body: { login: A1.mobile }, ip: IPA });
    expect(reset.status).toBe(202);

    const window = windowNumber(w.now(), 600);
    const hmacKey = w.env.OTP_HMAC_KEY ?? '';
    expect(await w.redis.get(ipCounterKey(hmacKey, 'req', IPA, window))).toBe('1');
    const names = await w.redis.keys('otp:ip:*');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(KEYRE);
    expect(await w.queueRedis.keys('otp:*')).toEqual([]);
    expectNoClear(await dumpRedis(w.redis));
    expectNoClear(await dumpRedis(w.queueRedis));
  });

  it('TC-R1-71-23 (staff) the admin group writes only hashed IP keys, and the 6th request gives the same 202', async () => {
    const w = staff();
    w.configure({ OTP_IP_LIMIT: '5' });
    await w.seed('PA1');
    const { m, jobs } = await resetApp(w);
    const answers = [];
    for (let n = 1; n <= 5; n += 1) {
      answers.push(await RQ(m, `unknown${String(n)}@prb.example.test`, { ip: IPB }));
    }
    answers.push(await RQ(m, 'pa1@prb.example.test', { ip: IPB }));
    for (const res of answers) {
      expectAcc(res);
      expect(res.headers['retry-after']).toBeUndefined();
    }
    // The IP limit refused the request of PA1 in the service (as TC-R1-45-18 (c)).
    expect(jobs.resets()).toHaveLength(0);
    const window = windowNumber(w.now(), 600);
    const hmacKey = w.env.OTP_HMAC_KEY ?? '';
    expect(await w.redis.get(ipCounterKey(hmacKey, 'req', IPB, window))).toBe('5');
    const names = await w.keys('otp:ip:*');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(KEYRE);
    expectNoClear(await w.dump());
  });

  it('TC-R1-71-27 (API) a call with no session writes no IP key', async () => {
    const w = accounts();
    const c = await w.c();
    const res = await c.send('post', CONTACT_OTP, {
      body: { channel: 'sms', target: 'old', newValue: '9123456781' },
      ip: IPA,
    });
    expectError(res, 401, 'unauthorized');
    expect(await w.keys('otp:ip:*')).toEqual([]);
  });
});
