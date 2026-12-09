// The cursor of the queue list (R1-08, P17): `<payload>.<check>`. payload is the base64url text
// of `<status>|<detected_at text>|<entry id>`; check is the first 16 hex digits of the SHA-256 of
// the payload text. The cursor is not a secret and gives no right: the check only refuses a
// changed or a broken cursor (400). Each request has its own permission check.
import { createHash } from 'node:crypto';
import type { DuplicateStatus } from '@prb/duplicates';

export interface CursorPosition {
  status: DuplicateStatus;
  detectedAtText: string;
  id: string;
}

const CURSOR_PATTERN = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$/;
const TIME_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function checkOf(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
}

export function encodeCursor(position: CursorPosition): string {
  const text = `${position.status}|${position.detectedAtText}|${position.id}`;
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${checkOf(payload)}`;
}

// The position of the cursor, or undefined when the check is wrong, the payload is not the
// canonical base64url text of its bytes, a part is bad, or the status is not the status of the
// request.
export function decodeCursor(text: string, status: DuplicateStatus): CursorPosition | undefined {
  const match = CURSOR_PATTERN.exec(text);
  const payload = match?.[1];
  if (payload === undefined || match?.[2] !== checkOf(payload)) return undefined;
  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload) return undefined;
  const parts = bytes.toString('utf8').split('|');
  const [cursorStatus, detectedAtText, id] = parts;
  if (parts.length !== 3 || cursorStatus !== status) return undefined;
  if (detectedAtText === undefined || !TIME_PATTERN.test(detectedAtText)) return undefined;
  if (id === undefined || !ID_PATTERN.test(id)) return undefined;
  return { status, detectedAtText, id };
}
