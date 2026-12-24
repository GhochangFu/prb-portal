// The permission of the staff lock of a candidate account (R1-116): candidate.account_lock.
import { describe, expect, it } from 'vitest';
import {
  allows,
  checkGrant,
  PERMISSIONS,
  PRB_ADMIN_PERMISSIONS,
  type GrantView,
  type Target,
} from '../src/index.js';

const ALL: Target = { kind: 'all' };
const LOCK = 'candidate.account_lock';

describe('the permission of the account lock (R1-116)', () => {
  it('TC-R1-116-06 only a super admin has it, and no grant can give it', () => {
    for (const role of ['prb_admin', 'prb_user', 'vle_operator', 'boss']) {
      expect(allows(role, [], LOCK, ALL), role).toBe(false);
    }
    expect(allows('super_admin', [], LOCK, ALL)).toBe(true);
    // A PRB user with a grant of each code, also of this one (a row that no code writes).
    const grants = Object.keys(PERMISSIONS).map((code): GrantView => ({
      code,
      driveCode: null,
      boardCode: null,
      venueCode: null,
      revokedAt: null,
    }));
    expect(grants.map((grant) => grant.code)).toContain(LOCK);
    expect(allows('prb_user', grants, LOCK, ALL)).toBe(false);
    const noDrive = { driveCode: null, boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', LOCK, noDrive)).toBe('permission_not_allowed');
    expect(checkGrant('vle_operator', LOCK, noDrive)).toBe('permission_not_allowed');
    expect(checkGrant('prb_admin', LOCK, noDrive)).toBe('role_takes_no_grants');
    expect(PRB_ADMIN_PERMISSIONS).not.toContain(LOCK);
  });
});
