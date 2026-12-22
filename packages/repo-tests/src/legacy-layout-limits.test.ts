// R1-90 (plan decision P1): the drive check of the legacy PDF counts a board of LEGACY_WORST.board
// code points. This guard fails when the profile limit of a board changes and the worst page 2 of
// the drive check no longer covers each candidate.
import { LEGACY_WORST } from '@prb/drives';
import { LIMITS } from '@prb/profile/rules';
import { describe, expect, it } from 'vitest';

describe('R1-90 the candidate limits of the worst page 2', () => {
  it('TC-R1-90-12 (board) the longest board of the drive check is the profile limit', () => {
    expect(LEGACY_WORST.board).toBe(LIMITS.board);
  });
});
