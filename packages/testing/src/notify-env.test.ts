import { describe, expect, it } from 'vitest';
import { notifyTestEnv } from './notify-env.js';

describe('notifyTestEnv', () => {
  it('TC-R1-05-03 (support) notifyTestEnv makes new keys at each call', () => {
    const a = notifyTestEnv();
    const b = notifyTestEnv();
    for (const env of [a, b]) {
      expect(env.OTP_HMAC_KEY).toHaveLength(33);
      expect(env.OTP_HMAC_KEY.startsWith('otp-hmac-')).toBe(true);
      expect(Buffer.from(env.NOTIFY_JOB_KEY, 'base64')).toHaveLength(32);
      expect(env.NOTIFY_JOB_KEY).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      expect(env).toEqual({
        OTP_HMAC_KEY: env.OTP_HMAC_KEY,
        NOTIFY_JOB_KEY: env.NOTIFY_JOB_KEY,
        SMS_ADAPTER: 'fake',
        EMAIL_ADAPTER: 'memory',
        EMAIL_FROM: 'no-reply@prb.example.test',
        SMS_DLT_ENTITY_ID: '1001000000000000001',
      });
    }
    expect(b.OTP_HMAC_KEY).not.toBe(a.OTP_HMAC_KEY);
    expect(b.NOTIFY_JOB_KEY).not.toBe(a.NOTIFY_JOB_KEY);
  });
});
