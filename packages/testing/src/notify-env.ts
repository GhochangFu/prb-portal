// The settings of @prb/notify for a test. The 2 keys are made at run time at each call, so that
// no key text is in the repository.
import { createHash } from 'node:crypto';
import { testPassword } from './secrets.js';

export interface NotifyTestEnv {
  OTP_HMAC_KEY: string; // 33 characters
  NOTIFY_JOB_KEY: string; // standard base64 of 32 bytes
  SMS_ADAPTER: 'fake';
  EMAIL_ADAPTER: 'memory';
  EMAIL_FROM: 'no-reply@prb.example.test';
  SMS_DLT_ENTITY_ID: '1001000000000000001';
}

export function notifyTestEnv(): NotifyTestEnv {
  return {
    OTP_HMAC_KEY: testPassword('otp-hmac'),
    NOTIFY_JOB_KEY: createHash('sha256').update(testPassword('notify-job')).digest('base64'),
    SMS_ADAPTER: 'fake',
    EMAIL_ADAPTER: 'memory',
    EMAIL_FROM: 'no-reply@prb.example.test',
    SMS_DLT_ENTITY_ID: '1001000000000000001',
  };
}
