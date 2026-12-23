import { describe, expect, it } from 'vitest';
import { staffTestEnv } from './staff-env.js';

describe('staffTestEnv', () => {
  it('TC-R1-07-01 (test env) staffTestEnv gives new keys at each call', () => {
    const a = staffTestEnv();
    const b = staffTestEnv();
    for (const env of [a, b]) {
      expect(env.STAFF_SESSION_HMAC_KEY).toMatch(/^[A-Za-z0-9_-]{40}$/);
      expect(env.STAFF_TOTP_KEY).toMatch(/^[A-Za-z0-9+/]{43}=$/);
      expect(Buffer.from(env.STAFF_TOTP_KEY, 'base64')).toHaveLength(32);
      expect(env).toEqual({
        CONSOLE_ORIGIN: 'https://console.prb.example.test',
        PORTAL_ORIGIN: 'https://portal.prb.example.test',
        STAFF_SESSION_HMAC_KEY: env.STAFF_SESSION_HMAC_KEY,
        STAFF_TOTP_KEY: env.STAFF_TOTP_KEY,
      });
    }
    expect(b.STAFF_SESSION_HMAC_KEY).not.toBe(a.STAFF_SESSION_HMAC_KEY);
    expect(b.STAFF_TOTP_KEY).not.toBe(a.STAFF_TOTP_KEY);
  });
});
