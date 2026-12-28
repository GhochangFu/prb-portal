// The fixed code of the test server (R1-139) on a real Redis: the other rules of a code stay.
import { describe, expect, it } from 'vitest';
import { createPairedCodeService, pairAccountKey } from '../src/index.js';
import { IPA, useOtpWorld } from './support/otp-world.js';

const world = useOtpWorld();
const CODE = '246813';
const WRONG = '246814';
const target = {
  purpose: 'registration',
  channel: 'sms',
  recipient: '9876500009',
  ip: IPA,
} as const;

describe('the OTP services with TEST_SERVER_OTP_CODE', () => {
  it('TC-R1-139-07 the code verifies 1 time, only after a request, for a mobile and an e-mail', async () => {
    const w = world();
    const service = w.serviceWithEnv({ TEST_SERVER_OTP_CODE: CODE });
    const email = { ...target, channel: 'email', recipient: 'c9@example.test' } as const;
    for (const to of [target, email]) {
      expect(await service.verifyOtp({ ...to, code: CODE })).toEqual({ verified: false });
      expect(await service.requestOtp(to)).toMatchObject({ status: 'accepted' });
      expect(await service.verifyOtp({ ...to, code: WRONG })).toEqual({ verified: false });
      expect(await service.verifyOtp({ ...to, code: CODE })).toMatchObject({ verified: true });
      expect(await service.verifyOtp({ ...to, code: CODE })).toEqual({ verified: false });
    }
    expect((await w.payloads()).map((p) => p.variables.code)).toEqual([CODE, CODE]);
  });

  it('TC-R1-139-08 the end after 600 s and the 5 tries stay', async () => {
    const w = world();
    const service = w.serviceWithEnv({ TEST_SERVER_OTP_CODE: CODE });
    await service.requestOtp(target);
    w.at(601);
    expect(await service.verifyOtp({ ...target, code: CODE })).toEqual({ verified: false });
    await service.requestOtp(target);
    for (let i = 0; i < 5; i += 1) await service.verifyOtp({ ...target, code: WRONG });
    expect(await service.verifyOtp({ ...target, code: CODE })).toEqual({ verified: false });
  });

  it('TC-R1-139-09 an unknown account of a password reset is not verified by the code', async () => {
    const service = world().serviceWithEnv({ TEST_SERVER_OTP_CODE: CODE });
    const reset = { ...target, purpose: 'password_reset' } as const;
    expect(await service.requestOtp(reset)).toMatchObject({ status: 'accepted' });
    expect(await service.verifyOtp({ ...reset, code: CODE })).toEqual({ verified: false });
  });

  it('TC-R1-139-10 the 2 codes of a contact change request are the code', async () => {
    const w = world();
    w.configure({ TEST_SERVER_OTP_CODE: CODE });
    const pairs = createPairedCodeService({ redis: w.redis, config: w.config, now: () => w.now() });
    const { jobs } = await pairs.issue({
      key: 'request-1',
      accountKey: pairAccountKey(w.config.otpHmacKey, 'WBPRB26R0000001', '2003-08-14'),
      target: {
        requestId: '0b7c1f5e-3a52-4c86-9d1e-6f2a8b9c0d11',
        mobile: '9876500009',
        email: 'c9@example.test',
      },
    });
    expect(jobs.map((job) => job.variables.code)).toEqual([CODE, CODE]);
  });
});
