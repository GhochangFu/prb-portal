// The staff member of a request: proxy.ts reads it from the admin group (GET /admin/v1/me) and
// gives it to the pages in the request header x-prb-staff (base64url of the JSON). proxy.ts
// removes each x-prb-staff and x-prb-request-id header that the browser sends. The pages only
// show it: the admin group checks each call again.
import type { MeView } from './admin-api.server';

export const STAFF_HEADER = 'x-prb-staff';
export const REQUEST_ID_HEADER = 'x-prb-request-id';

export function encodeStaff(me: MeView): string {
  return Buffer.from(JSON.stringify(me), 'utf8').toString('base64url');
}

function isMeView(value: unknown): value is MeView {
  if (typeof value !== 'object' || value === null) return false;
  const me = value as Record<string, unknown>;
  return (
    typeof me.id === 'string' &&
    typeof me.email === 'string' &&
    typeof me.name === 'string' &&
    typeof me.role === 'string' &&
    typeof me.passwordMustChange === 'boolean' &&
    Array.isArray(me.permissions)
  );
}

/** The staff member of the header, or undefined when the request has none. */
export function decodeStaff(value: string | null): MeView | undefined {
  if (value === null || value === '') return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    return isMeView(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

type HeaderOf = (name: string) => string | null;

// The matcher of proxy.ts skips a prefetch request (the header next-router-prefetch, or purpose:
// prefetch). The proxy then removed no x-prb-* header, so its values come from the browser.
function seenByProxy(get: HeaderOf): boolean {
  return get('next-router-prefetch') === null && get('purpose')?.toLowerCase() !== 'prefetch';
}

/** The staff member that proxy.ts gave to this request, or undefined. */
export function staffOfRequest(get: HeaderOf): MeView | undefined {
  return seenByProxy(get) ? decodeStaff(get(STAFF_HEADER)) : undefined;
}

/** The request ID that proxy.ts gave to this request, or undefined. */
export function requestIdOfRequest(get: HeaderOf): string | undefined {
  return seenByProxy(get) ? (get(REQUEST_ID_HEADER) ?? undefined) : undefined;
}
