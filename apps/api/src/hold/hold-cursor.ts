// The cursor of the queue of the held applications of a drive (R1-68): `<payload>.<check>` as the
// cursor of the duplicate queue (apps/api/src/duplicate/cursor.ts). payload is the base64url text
// of `h1|<drive code>|<held_at text>|<hold id>`; check is the first 16 hex digits of the SHA-256
// of the payload text. The cursor binds the drive of the path. It is not a secret and gives no
// right: the check only refuses a changed or a broken cursor, and a cursor of another drive (400).
import { createHash } from 'node:crypto';

export interface HoldPosition {
  heldAtText: string; // the database text with microseconds
  id: string;
}

const VERSION = 'h1';
const CURSOR_PATTERN = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$/;
const TIME_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function checkOf(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
}

export function encodeHoldCursor(position: HoldPosition & { driveCode: string }): string {
  const text = [VERSION, position.driveCode, position.heldAtText, position.id].join('|');
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${checkOf(payload)}`;
}

// The position of the cursor, or undefined: the check is wrong, the payload is not the canonical
// base64url text of its bytes, it does not have 4 parts with the first part h1, the drive is not
// `driveCode`, or a part has a bad form.
export function decodeHoldCursor(text: string, driveCode: string): HoldPosition | undefined {
  const match = CURSOR_PATTERN.exec(text);
  const payload = match?.[1];
  if (payload === undefined || match?.[2] !== checkOf(payload)) return undefined;
  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload) return undefined;
  const parts = bytes.toString('utf8').split('|');
  const [version, drive, heldAtText, id] = parts;
  if (parts.length !== 4 || version !== VERSION || drive !== driveCode) return undefined;
  if (heldAtText === undefined || !TIME_PATTERN.test(heldAtText)) return undefined;
  if (id === undefined || !ID_PATTERN.test(id)) return undefined;
  return { heldAtText, id };
}
