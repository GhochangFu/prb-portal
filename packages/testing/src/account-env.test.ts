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
      });
    }
    expect(b.SESSION_HMAC_KEY).not.toBe(a.SESSION_HMAC_KEY);
    expect(b.BOT_CHECK_HMAC_KEY).not.toBe(a.BOT_CHECK_HMAC_KEY);
  });
});
