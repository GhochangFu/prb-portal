// The cursor of the queue list (R1-08, P17; version 2 of R1-26, planner decision D6):
// `<payload>.<check>`. payload is the base64url text of
// `v2|<status>|<drive or empty>|<olderThanDays or empty>|<cutoff or empty>|<detected_at text>|<entry id>`;
// check is the first 16 hex digits of the SHA-256 of the payload text. The cursor binds the filter
// of the request and the cutoff of the first page (the latest detected_at of the age filter). The
// cursor is not a secret and gives no right: the check only refuses a changed or a broken cursor,
// and a cursor of another filter (400). Each request has its own permission check.
import { createHash } from 'node:crypto';
import type { DuplicateStatus } from '@prb/duplicates';

export interface CursorFilter {
  status: DuplicateStatus;
  drive: string | null;
  olderThanDays: number | null;
}

export interface CursorPosition {
  filter: CursorFilter;
  cutoffText: string | null; // ISO 8601 with ms and Z; null only when olderThanDays is null
  detectedAtText: string;
  id: string;
}

const VERSION = 'v2';
const CURSOR_PATTERN = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$/;
const TIME_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;
const CUTOFF_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function checkOf(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
}

export function encodeCursor(position: CursorPosition): string {
  const { filter } = position;
  const text = [
    VERSION,
    filter.status,
    filter.drive ?? '',
    filter.olderThanDays === null ? '' : String(filter.olderThanDays),
    position.cutoffText ?? '',
    position.detectedAtText,
    position.id,
  ].join('|');
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${checkOf(payload)}`;
}

// The position of the cursor, or undefined: the check is wrong, the payload is not the canonical
// base64url text of its bytes, it does not have 7 parts with the first part v2, a part has a bad
// form, a filter part is not equal to `filter`, or the cutoff is given without olderThanDays (or
// olderThanDays without the cutoff).
export function decodeCursor(text: string, filter: CursorFilter): CursorPosition | undefined {
  const match = CURSOR_PATTERN.exec(text);
  const payload = match?.[1];
  if (payload === undefined || match?.[2] !== checkOf(payload)) return undefined;
  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload) return undefined;
  const parts = bytes.toString('utf8').split('|');
  const [version, status, drive, days, cutoff, detectedAtText, id] = parts;
  if (parts.length !== 7 || version !== VERSION) return undefined;
  if (status !== filter.status || drive !== (filter.drive ?? '')) return undefined;
  if (days !== (filter.olderThanDays === null ? '' : String(filter.olderThanDays))) {
    return undefined;
  }
  if (cutoff === undefined || (cutoff === '') !== (filter.olderThanDays === null)) {
    return undefined;
  }
  if (cutoff !== '' && !CUTOFF_PATTERN.test(cutoff)) return undefined;
  if (detectedAtText === undefined || !TIME_PATTERN.test(detectedAtText)) return undefined;
  if (id === undefined || !ID_PATTERN.test(id)) return undefined;
  return { filter, cutoffText: cutoff === '' ? null : cutoff, detectedAtText, id };
}
