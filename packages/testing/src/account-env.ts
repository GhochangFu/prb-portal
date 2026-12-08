// The settings of the candidate accounts (R1-06) for a test. The 2 keys are made at run time at each
// call, so that no key text is in the repository. The bot check uses the adapter pow with 8 bits
// (a solve takes a few ms) and limits that a test does not reach.
import { testPassword } from './secrets.js';

export interface AccountTestEnv {
  SESSION_HMAC_KEY: string; // 32 characters or more
  BOT_CHECK_ADAPTER: 'pow';
  BOT_CHECK_HMAC_KEY: string; // 32 characters or more
  BOT_CHECK_DIFFICULTY_BITS: '8';
  BOT_CHECK_IP_FREE: '1000';
  BOT_CHECK_DEVICE_FREE: '1000';
  PORTAL_ORIGIN: 'https://portal.prb.example.test';
  OTP_TTL_SECONDS: '600';
}

export function accountTestEnv(): AccountTestEnv {
  return {
    SESSION_HMAC_KEY: testPassword('session-hmac'),
    BOT_CHECK_ADAPTER: 'pow',
    BOT_CHECK_HMAC_KEY: testPassword('bot-check-hmac'),
    BOT_CHECK_DIFFICULTY_BITS: '8',
    BOT_CHECK_IP_FREE: '1000',
    BOT_CHECK_DEVICE_FREE: '1000',
    PORTAL_ORIGIN: 'https://portal.prb.example.test',
    OTP_TTL_SECONDS: '600',
  };
}
