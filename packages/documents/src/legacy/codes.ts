// The legacy codes of the legacy form (R1-76, lead decision L6). The drive codes are the legacy
// codes: the function checks a value and gives it back with no change (no case change).
import { LegacyFormError } from './errors.js';

export type LegacyCodeKind = 'gender' | 'category' | 'serviceGroup';

const CODES: Readonly<Record<LegacyCodeKind, readonly string[]>> = {
  // T has no legacy code: the form prints T (open question OQ-3).
  gender: ['M', 'F', 'T'],
  category: ['G', 'C', 'T', 'A', 'B', 'O', 'E'],
  serviceGroup: ['N', 'E', 'H', 'C', 'V'],
};

/**
 * gender: M, F, T. category: G, C, T, A, B, O, E. serviceGroup: N, E, H, C, V; undefined or null
 * gives N (a drive with no field service_group). Each other value throws
 * LegacyFormError('legacy_code_missing', kind).
 */
export function legacyCodeOf(kind: LegacyCodeKind, value: unknown): string {
  if (kind === 'serviceGroup' && (value === undefined || value === null)) return 'N';
  if (typeof value === 'string' && CODES[kind].includes(value)) return value;
  throw new LegacyFormError('legacy_code_missing', kind);
}

/** 'Yes' for true; 'Not Applicable' for each other value. */
export function ewsTextOf(ews: unknown): 'Yes' | 'Not Applicable' {
  return ews === true ? 'Yes' : 'Not Applicable';
}
