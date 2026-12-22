// The log lines of the OTP routes with the keyed hash of the IP limit key (R1-71, decision P6):
// the lines keep their fields, and no line has the IP hash, a key name or the key. This file
// stops Redis, so it has only this test.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  IPA,
  REQUEST,
  VERIFY,
  expectAccepted,
  expectError,
  expectInvalid,
  expectLimited,
  useOtpApiWorld,
} from './otp-world.js';

const world = useOtpApiWorld();

const sms = (recipient: string) => ({ purpose: 'registration', channel: 'sms', recipient });

// The keys that the logger of apps/otp adds to each line.
const BASE_KEYS = ['level', 'time', 'service', 'msg'];
const LINE_KEYS = ['event', 'purpose', 'channel', 'recipientMasked', 'ip', 'result', 'requestId'];
const FAILED_KEYS = ['event', 'errorName', 'requestId'];

describe('the log lines of the OTP routes with the IP hash', () => {
  it('TC-R1-71-25 the log lines keep their fields and have no IP hash and no key name', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '1' });
    const app = await w.candidate();
    expectAccepted(await app.post(REQUEST, sms('9876560000'), IPA));
    expectLimited(await app.post(REQUEST, sms('9876560001'), IPA), 600);
    const code = w.codeOf(await w.jobOf('9876560000'));
    const wrong = code === '000000' ? '000001' : '000000';
    expectInvalid(await app.post(VERIFY, { ...sms('9876560000'), code: wrong }, IPA));
    expect((await app.post(VERIFY, { ...sms('9876560000'), code }, IPA)).status).toBe(200);

    const failed = [];
    await w.own.stopServer();
    try {
      failed.push(await app.post(REQUEST, sms('9876560002'), IPA));
      failed.push(await app.post(VERIFY, { ...sms('9876560000'), code }, IPA));
    } finally {
      await w.own.startServer();
    }
    for (const res of failed) {
      expectError(res, 500, 'internal_error');
      expect(res.text).not.toContain('otp:');
    }

    const lines = app.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const otpLines = lines.filter(
      (line) => typeof line.event === 'string' && line.event.startsWith('otp_'),
    );
    expect(otpLines.map((line) => line.event)).toEqual([
      'otp_request',
      'otp_request',
      'otp_verify',
      'otp_verify',
      'otp_request_failed',
      'otp_verify_failed',
    ]);
    expect(otpLines.slice(0, 4).map((line) => line.result)).toEqual([
      'accepted',
      'limited',
      'invalid',
      'verified',
    ]);
    for (const line of otpLines.slice(0, 4)) {
      expect(Object.keys(line).sort()).toEqual([...BASE_KEYS, ...LINE_KEYS].sort());
    }
    for (const line of otpLines.slice(4)) {
      const keys = Object.keys(line).filter((name) => name !== 'errorCode');
      expect(keys.sort()).toEqual([...BASE_KEYS, ...FAILED_KEYS].sort());
      expect(JSON.stringify(line)).not.toContain('203.0.113.7');
    }

    const K1 = w.env.OTP_HMAC_KEY;
    const ipHash = createHmac('sha256', K1).update('ip:203.0.113.7').digest('hex');
    for (const text of [ipHash, 'otp:ip:', K1]) expect(app.logs.text).not.toContain(text);
  });
});
