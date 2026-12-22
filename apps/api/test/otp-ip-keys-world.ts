// The helpers of the R1-71 tests of the API groups: the form of a key name of the IP limit of the
// OTP service, the texts of an IP address in clear, and the expected key name of an address.
import { createHmac } from 'node:crypto';
import { ipLimitKey } from '@prb/notify';
import { expect } from 'vitest';

// The form of a key name of the IP limit (R1-71): the kind, the keyed hash and the window.
export const KEYRE = /^otp:ip:(req|verify):[0-9a-f]{64}:\d+$/;
// The texts of an IP address in clear that no key name and no value can have (R1-71).
export const CLEAR = ['203.0.113.7', '203.0.113.8', '198.51.100.', '2001:db8', '::/64', '::ffff:'];

export function expectNoClear(text: string): void {
  for (const value of CLEAR) expect(text).not.toContain(value);
}

// The expected key name of the IP limit: the hash H(k, x) of the IP limit key x, computed here
// with createHmac (not with the code under test).
export function ipCounterKey(
  hmacKey: string,
  kind: 'req' | 'verify',
  ip: string,
  window: number,
): string {
  const hash = createHmac('sha256', hmacKey)
    .update(`ip:${ipLimitKey(ip)}`)
    .digest('hex');
  return `otp:ip:${kind}:${hash}:${String(window)}`;
}
