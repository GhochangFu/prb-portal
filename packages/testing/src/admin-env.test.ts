import { describe, expect, it } from 'vitest';
import { adminTestEnv } from './admin-env.js';

describe('adminTestEnv', () => {
  it('TC-R1-25-66 (test env) adminTestEnv gives the staff settings and a new key at each call', () => {
    const a = adminTestEnv();
    const b = adminTestEnv();
    for (const env of [a, b]) {
      expect(env.CONSOLE_ORIGIN).toBe('https://console.prb.example.test');
      expect(env.STAFF_SESSION_HMAC_KEY).toMatch(/^[A-Za-z0-9_-]{40}$/);
      expect(env.AADHAAR_ENC_ACTIVE_KEY_ID).toBe('k1');
      expect(env.AADHAAR_ENC_KEYS).toMatch(/^k1:[A-Za-z0-9+/]{43}=$/);
      expect(Buffer.from(env.AADHAAR_ENC_KEYS.slice(3), 'base64')).toHaveLength(32);
    }
    expect(b.AADHAAR_ENC_KEYS).not.toBe(a.AADHAAR_ENC_KEYS);
  });
});
