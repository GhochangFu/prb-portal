// The settings of the staff accounts (R1-07) for a test. The 2 keys are made at run time at each
// call, so that no key text is in the repository.
import { randomBytes } from 'node:crypto';

export interface StaffTestEnv {
  CONSOLE_ORIGIN: 'https://console.prb.example.test';
  PORTAL_ORIGIN: 'https://portal.prb.example.test';
  STAFF_SESSION_HMAC_KEY: string; // 40 characters
  STAFF_TOTP_KEY: string; // standard base64 of 32 bytes
}

export function staffTestEnv(): StaffTestEnv {
  return {
    CONSOLE_ORIGIN: 'https://console.prb.example.test',
    PORTAL_ORIGIN: 'https://portal.prb.example.test',
    STAFF_SESSION_HMAC_KEY: randomBytes(30).toString('base64url'),
    STAFF_TOTP_KEY: randomBytes(32).toString('base64'),
  };
}
