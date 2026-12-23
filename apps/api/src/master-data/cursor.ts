// The cursor of a list of the master data (R1-107, planner decision P10): `<payload>.<check>`.
// payload is the base64url text of `v1|<list>|<hash of the filters>|<last code>`; check is the
// first 16 hex digits of the SHA-256 of the payload text. The search text is not in the payload,
// only in the hash of the filters. The cursor is not a secret and gives no right: the check only
// refuses a changed cursor, and a cursor of another list or filter (400).
import { createHash } from 'node:crypto';
import type { MasterList } from '@prb/profile';
import { isMasterCode, isStateCode } from '@prb/profile/rules';

export interface MasterFilter {
  q: string | null; // in NFC
  parent: string | null;
  active: boolean | null;
}

const VERSION = 'v1';
export const CURSOR_PATTERN = /^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$/;

function hash16(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

function filterHashOf(filter: MasterFilter): string {
  return hash16(JSON.stringify([filter.q, filter.parent, filter.active]));
}

// True when the text has the form of a code of the list, as the tables have it.
export function isCodeOf(list: MasterList, code: string): boolean {
  return list === 'states' ? isStateCode(code) : isMasterCode(code);
}

export function cursorOf(list: MasterList, filter: MasterFilter, lastCode: string): string {
  const text = [VERSION, list, filterHashOf(filter), lastCode].join('|');
  const payload = Buffer.from(text, 'utf8').toString('base64url');
  return `${payload}.${hash16(payload)}`;
}

// The last code of the page before, or undefined: the check is wrong, the payload is not the
// canonical base64url text of its bytes, a part is not of this list and filter, or the code does
// not have the form of a code of the list.
export function readCursor(
  list: MasterList,
  filter: MasterFilter,
  cursor: string,
): string | undefined {
  const match = CURSOR_PATTERN.exec(cursor);
  const payload = match?.[1];
  if (payload === undefined || match?.[2] !== hash16(payload)) return undefined;
  const bytes = Buffer.from(payload, 'base64url');
  if (bytes.toString('base64url') !== payload) return undefined;
  const parts = bytes.toString('utf8').split('|');
  const [version, cursorList, filterHash, code] = parts;
  if (parts.length !== 4 || version !== VERSION || cursorList !== list) return undefined;
  if (filterHash !== filterHashOf(filter)) return undefined;
  return code !== undefined && isCodeOf(list, code) ? code : undefined;
}
