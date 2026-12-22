// The Redis keys of the OTP service. A key holds a keyed hash of the recipient, of the token or of
// the IP limit key, never the recipient, the code, the token or an IP address.
import { createHmac } from 'node:crypto';
import { ipLimitKey } from '../ip.js';
import type { Purpose } from '../recipient.js';

// The OTP state: a hash with exactly the fields hash, expiresAt and tries.
export function otpStateKey(purpose: Purpose, recipientHash: string): string {
  return `otp:state:${purpose}:${recipientHash}`;
}

// The end of the resend cooldown (epoch ms), for all purposes of 1 recipient.
export function otpCooldownKey(recipientHash: string): string {
  return `otp:cooldown:${recipientHash}`;
}

export function otpRecipientCounterKey(recipientHash: string, windowNumber: number): string {
  return `otp:rcpt:${recipientHash}:${String(windowNumber)}`;
}

// The keyed hash of the IP limit key of an address: lower-case hex of HMAC-SHA256(hmacKey,
// 'ip:' + ipLimitKey(ip)). Throws NotifyError('invalid_ip').
export function otpIpHash(hmacKey: string, ip: string): string {
  return createHmac('sha256', hmacKey)
    .update(`ip:${ipLimitKey(ip)}`)
    .digest('hex');
}

// ipHash: the result of otpIpHash. The name is otp:ip:<kind>:<ipHash>:<windowNumber>.
export function otpIpCounterKey(
  kind: 'req' | 'verify',
  ipHash: string,
  windowNumber: number,
): string {
  return `otp:ip:${kind}:${ipHash}:${String(windowNumber)}`;
}

// A verification token: a hash with the fields binding and expiresAt.
export function otpTokenKey(tokenHash: string): string {
  return `otp:token:${tokenHash}`;
}

// floor(epoch seconds / window seconds) of the time.
export function windowNumber(now: Date, windowSeconds: number): number {
  return Math.floor(now.getTime() / (windowSeconds * 1000));
}

// The end of the window (epoch ms).
export function windowEnd(window: number, windowSeconds: number): number {
  return (window + 1) * windowSeconds * 1000;
}
