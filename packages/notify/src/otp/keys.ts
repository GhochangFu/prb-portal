// The Redis keys of the OTP service. A key holds a keyed hash of the recipient, of the token or of
// the IP limit key, never the recipient, the code, the token or an IP address.
import { createHmac } from 'node:crypto';
import { ipLimitKey } from '../ip.js';
import type { Purpose } from '../recipient.js';

// The OTP state: a hash with exactly the fields hash, expiresAt and tries.
export function otpStateKey(purpose: Purpose, recipientHash: string): string {
  return `otp:state:${purpose}:${recipientHash}`;
}

// The end of the resend cooldown (epoch ms) of 1 recipient. password_reset has its own cooldown
// (R1-122). All other purposes have 1 cooldown together.
export function otpCooldownKey(purpose: Purpose, recipientHash: string): string {
  return purpose === 'password_reset'
    ? `otp:cooldown:password_reset:${recipientHash}`
    : `otp:cooldown:${recipientHash}`;
}

export function otpRecipientCounterKey(recipientHash: string, windowNumber: number): string {
  return `otp:rcpt:${recipientHash}:${String(windowNumber)}`;
}

// The accepted requests of 1 recipient in 1 Indian day (R1-122), for all purposes but contact_request.
export function otpRecipientDayCounterKey(recipientHash: string, windowNumber: number): string {
  return `otp:rcpt-day:${recipientHash}:${String(windowNumber)}`;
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

const DAY_MS = 86_400_000;
// Indian time is UTC + 05:30, with no summer time.
const INDIAN_OFFSET_MS = 19_800_000;

// The Indian day of the time (00:00 to 00:00 IST): its number and its end (epoch ms).
export function indianDay(now: Date): { number: number; endMs: number } {
  const number = Math.floor((now.getTime() + INDIAN_OFFSET_MS) / DAY_MS);
  return { number, endMs: (number + 1) * DAY_MS - INDIAN_OFFSET_MS };
}
