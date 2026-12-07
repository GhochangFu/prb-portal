// The Redis keys of the OTP service. A key holds a keyed hash of the recipient or of the token,
// never the recipient, the code or the token.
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

export function otpIpCounterKey(
  kind: 'req' | 'verify',
  ipKey: string,
  windowNumber: number,
): string {
  return `otp:ip:${kind}:${ipKey}:${String(windowNumber)}`;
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
