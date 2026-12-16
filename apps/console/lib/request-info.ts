// The values of a request of the browser that the console server reads: the 2 cookies of the staff
// login (R1-07) and the client address. The console runs behind TRUST_PROXY_HOPS trusted proxies
// (the CDN or WAF and the load balancer of design §16.1: 2), the same setting as the API (R1-46
// owner review). Each trusted proxy adds 1 entry at the end of X-Forwarded-For, so the client
// address is the entry that the first trusted proxy added: the entry TRUST_PROXY_HOPS from the end.
import { isIP } from 'node:net';

export const STAFF_COOKIE = '__Host-prb_staff';
export const PENDING_COOKIE = '__Host-prb_staff_pending';
/** The form of a token of the 2 cookies: 32 random bytes as base64url. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The client address of the header X-Forwarded-For with `hops` trusted proxies (TRUST_PROXY_HOPS):
 * the entry `hops` from the end. With fewer entries than hops: the first entry (as Express trust
 * proxy of the API). 0 hops or no header: no address (the console then sends no X-Forwarded-For).
 * An entry of the trusted part that is not an IP address: not ok (400). The entries before the
 * trusted part come from the client and are not read.
 */
export function clientIpOf(
  forwardedFor: string | null,
  hops: number,
): { ok: true; ip: string | undefined } | { ok: false } {
  if (forwardedFor === null || hops === 0) return { ok: true, ip: undefined };
  const entries = forwardedFor.split(',').map((entry) => entry.trim());
  const trusted = entries.slice(Math.max(0, entries.length - hops));
  if (trusted.some((entry) => isIP(entry) === 0)) return { ok: false };
  return { ok: true, ip: trusted[0] };
}

/** The values of the request of the browser that a call to the admin group sends on. */
export interface Forward {
  ip: string | undefined;
  userAgent: string | undefined;
  requestId: string;
}
