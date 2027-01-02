// The limit check of a file (design §12.1). It is a pure function: the API checks the request
// with checkDeclared, and the confirm checks the stored object with checkStoredBytes.
import { isEncryptedPdf, isReadablePdf } from './pdf.js';
import { MAX_JPEG_SIDE_PX, readJpegSize } from './jpeg-size.js';
import { sniffType, type SniffedType } from './sniff.js';

export interface SlotLimits {
  contentTypes: readonly string[];
  minBytes: number;
  maxBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  /** true: an encrypted PDF is `unreadable` (R1-131). */
  noPassword?: true;
}

export type FileCheckCode =
  | 'type_not_allowed'
  | 'too_small'
  | 'too_large'
  | 'size_mismatch'
  | 'checksum_mismatch'
  | 'wrong_type'
  | 'unreadable'
  | 'password_protected'
  | 'wrong_dimensions'
  | 'file_missing';

export type FileCheck =
  | { ok: true }
  | { ok: false; code: FileCheckCode; params: Record<string, number | string | string[]> };

const OK: FileCheck = { ok: true };

function refuse(code: FileCheckCode, params: Record<string, number | string | string[]> = {}) {
  return { ok: false, code, params } as const;
}

function checkSize(limits: SlotLimits, sizeBytes: number): FileCheck {
  if (sizeBytes >= limits.minBytes && sizeBytes <= limits.maxBytes) return OK;
  const params = { minBytes: limits.minBytes, maxBytes: limits.maxBytes, sizeBytes };
  return refuse(sizeBytes < limits.minBytes ? 'too_small' : 'too_large', params);
}

/** The link request: type_not_allowed { allowed }, too_small / too_large { minBytes, maxBytes, sizeBytes }. */
export function checkDeclared(
  limits: SlotLimits,
  declared: { contentType: string; sizeBytes: number },
): FileCheck {
  // The match is exact: no other spelling and no parameter.
  if (!limits.contentTypes.includes(declared.contentType)) {
    return refuse('type_not_allowed', { allowed: [...limits.contentTypes] });
  }
  return checkSize(limits, declared.sizeBytes);
}

function checkType(expectedType: string, type: SniffedType): FileCheck {
  return type === expectedType ? OK : refuse('wrong_type', { expected: expectedType });
}

/** TC-R1-15-56: size, type, pixel size against the limits and the expected type. */
export function checkFileFacts(
  limits: SlotLimits,
  expectedType: string,
  facts: { sizeBytes: number; type: SniffedType; widthPx: number | null; heightPx: number | null },
): FileCheck {
  const size = checkSize(limits, facts.sizeBytes);
  if (!size.ok) return size;
  const type = checkType(expectedType, facts.type);
  if (!type.ok) return type;
  if (facts.type !== 'image/jpeg') return OK;
  const { widthPx, heightPx } = facts;
  // A JPEG with no size, or a side above the largest side, is not read (P5).
  if (
    widthPx === null ||
    heightPx === null ||
    widthPx > MAX_JPEG_SIDE_PX ||
    heightPx > MAX_JPEG_SIDE_PX
  ) {
    return refuse('unreadable');
  }
  if (limits.widthPx === null || limits.heightPx === null) return OK;
  if (widthPx === limits.widthPx && heightPx === limits.heightPx) return OK;
  return refuse('wrong_dimensions', {
    widthPx,
    heightPx,
    expectedWidthPx: limits.widthPx,
    expectedHeightPx: limits.heightPx,
  });
}

/** The bytes of the stored object (P6, after file_missing and size_mismatch). sha256Base64 is made by the caller. */
export function checkStoredBytes(
  limits: SlotLimits,
  expected: { contentType: string; sha256: string },
  bytes: Uint8Array,
  sha256Base64: string,
): FileCheck {
  const size = checkSize(limits, bytes.length);
  if (!size.ok) return size;
  if (sha256Base64 !== expected.sha256) return refuse('checksum_mismatch');
  const type = sniffType(bytes);
  const typeCheck = checkType(expected.contentType, type);
  if (!typeCheck.ok) return typeCheck;
  if (type === 'application/pdf') {
    if (!isReadablePdf(bytes)) return refuse('unreadable');
    if (limits.noPassword === true && isEncryptedPdf(bytes)) return refuse('unreadable');
  }
  const jpeg = type === 'image/jpeg' ? readJpegSize(bytes) : { ok: false as const };
  return checkFileFacts(limits, expected.contentType, {
    sizeBytes: bytes.length,
    type,
    widthPx: jpeg.ok ? jpeg.widthPx : null,
    heightPx: jpeg.ok ? jpeg.heightPx : null,
  });
}
