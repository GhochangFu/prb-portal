// The cursor of the audit list (R1-28, planner decision D5): `<payload>.<check>`. payload is the
// base64url text of `<recorded_at with 6 decimals and Z>|<id>|<filter digest>`; check is the
// first 16 hex digits of the SHA-256 of the payload text. The digest is the first 16 hex digits of
// the SHA-256 of the canonical JSON of F (filterRecord): a cursor of another filter is refused.
// The cursor is not a secret and gives no right. apps/api/src/duplicate/cursor.ts does not change.
import { createHash } from 'node:crypto';
import { canonicalJson } from '@prb/audit';
import { filterRecord, type AuditViewFilter } from './filter.js';

export interface AuditCursorPosition {
  recordedAt: string;
  id: string;
}

const CURSOR_PATTERN = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$/;
const TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const ID_PATTERN = /^[1-9]\d{0,18}$/;
const DIGEST_PATTERN = /^[0-9a-f]{16}$/;
const MAX_ID = 9223372036854775807n;

function sha16(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

export function filterDigest(filter: AuditViewFilter): string {
  return sha16(canonicalJson(filterRecord(filter)));
}

export function encodeAuditCursor(position: AuditCursorPosition, digest: string): string {
  const text = `${position.recordedAt}|${position.id}|${digest}`;
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${sha16(payload)}`;
}

// The position of the cursor, or null when the check is wrong, the payload is not the canonical
// base64url text of its bytes, a part is bad, or the digest is not the digest of the request.
export function decodeAuditCursor(cursor: string, digest: string): AuditCursorPosition | null {
  const match = CURSOR_PATTERN.exec(cursor);
  const payload = match?.[1];
  if (payload === undefined || match?.[2] !== sha16(payload)) return null;
  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload) return null;
  const parts = bytes.toString('utf8').split('|');
  const [recordedAt, id, cursorDigest] = parts;
  if (parts.length !== 3 || recordedAt === undefined || id === undefined) return null;
  if (!TIME_PATTERN.test(recordedAt) || !ID_PATTERN.test(id) || BigInt(id) > MAX_ID) return null;
  if (cursorDigest === undefined || !DIGEST_PATTERN.test(cursorDigest)) return null;
  if (cursorDigest !== digest) return null;
  return { recordedAt, id };
}
