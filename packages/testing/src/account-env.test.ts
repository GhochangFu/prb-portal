import { describe, expect, it } from 'vitest';
import { accountTestEnv } from './account-env.js';

describe('accountTestEnv', () => {
  it('TC-R1-06-03 (support) accountTestEnv makes new keys at each call', () => {
    const a = accountTestEnv();
    const b = accountTestEnv();
    for (const env of [a, b]) {
      expect(env.SESSION_HMAC_KEY.length).toBeGreaterThanOrEqual(32);
      expect(env.BOT_CHECK_HMAC_KEY.length).toBeGreaterThanOrEqual(32);
      expect(env.SESSION_HMAC_KEY.startsWith('session-hmac-')).toBe(true);
      expect(env.BOT_CHECK_HMAC_KEY.startsWith('bot-check-hmac-')).toBe(true);
      expect(env).toEqual({
        SESSION_HMAC_KEY: env.SESSION_HMAC_KEY,
        BOT_CHECK_ADAPTER: 'pow',
        BOT_CHECK_HMAC_KEY: env.BOT_CHECK_HMAC_KEY,
        BOT_CHECK_DIFFICULTY_BITS: '8',
        BOT_CHECK_IP_FREE: '1000',
        BOT_CHECK_DEVICE_FREE: '1000',
        PORTAL_ORIGIN: 'https://portal.prb.example.test',
        OTP_TTL_SECONDS: '600',
        AADHAAR_ENC_KEYS: env.AADHAAR_ENC_KEYS,
        AADHAAR_ENC_ACTIVE_KEY_ID: 'k2',
        DRAFT_PDF: 'off',
      });
    }
    expect(b.SESSION_HMAC_KEY).not.toBe(a.SESSION_HMAC_KEY);
    expect(b.BOT_CHECK_HMAC_KEY).not.toBe(a.BOT_CHECK_HMAC_KEY);
  });

  it('TC-R1-12-01 (support) accountTestEnv makes 2 new Aadhaar keys of 32 bytes at each call, active k2', () => {
    const keysOf = (env: Record<string, string | undefined>): string[] => {
      const list = env.AADHAAR_ENC_KEYS ?? '';
      const items = list.split(',');
      expect(items.map((item) => item.slice(0, item.indexOf(':')))).toEqual(['k1', 'k2']);
      return items.map((item) => item.slice(item.indexOf(':') + 1));
    };
    const a = accountTestEnv() as unknown as Record<string, string | undefined>;
    const b = accountTestEnv() as unknown as Record<string, string | undefined>;
    for (const env of [a, b]) {
      expect(env.AADHAAR_ENC_ACTIVE_KEY_ID).toBe('k2');
      for (const key of keysOf(env)) {
        const bytes = Buffer.from(key, 'base64');
        expect(bytes.length).toBe(32);
        expect(bytes.toString('base64')).toBe(key);
      }
    }
    const [a1, a2] = keysOf(a);
    const [b1, b2] = keysOf(b);
    expect(a1).not.toBe(a2);
    expect(b1).not.toBe(a1);
    expect(b2).not.toBe(a2);
  });
});
