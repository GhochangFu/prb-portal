// The check of the body of an unlink (R1-50, P3): the order of the errors and the limits.
import { UNLINK_REASON_CODES } from '@prb/duplicates';
import { describe, expect, it } from 'vitest';
import { checkUnlinkInput, MAX_REASON } from '../src/duplicate/reason.js';

const U1 = 'Different persons: the photos and the signatures differ';
// The letter U+0995 and the vowel sign U+09BF: 2 code points.
const KI = 'কি';

describe('the check of the unlink body', () => {
  it('TC-R1-50-20 checkUnlinkInput gives the first error of the body', () => {
    // (a) to (h) of the test case.
    expect(checkUnlinkInput({ reasonCode: 'different_person', reason: U1 })).toBeNull();
    expect(checkUnlinkInput({ reasonCode: 'x', reason: '' })).toBe('reason_code_invalid');
    expect(checkUnlinkInput({ reasonCode: 'other', reason: '  ' })).toBe('reason_required');
    const almost = KI.repeat(499) + 'ক';
    expect(Array.from(almost)).toHaveLength(999);
    expect(checkUnlinkInput({ reasonCode: 'other', reason: almost })).toBeNull();
    const full = KI.repeat(500);
    expect(Array.from(full)).toHaveLength(1000);
    expect(checkUnlinkInput({ reasonCode: 'other', reason: full })).toBeNull();
    expect(checkUnlinkInput({ reasonCode: 'other', reason: 'a'.repeat(1001) })).toBe(
      'reason_too_long',
    );
    expect(checkUnlinkInput({ reasonCode: 'toString', reason: U1 })).toBe('reason_code_invalid');
    expect(checkUnlinkInput({ reasonCode: '__proto__', reason: U1 })).toBe('reason_code_invalid');

    // A missing code, and a missing, null or empty reason (U+00A0 is a no-break space).
    expect(checkUnlinkInput({})).toBe('reason_code_invalid');
    expect(checkUnlinkInput({ reasonCode: 'other' })).toBe('reason_required');
    expect(checkUnlinkInput({ reasonCode: 'other', reason: null })).toBe('reason_required');
    expect(checkUnlinkInput({ reasonCode: 'other', reason: ' ' })).toBe('reason_required');

    // 1000 code points are 2000 UTF-16 units: the limit counts code points.
    expect(checkUnlinkInput({ reasonCode: 'other', reason: '😀'.repeat(1000) })).toBeNull();

    expect(UNLINK_REASON_CODES).toStrictEqual([
      'different_person',
      'wrong_decision',
      'data_entry_error',
      'other',
    ]);
    expect(MAX_REASON).toBe(1000);
  });
});
