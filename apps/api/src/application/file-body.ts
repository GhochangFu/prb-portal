// The bodies of the file routes (R1-15) and of the uploads of the edit window (R1-85). A body has
// exactly the keys of its form, else null (400).
import { parseEditChanges, type EditChanges } from '@prb/application';

export interface LinkBody {
  slot: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

const LINK_KEYS = ['contentType', 'sha256', 'sizeBytes', 'slot'];
const MAX_SLOT = 73;
const MAX_CONTENT_TYPE = 100;
const MAX_SIZE = 2147483647;
// The base64 of 32 bytes: 43 characters and 1 '='.
const SHA256_FORM = /^[A-Za-z0-9+/]{43}=$/;
const SHA256_BYTES = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The record has exactly the keys (own string keys only).
function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && own.every((key) => keys.includes(String(key)));
}

function textOf(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.length >= 1 && value.length <= maxLength
    ? value
    : undefined;
}

// The checksum: the canonical base64 of exactly 32 bytes.
function isSha256(value: unknown): value is string {
  if (typeof value !== 'string' || !SHA256_FORM.test(value)) return false;
  const bytes = Buffer.from(value, 'base64');
  return bytes.length === SHA256_BYTES && bytes.toString('base64') === value;
}

/** { slot, contentType, sizeBytes, sha256 } with exactly these keys, else null. */
export function parseLinkBody(body: unknown): LinkBody | null {
  if (!isRecord(body) || !hasExactKeys(body, LINK_KEYS)) return null;
  const slot = textOf(body.slot, MAX_SLOT);
  const contentType = textOf(body.contentType, MAX_CONTENT_TYPE);
  const { sizeBytes, sha256 } = body;
  if (slot === undefined || contentType === undefined) return null;
  if (typeof sizeBytes !== 'number' || !Number.isInteger(sizeBytes)) return null;
  if (sizeBytes < 0 || sizeBytes > MAX_SIZE) return null;
  if (!isSha256(sha256)) return null;
  return { slot, contentType, sizeBytes, sha256 };
}

/** The link body with the version of the application and the changes of the edit (R1-85). */
export function parseEditLinkBody(body: unknown): (LinkBody & EditChanges) | null {
  if (!isRecord(body)) return null;
  const { version, changes, ...file } = body;
  const link = parseLinkBody(file);
  const edit = parseEditChanges({ version, changes });
  return link === null || edit === null ? null : { ...link, ...edit };
}

/** The form of an upload ID (newUploadId of @prb/files: 26 characters of base32). */
export const UPLOAD_ID_PATTERN = /^[a-z2-7]{26}$/;

// The largest version of a draft (integer of PostgreSQL).
const MAX_VERSION = 2147483647;

/** Exactly { version: integer >= 1 }, else null. */
export function parseConfirmBody(body: unknown): { version: number } | null {
  if (!isRecord(body) || !hasExactKeys(body, ['version'])) return null;
  const { version } = body;
  if (typeof version !== 'number' || !Number.isInteger(version)) return null;
  if (version < 1 || version > MAX_VERSION) return null;
  return { version };
}
