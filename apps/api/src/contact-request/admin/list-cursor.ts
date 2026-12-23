// The cursor of the list of the contact change requests (R1-105): `<payload>.<check>` as the cursor
// of the held applications (apps/api/src/hold/hold-cursor.ts). payload is the base64url text of
// `c1|<open or empty>|<requested_at>|<request ID>`; check is the first 16 hex digits of the SHA-256
// of the payload text. The cursor binds the filter of the list. It is not a secret and gives no
// right: the check only refuses a changed or a broken cursor, and a cursor of another filter (400).
import { createHash } from 'node:crypto';

export interface ListPosition {
  requestedAt: Date; // the service clock wrote it: no part smaller than 1 ms
  id: string;
}

const VERSION = 'c1';
const CURSOR_PATTERN = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$/;
const TIME_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function checkOf(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
}

const filterText = (open: boolean): string => (open ? 'open' : '');

export function encodeListCursor(position: ListPosition, open: boolean): string {
  const { requestedAt, id } = position;
  const text = [VERSION, filterText(open), requestedAt.toISOString(), id].join('|');
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${checkOf(payload)}`;
}

// The position of the cursor, or undefined: the check is wrong, the payload is not the canonical
// base64url text of its bytes, it does not have 4 parts with the first part c1, the filter is not
// `open`, or a part has a bad form.
export function decodeListCursor(text: string, open: boolean): ListPosition | undefined {
  const match = CURSOR_PATTERN.exec(text);
  const payload = match?.[1];
  if (payload === undefined || match?.[2] !== checkOf(payload)) return undefined;
  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload) return undefined;
  const parts = bytes.toString('utf8').split('|');
  const [version, filter, time, id] = parts;
  if (parts.length !== 4 || version !== VERSION || filter !== filterText(open)) return undefined;
  if (time === undefined || !TIME_PATTERN.test(time)) return undefined;
  if (id === undefined || !ID_PATTERN.test(id)) return undefined;
  const requestedAt = new Date(time);
  return Number.isNaN(requestedAt.getTime()) ? undefined : { requestedAt, id };
}
