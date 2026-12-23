// The Redis keys of the paired code service (R1-105). A key holds only keyed hashes and a window
// number, never a request ID, a registration number, a date of birth or a recipient.
import { createHmac } from 'node:crypto';

function keyedHash(hmacKey: string, text: string): string {
  return createHmac('sha256', hmacKey).update(text).digest('hex');
}

// The key of the limits of an account: the registration number and the date of birth together
// (ruling R2). A person who knows only the number cannot use the limit of the candidate.
export function pairAccountKey(
  hmacKey: string,
  registrationNo: string,
  dateOfBirth: string,
): string {
  return keyedHash(hmacKey, `cr-account:${registrationNo}:${dateOfBirth}`);
}

export interface PairKeys {
  state: string; // a hash with exactly the fields mobileHash, emailHash, expiresAt and tries
  cooldown: string; // the end of the cooldown (epoch ms)
  sets: string; // the count of the sets of the request
  tries: string; // the count of the takes of the request
}

export function pairKeys(hmacKey: string, key: string): PairKeys {
  const hash = keyedHash(hmacKey, `cr-key:${key}`);
  return {
    state: `cr:pair:${hash}`,
    cooldown: `cr:cool:${hash}`,
    sets: `cr:sets:${hash}`,
    tries: `cr:tries:${hash}`,
  };
}

// accountKey: the result of pairAccountKey.
export function pairAccountCounterKey(
  kind: 'codes' | 'complete',
  accountKey: string,
  windowNumber: number,
): string {
  return `cr:acct:${kind}:${accountKey}:${String(windowNumber)}`;
}
