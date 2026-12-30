// The settings of the candidate accounts (R1-06) and the Aadhaar key ring (R1-12) for a test. The
// keys are made at run time at each call, so that no key text is in the repository. The bot check
// uses the adapter pow with 8 bits (a solve takes a few ms) and limits that a test does not reach.
import { randomBytes } from 'node:crypto';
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
  AADHAAR_ENC_KEYS: string; // k1:<KEY1>,k2:<KEY2>, each the base64 text of 32 new random bytes
  AADHAAR_ENC_ACTIVE_KEY_ID: 'k2';
  // R1-153: a test of the draft PDF sets another mode.
  DRAFT_PDF: 'off';
}

// The base64 text of 32 new random bytes: 1 test key.
function newKey(): string {
  return randomBytes(32).toString('base64');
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
    AADHAAR_ENC_KEYS: `k1:${newKey()},k2:${newKey()}`,
    AADHAAR_ENC_ACTIVE_KEY_ID: 'k2',
    DRAFT_PDF: 'off',
  };
}
