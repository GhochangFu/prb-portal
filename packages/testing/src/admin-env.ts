// The settings of the admin group of the API for a test (R1-25): the staff settings (R1-07) and the
// Aadhaar key ring (R1-12), which the admin group reads only to decrypt the number for the
// helpdesk. The key is made at run time at each call, so that no key text is in the repository.
import { randomBytes } from 'node:crypto';
import { staffTestEnv, type StaffTestEnv } from './staff-env.js';

export function adminTestEnv(): StaffTestEnv & {
  AADHAAR_ENC_KEYS: string; // k1:<base64 of 32 new random bytes>
  AADHAAR_ENC_ACTIVE_KEY_ID: 'k1';
} {
  return {
    ...staffTestEnv(),
    AADHAAR_ENC_KEYS: `k1:${randomBytes(32).toString('base64')}`,
    AADHAAR_ENC_ACTIVE_KEY_ID: 'k1',
  };
}
