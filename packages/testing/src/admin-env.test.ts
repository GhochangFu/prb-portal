import { describe, expect, it } from 'vitest';
import { adminTestEnv } from './admin-env.js';

describe('adminTestEnv', () => {
  it('TC-R1-25-66 (test env) adminTestEnv gives the staff settings, the 2 OTP keys and a new key at each call', () => {
    const a = adminTestEnv();
    const b = adminTestEnv();
    for (const env of [a, b]) {
      expect(env.CONSOLE_ORIGIN).toBe('https://console.prb.example.test');
      expect(env.STAFF_SESSION_HMAC_KEY).toMatch(/^[A-Za-z0-9_-]{40}$/);
      expect(env.AADHAAR_ENC_ACTIVE_KEY_ID).toBe('k1');
      expect(env.AADHAAR_ENC_KEYS).toMatch(/^k1:[A-Za-z0-9+/]{43}=$/);
      expect(Buffer.from(env.AADHAAR_ENC_KEYS.slice(3), 'base64')).toHaveLength(32);
      // R1-45: the 2 keys of the OTP service and of the notifier, with the fake values of
      // notifyTestEnv() (made at run time).
      expect(env.OTP_HMAC_KEY).toMatch(/^otp-hmac-[0-9a-f]{24}$/);
      expect(env.NOTIFY_JOB_KEY).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      expect(Buffer.from(env.NOTIFY_JOB_KEY, 'base64')).toHaveLength(32);
    }
    expect(b.AADHAAR_ENC_KEYS).not.toBe(a.AADHAAR_ENC_KEYS);
    expect(b.OTP_HMAC_KEY).not.toBe(a.OTP_HMAC_KEY);
  });
});
