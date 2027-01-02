// The settings of the admin group of the API for a test (R1-25): the staff settings (R1-07), the
// Aadhaar key ring (R1-12), which the admin group reads only to decrypt the number for the
// helpdesk, and the 2 keys of the OTP service and of the notifier (R1-45: the staff password
// reset). FILES_SCAN (R1-173): the tests have no virus scan, and production needs the value. The
// keys are made at run time at each call, so that no key text is in the repository.
import { randomBytes } from 'node:crypto';
import { notifyTestEnv, type NotifyTestEnv } from './notify-env.js';
import { staffTestEnv, type StaffTestEnv } from './staff-env.js';

export function adminTestEnv(): StaffTestEnv &
  Pick<NotifyTestEnv, 'OTP_HMAC_KEY' | 'NOTIFY_JOB_KEY'> & {
    AADHAAR_ENC_KEYS: string; // k1:<base64 of 32 new random bytes>
    AADHAAR_ENC_ACTIVE_KEY_ID: 'k1';
    FILES_SCAN: 'off';
  } {
  const { OTP_HMAC_KEY, NOTIFY_JOB_KEY } = notifyTestEnv();
  return {
    ...staffTestEnv(),
    OTP_HMAC_KEY,
    NOTIFY_JOB_KEY,
    AADHAAR_ENC_KEYS: `k1:${randomBytes(32).toString('base64')}`,
    AADHAAR_ENC_ACTIVE_KEY_ID: 'k1',
    FILES_SCAN: 'off',
  };
}
