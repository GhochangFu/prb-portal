// The reason of a decision and the body of an unlink (R1-08, R1-50 P3).
import { UNLINK_REASON_CODES } from '@prb/duplicates';

// The longest reason of a decision or of an unlink, in code points.
export const MAX_REASON = 1000;

export type UnlinkInputError = 'reason_code_invalid' | 'reason_required' | 'reason_too_long';

// Gives the first error in this order, or null: the code is not 1 of UNLINK_REASON_CODES (exact
// compare; missing, null and '' too); the reason is missing, null, '' or only white space; the
// reason has more than MAX_REASON code points.
export function checkUnlinkInput(input: {
  reasonCode?: string | null | undefined;
  reason?: string | null | undefined;
}): UnlinkInputError | null {
  const code = input.reasonCode;
  // A search in the list, not a key of an object: 'toString' and '__proto__' are not codes.
  if (typeof code !== 'string' || !(UNLINK_REASON_CODES as readonly string[]).includes(code)) {
    return 'reason_code_invalid';
  }
  const reason = input.reason;
  if (typeof reason !== 'string' || reason.trim() === '') {
    return 'reason_required';
  }
  if (Array.from(reason).length > MAX_REASON) {
    return 'reason_too_long';
  }
  return null;
}
