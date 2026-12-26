// The permission of the message page (R1-114, owner decision D2 of 2026-12-23; design §10).
import { describe, expect, it } from 'vitest';
import { PERMISSIONS, allows, checkGrant } from '../src/index.js';
import type { GrantView, PermissionCode, Target } from '../src/index.js';

const CODE = 'message.search' as PermissionCode;
const ALL: Target = { kind: 'all' };

function grant(change: Partial<GrantView> = {}): GrantView {
  return {
    code: CODE,
    driveCode: null,
    boardCode: null,
    venueCode: null,
    revokedAt: null,
    ...change,
  };
}

describe('the permission message.search', () => {
  it('TC-R1-114-01 the 2 admin roles have it, a PRB user only with a grant with no drive', () => {
    expect(PERMISSIONS[CODE]).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin', 'prb_admin', 'prb_user'],
    });
    expect(allows('super_admin', [], CODE, ALL)).toBe(true);
    expect(allows('prb_admin', [], CODE, ALL)).toBe(true);
    expect(allows('prb_user', [grant()], CODE, ALL)).toBe(true);

    expect(allows('prb_user', [], CODE, ALL)).toBe(false);
    expect(allows('prb_user', [grant({ revokedAt: new Date() })], CODE, ALL)).toBe(false);
    expect(allows('prb_user', [grant({ driveCode: 'kpsi26' })], CODE, ALL)).toBe(false);
    const helpdesk = grant({ code: 'helpdesk.search', driveCode: 'kpsi26' });
    expect(allows('prb_user', [helpdesk], CODE, ALL)).toBe(false);
    expect(allows('vle_operator', [grant()], CODE, ALL)).toBe(false);
    expect(allows('boss', [grant()], CODE, ALL)).toBe(false);
  });

  it('TC-R1-114-02 only a PRB user can get the grant, and the grant has no drive', () => {
    const scope = { driveCode: null, boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', CODE, scope)).toBeNull();
    expect(checkGrant('prb_user', CODE, { ...scope, driveCode: 'kpsi26' })).toBe(
      'scope_not_allowed',
    );
    expect(checkGrant('vle_operator', CODE, scope)).toBe('permission_not_allowed');
    expect(checkGrant('prb_admin', CODE, scope)).toBe('role_takes_no_grants');
  });
});
