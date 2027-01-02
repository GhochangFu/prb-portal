// R1-174: the full check of a stored file of a candidate in the API. checkStoredBytes stays in the
// entry ./pure for the browser; the check of the password needs node:crypto.
import { checkStoredBytes, type FileCheck, type SlotLimits } from './check.js';
import { needsPassword } from './pdf-password.js';

/**
 * checkStoredBytes, and then for a PDF: password_protected when it does not open without a password.
 * Limits with noPassword (the official PDF, R1-131) refuse each encrypted PDF as `unreadable`.
 */
export function checkStoredFile(
  limits: SlotLimits,
  expected: { contentType: string; sha256: string },
  bytes: Uint8Array,
  sha256Base64: string,
): FileCheck {
  const check = checkStoredBytes(limits, expected, bytes, sha256Base64);
  if (!check.ok || expected.contentType !== 'application/pdf' || limits.noPassword === true) {
    return check;
  }
  return needsPassword(bytes) ? { ok: false, code: 'password_protected', params: {} } : check;
}
