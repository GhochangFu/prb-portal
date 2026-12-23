// The 2 permissions of the staff change of a lost mobile number or e-mail address (R1-105):
// candidate.contact_change and candidate.contact_change_review.
import { describe, expect, it } from 'vitest';
import { allows, checkGrant, type GrantView, type Target } from '../src/index.js';

const ALL: Target = { kind: 'all' };
const CHANGE = 'candidate.contact_change';
const REVIEW = 'candidate.contact_change_review';

describe('the permissions of the contact change (R1-105)', () => {
  it('TC-R1-105-01 the change is for super_admin and prb_admin, the review for super_admin', () => {
    const helpdesk: GrantView = {
      code: 'helpdesk.search',
      driveCode: 'kpsi26',
      boardCode: null,
      venueCode: null,
      revokedAt: null,
    };
    // [label, role, grants, change, review]
    const rows = [
      ['super_admin', 'super_admin', [], true, true],
      ['prb_admin', 'prb_admin', [], true, false],
      ['prb_user, no grant', 'prb_user', [], false, false],
      ['prb_user, helpdesk.search', 'prb_user', [helpdesk], false, false],
      ['vle_operator', 'vle_operator', [], false, false],
      ['boss', 'boss', [], false, false],
    ] as const;
    for (const [label, role, grants, change, review] of rows) {
      expect(allows(role, grants, CHANGE, ALL), label).toBe(change);
      expect(allows(role, grants, REVIEW, ALL), label).toBe(review);
    }
    // No grant can give one of the 2 codes.
    const noDrive = { driveCode: null, boardCode: null, venueCode: null };
    for (const code of [CHANGE, REVIEW]) {
      expect(checkGrant('prb_user', code, noDrive), code).toBe('permission_not_allowed');
      expect(checkGrant('prb_admin', code, noDrive), code).toBe('role_takes_no_grants');
    }
  });
});
