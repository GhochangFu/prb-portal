// The reason of a decision and the body of an unlink (R1-08, R1-50 P3).
import { UNLINK_REASON_CODES } from '@prb/duplicates';

// The longest reason of a decision or of an unlink, in code points.
export const MAX_REASON = 1000;

export type ReasonError = 'reason_required' | 'reason_too_long';
export type UnlinkInputError = 'reason_code_invalid' | ReasonError;

// The rule of the reason of a decision (R1-08) and of an unlink (R1-50): reason_required when the
// reason is not a string, '' or only white space; reason_too_long when it has more than
// MAX_REASON code points. Else the reason.
export function checkReason(reason: unknown): { reason: string } | { error: ReasonError } {
  if (typeof reason !== 'string' || reason.trim() === '') return { error: 'reason_required' };
  if (Array.from(reason).length > MAX_REASON) return { error: 'reason_too_long' };
  return { reason };
}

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
  const checked = checkReason(input.reason);
  return 'error' in checked ? checked.error : null;
}
