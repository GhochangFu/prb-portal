// The permission helpdesk.search in the catalogue of @prb/staff (R1-25, lead decision L1): for
// super_admin and for a prb_user with an active grant in the drive; never for prb_admin (owner Q1
// stays open).
import { PERMISSIONS, PRB_ADMIN_PERMISSIONS, allows, checkGrant, type GrantView } from '@prb/staff';
import { describe, expect, it } from 'vitest';

const KPSI26 = { kind: 'drive', driveCode: 'kpsi26' } as const;

function grant(code: string, driveCode: string | null, revokedAt: Date | null = null): GrantView {
  return { code, driveCode, boardCode: null, venueCode: null, revokedAt };
}

describe('the permission helpdesk.search', () => {
  it('TC-R1-25-01 helpdesk.search is for super_admin and for a prb_user with a grant', () => {
    expect(PERMISSIONS['helpdesk.search']).toStrictEqual({
      scopes: ['drive'],
      roles: ['super_admin', 'prb_user'],
    });
    expect(PRB_ADMIN_PERMISSIONS).not.toContain('helpdesk.search');
    const active = grant('helpdesk.search', 'kpsi26');
    const cases: [string, string, GrantView[], boolean][] = [
      ['(a)', 'super_admin', [], true],
      ['(b)', 'prb_admin', [], false],
      ['(c)', 'prb_user', [active], true],
      ['(d)', 'prb_user', [grant('helpdesk.search', 'kpsi26', new Date())], false],
      ['(e)', 'prb_user', [grant('helpdesk.search', 'wbpc26')], false],
      ['(f)', 'prb_user', [grant('duplicate.check', null)], false],
      ['(g)', 'vle_operator', [active], false],
      ['(h)', 'boss', [active], false],
    ];
    for (const [label, role, grants, expected] of cases) {
      expect(allows(role, grants, 'helpdesk.search', KPSI26), label).toBe(expected);
    }
    const noDrive = { driveCode: null, boardCode: null, venueCode: null };
    const drive = { driveCode: 'kpsi26', boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', 'helpdesk.search', noDrive)).toBe('scope_not_allowed');
    expect(checkGrant('prb_user', 'helpdesk.search', drive)).toBeNull();
    expect(checkGrant('prb_admin', 'helpdesk.search', drive)).toBe('role_takes_no_grants');
  });
});
