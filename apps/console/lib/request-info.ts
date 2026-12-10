// The values of a request of the browser that the console server reads: the 2 cookies of the staff
// login (R1-07) and the client address. The console runs behind exactly 1 trusted proxy (the load
// balancer of design §16.1), so the client address is the last entry of X-Forwarded-For (planner
// decision D8, owner question Q9).
import { isIP } from 'node:net';

export const STAFF_COOKIE = '__Host-prb_staff';
export const PENDING_COOKIE = '__Host-prb_staff_pending';
/** The form of a token of the 2 cookies: 32 random bytes as base64url. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The client address of the header X-Forwarded-For. No header: no address (the console then sends
 * no X-Forwarded-For). A last entry that is not an IP address: not ok (400).
 */
export function clientIpOf(
  forwardedFor: string | null,
): { ok: true; ip: string | undefined } | { ok: false } {
  if (forwardedFor === null) return { ok: true, ip: undefined };
  const last = forwardedFor.split(',').at(-1)?.trim() ?? '';
  return isIP(last) === 0 ? { ok: false } : { ok: true, ip: last };
}

/** The values of the request of the browser that a call to the admin group sends on. */
export interface Forward {
  ip: string | undefined;
  userAgent: string | undefined;
  requestId: string;
}
