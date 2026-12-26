// The permission catalogue and the decision function (design §10). Deny by default.
import { describe, expect, it } from 'vitest';
import {
  GRANT_ROLES,
  PERMISSIONS,
  PRB_ADMIN_PERMISSIONS,
  STAFF_ROLES,
  allows,
  checkGrant,
  isPermissionCode,
  isStaffRole,
} from '../src/index.js';
import type { GrantView, PermissionCode, Target } from '../src/index.js';

const CODES = Object.keys(PERMISSIONS) as PermissionCode[];
const DRIVE: Target = { kind: 'drive', driveCode: 'kpsi26' };
const TARGETS: Target[] = [
  { kind: 'all' },
  DRIVE,
  { kind: 'board', driveCode: 'kpsi26', boardCode: 'B1' },
  { kind: 'venue', driveCode: 'kpsi26', venueCode: 'V1' },
];

function grant(code: string, driveCode: string, extra: Partial<GrantView> = {}): GrantView {
  return { code, driveCode, boardCode: null, venueCode: null, revokedAt: null, ...extra };
}

describe('the decision function', () => {
  it('TC-R1-07-65 the decision function denies by default', () => {
    expect(STAFF_ROLES).toEqual(['super_admin', 'prb_admin', 'prb_user', 'vle_operator']);
    expect(GRANT_ROLES).toEqual(['prb_user', 'vle_operator']);
    expect(isStaffRole('prb_user')).toBe(true);
    expect(isStaffRole('admin')).toBe(false);
    expect(isStaffRole(undefined)).toBe(false);
    expect(isPermissionCode('staff.manage')).toBe(true);
    expect(isPermissionCode('no.such.code')).toBe(false);
    expect(isPermissionCode('toString')).toBe(false);
    expect(isPermissionCode(3)).toBe(false);

    // (a) super_admin with no grant: each code, each target. R1-29: corrigendum.approve is for
    // prb_admin only, so super_admin does not have it.
    for (const code of CODES) {
      for (const target of TARGETS) {
        expect(allows('super_admin', [], code, target)).toBe(code !== 'corrigendum.approve');
      }
    }
    // (b) prb_admin: only its built-in set, in each target.
    expect(allows('prb_admin', [], 'dashboard.read', DRIVE)).toBe(true);
    expect(allows('prb_admin', [], 'staff.manage', { kind: 'all' })).toBe(false);
    for (const code of CODES) {
      for (const target of TARGETS) {
        expect(allows('prb_admin', [], code, target)).toBe(PRB_ADMIN_PERMISSIONS.includes(code));
      }
    }
    // (c) prb_user with no grant.
    expect(allows('prb_user', [], 'helpdesk.search', DRIVE)).toBe(false);
    // (d) a revoked grant.
    const revoked = grant('helpdesk.search', 'kpsi26', { revokedAt: new Date() });
    expect(allows('prb_user', [revoked], 'helpdesk.search', DRIVE)).toBe(false);
    expect(allows('prb_user', [grant('helpdesk.search', 'kpsi26')], 'helpdesk.search', DRIVE)).toBe(
      true,
    );
    // (e) a grant in kpsi26 does not give wbpc26.
    const kiosk = [grant('esahaj.kiosk', 'kpsi26')];
    expect(allows('vle_operator', kiosk, 'esahaj.kiosk', DRIVE)).toBe(true);
    expect(
      allows('vle_operator', kiosk, 'esahaj.kiosk', { kind: 'drive', driveCode: 'wbpc26' }),
    ).toBe(false);
    // A grant of the drive never gives the target `all`, and never another code.
    expect(allows('vle_operator', kiosk, 'esahaj.kiosk', { kind: 'all' })).toBe(false);
    expect(allows('vle_operator', kiosk, 'helpdesk.search', DRIVE)).toBe(false);
    // (f) an unknown role, also with a grant.
    expect(allows('admin', [grant('helpdesk.search', 'kpsi26')], 'helpdesk.search', DRIVE)).toBe(
      false,
    );
    // (g) an unknown code, also for super_admin and with a grant of the same text.
    expect(allows('super_admin', [], 'no.such.code', DRIVE)).toBe(false);
    expect(allows('prb_user', [grant('no.such.code', 'kpsi26')], 'no.such.code', DRIVE)).toBe(
      false,
    );
    // A role that is not in the roles of the code: a grant does not help.
    expect(allows('prb_user', [grant('esahaj.kiosk', 'kpsi26')], 'esahaj.kiosk', DRIVE)).toBe(
      false,
    );
    // With an empty grant list, prb_user and vle_operator get deny for each code and target.
    for (const role of ['prb_user', 'vle_operator']) {
      for (const code of CODES) {
        for (const target of TARGETS) expect(allows(role, [], code, target)).toBe(false);
      }
    }
  });

  it('TC-R1-07-65 (board and venue) a grant for 1 board does not give the drive', () => {
    const board = [grant('verification.work', 'kpsi26', { boardCode: 'B1' })];
    const at = (target: Target): boolean => allows('prb_user', board, 'verification.work', target);
    expect(at({ kind: 'board', driveCode: 'kpsi26', boardCode: 'B1' })).toBe(true);
    expect(at({ kind: 'board', driveCode: 'kpsi26', boardCode: 'B2' })).toBe(false);
    expect(at({ kind: 'board', driveCode: 'kpsi26', boardCode: 'b1' })).toBe(false);
    expect(at(DRIVE)).toBe(false);
    expect(at({ kind: 'venue', driveCode: 'kpsi26', venueCode: 'B1' })).toBe(false);
    expect(at({ kind: 'board', driveCode: 'KPSI26', boardCode: 'B1' })).toBe(false);
    expect(at({ kind: 'drive', driveCode: 'KPSI26' })).toBe(false);

    const venue = [grant('interview.marks', 'kpsi26', { venueCode: 'V1' })];
    const atVenue = (target: Target): boolean =>
      allows('prb_user', venue, 'interview.marks', target);
    expect(atVenue({ kind: 'venue', driveCode: 'kpsi26', venueCode: 'V1' })).toBe(true);
    expect(atVenue({ kind: 'venue', driveCode: 'kpsi26', venueCode: 'V2' })).toBe(false);
    expect(atVenue({ kind: 'board', driveCode: 'kpsi26', boardCode: 'V1' })).toBe(false);
    expect(atVenue(DRIVE)).toBe(false);

    // A grant of the whole drive gives each board and each venue of that drive.
    const whole = [grant('verification.work', 'kpsi26')];
    expect(
      allows('prb_user', whole, 'verification.work', {
        kind: 'board',
        driveCode: 'kpsi26',
        boardCode: 'B2',
      }),
    ).toBe(true);
    expect(
      allows('prb_user', whole, 'verification.work', {
        kind: 'venue',
        driveCode: 'kpsi26',
        venueCode: 'V9',
      }),
    ).toBe(true);
    expect(
      allows('prb_user', whole, 'verification.work', {
        kind: 'board',
        driveCode: 'wbpc26',
        boardCode: 'B2',
      }),
    ).toBe(false);
  });

  it('TC-R1-07-65 (grant rules) checkGrant gives the first refusal', () => {
    const drive = { driveCode: 'kpsi26', boardCode: null, venueCode: null };
    // (a)
    expect(checkGrant('prb_user', 'no.such.code', drive)).toBe('unknown_permission');
    expect(checkGrant('prb_admin', 'no.such.code', drive)).toBe('unknown_permission');
    // (b) no drive: a grant always names 1 drive.
    expect(checkGrant('prb_user', 'helpdesk.search', { ...drive, driveCode: '' })).toBe(
      'scope_not_allowed',
    );
    expect(checkGrant('prb_user', 'interview.marks', { ...drive, driveCode: '' })).toBe(
      'scope_not_allowed',
    );
    // (d)
    expect(checkGrant('prb_user', 'staff.manage', drive)).toBe('permission_not_allowed');
    // (e)
    expect(checkGrant('prb_user', 'payment.reconcile', { ...drive, boardCode: 'B1' })).toBe(
      'scope_not_allowed',
    );
    // (f)
    expect(
      checkGrant('prb_user', 'verification.work', { ...drive, boardCode: 'B1', venueCode: 'V1' }),
    ).toBe('scope_not_allowed');
    // (g)
    expect(checkGrant('prb_user', 'esahaj.kiosk', drive)).toBe('permission_not_allowed');
    // (h)
    expect(checkGrant('prb_admin', 'helpdesk.search', drive)).toBe('role_takes_no_grants');
    expect(checkGrant('super_admin', 'helpdesk.search', drive)).toBe('role_takes_no_grants');
    // The grants that the catalogue accepts.
    expect(checkGrant('prb_user', 'helpdesk.search', drive)).toBeNull();
    expect(checkGrant('prb_user', 'verification.work', { ...drive, boardCode: 'B1' })).toBeNull();
    expect(checkGrant('prb_user', 'interview.marks', { ...drive, venueCode: 'V1' })).toBeNull();
    expect(checkGrant('prb_user', 'interview.marks', { ...drive, boardCode: 'B1' })).toBe(
      'scope_not_allowed',
    );
    expect(checkGrant('vle_operator', 'esahaj.kiosk', drive)).toBeNull();
    expect(checkGrant('vle_operator', 'helpdesk.search', drive)).toBe('permission_not_allowed');
  });

  it('TC-R1-07-65 (dashboard) only super_admin and prb_admin have dashboard.read (§10)', () => {
    const drive = { driveCode: 'kpsi26', boardCode: null, venueCode: null };
    expect(PERMISSIONS['dashboard.read'].roles).toEqual(['super_admin', 'prb_admin']);
    expect(checkGrant('prb_user', 'dashboard.read', drive)).toBe('permission_not_allowed');
    expect(checkGrant('vle_operator', 'dashboard.read', drive)).toBe('permission_not_allowed');
    // A grant row that the catalogue does not allow gives no permission.
    expect(allows('prb_user', [grant('dashboard.read', 'kpsi26')], 'dashboard.read', DRIVE)).toBe(
      false,
    );
    expect(allows('prb_admin', [], 'dashboard.read', DRIVE)).toBe(true);
    expect(allows('super_admin', [], 'dashboard.read', DRIVE)).toBe(true);
  });

  it('TC-R1-08-39 duplicate.check is for super_admin and for a prb_user with a grant with no drive', () => {
    expect(PERMISSIONS['duplicate.check']).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin', 'prb_user'],
    });
    const ALL: Target = { kind: 'all' };
    const G: GrantView = {
      code: 'duplicate.check',
      driveCode: null,
      boardCode: null,
      venueCode: null,
      revokedAt: null,
    };
    expect(allows('super_admin', [], 'duplicate.check', ALL), '(a)').toBe(true);
    expect(allows('prb_user', [G], 'duplicate.check', ALL), '(b)').toBe(true);
    expect(
      allows('prb_user', [{ ...G, revokedAt: new Date() }], 'duplicate.check', ALL),
      '(c)',
    ).toBe(false);
    expect(allows('prb_admin', [], 'duplicate.check', ALL), '(d)').toBe(false);
    expect(allows('vle_operator', [G], 'duplicate.check', ALL), '(e)').toBe(false);
    expect(
      allows('prb_user', [grant('duplicate.review', 'kpsi26')], 'duplicate.check', ALL),
      '(f)',
    ).toBe(false);
    expect(allows('prb_user', [], 'duplicate.check', ALL), '(g)').toBe(false);
    expect(allows('prb_user', [G], 'helpdesk.search', ALL), '(h)').toBe(false);
    // A grant with no drive covers only the target all.
    expect(allows('prb_user', [G], 'duplicate.check', DRIVE)).toBe(false);
    // A row with no drive of a code with the scope drive gives no access.
    expect(allows('prb_user', [{ ...G, code: 'helpdesk.search' }], 'helpdesk.search', DRIVE)).toBe(
      false,
    );
  });

  it('TC-R1-08-40 a grant of duplicate.check has no drive', () => {
    const none = { driveCode: null, boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', 'duplicate.check', none), '(a)').toBeNull();
    expect(checkGrant('prb_user', 'duplicate.check', { ...none, driveCode: 'kpsi26' }), '(b)').toBe(
      'scope_not_allowed',
    );
    expect(checkGrant('vle_operator', 'duplicate.check', none), '(c)').toBe(
      'permission_not_allowed',
    );
    expect(checkGrant('prb_admin', 'duplicate.check', none), '(d)').toBe('role_takes_no_grants');
    expect(checkGrant('prb_user', 'helpdesk.search', none), '(e)').toBe('scope_not_allowed');
    expect(checkGrant('prb_user', 'duplicate.check', { ...none, boardCode: 'B1' }), '(f)').toBe(
      'scope_not_allowed',
    );
  });

  it('TC-R1-29-01 the 3 new codes and the built-in list', () => {
    expect(PERMISSIONS['config.publish']).toStrictEqual({
      scopes: ['drive'],
      roles: ['super_admin'],
    });
    expect(PERMISSIONS['config.read']).toStrictEqual({
      scopes: ['drive'],
      roles: ['super_admin', 'prb_admin'],
    });
    expect(PERMISSIONS['corrigendum.approve']).toStrictEqual({
      scopes: ['drive'],
      roles: ['prb_admin'],
    });
    expect(PRB_ADMIN_PERMISSIONS).toStrictEqual([
      'dashboard.read',
      'results.confirm',
      'audit.read',
      'duplicate.unlink',
      'duplicate.read',
      'config.read',
      'corrigendum.approve',
      // R1-68
      'hold.decide',
      // R1-105
      'candidate.contact_change',
      // R1-107
      'master.read',
      // R1-114
      'message.search',
    ]);
    // R1-26: duplicate.read is the 19th code. R1-68: hold.decide is the 20th. R1-105 adds
    // candidate.contact_change and candidate.contact_change_review.
    // R1-107 adds master.read and master.manage. R1-116 adds candidate.account_lock.
    // R1-114 adds message.search.
    expect(Object.keys(PERMISSIONS)).toHaveLength(26);
    const earlier = {
      'staff.manage': { scopes: ['all'], roles: ['super_admin'] },
      'audit.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
      'dashboard.read': { scopes: ['all', 'drive'], roles: ['super_admin', 'prb_admin'] },
      'results.confirm': { scopes: ['drive'], roles: ['super_admin', 'prb_admin'] },
      'helpdesk.search': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
      'verification.work': {
        scopes: ['drive', 'board', 'venue'],
        roles: ['super_admin', 'prb_user'],
      },
      'document.check': { scopes: ['drive', 'board', 'venue'], roles: ['super_admin', 'prb_user'] },
      'interview.marks': { scopes: ['drive', 'venue'], roles: ['super_admin', 'prb_user'] },
      'payment.reconcile': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
      'caste_change.review': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
      'duplicate.review': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
      'duplicate.check': { scopes: ['all'], roles: ['super_admin', 'prb_user'] },
      'esahaj.kiosk': { scopes: ['drive'], roles: ['super_admin', 'vle_operator'] },
      // R1-50 (merged before R1-29).
      'duplicate.unlink': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
    };
    expect(Object.keys(earlier)).toHaveLength(14);
    for (const [code, rule] of Object.entries(earlier)) {
      expect(PERMISSIONS[code as PermissionCode], code).toStrictEqual(rule);
    }
  });

  const NEW_CODES = ['config.publish', 'config.read', 'corrigendum.approve'] as const;
  const EXPECTED: Record<string, readonly [boolean, boolean, boolean]> = {
    super_admin: [true, true, false],
    prb_admin: [false, true, true],
    prb_user: [false, false, false],
    vle_operator: [false, false, false],
    boss: [false, false, false],
  };
  it.each(['kp_cons_2024', 'wbp_si_2024'])(
    'TC-R1-29-02 allows() for each role and each new code (drive %s)',
    (driveCode) => {
      const target: Target = { kind: 'drive', driveCode };
      for (const [role, expected] of Object.entries(EXPECTED)) {
        // A forged active grant of each new code, in kp_cons_2024.
        const forged = NEW_CODES.map((code) => grant(code, 'kp_cons_2024'));
        NEW_CODES.forEach((code, index) => {
          expect(allows(role, forged, code, target), `${role} ${code}`).toBe(
            role === 'boss' ? false : expected[index],
          );
        });
      }
    },
  );
});

describe('the permission duplicate.unlink (R1-50)', () => {
  const ALL: Target = { kind: 'all' };
  const noDrive = (code: string): GrantView => ({
    code,
    driveCode: null,
    boardCode: null,
    venueCode: null,
    revokedAt: null,
  });

  it('TC-R1-50-04 duplicate.unlink is for super_admin and built-in for prb_admin', () => {
    expect(PERMISSIONS['duplicate.unlink']).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin', 'prb_admin'],
    });
    expect(PRB_ADMIN_PERMISSIONS).toStrictEqual([
      'dashboard.read',
      'results.confirm',
      'audit.read',
      'duplicate.unlink',
      'duplicate.read',
      'config.read',
      'corrigendum.approve',
      // R1-68
      'hold.decide',
      // R1-105
      'candidate.contact_change',
      // R1-107
      'master.read',
      // R1-114
      'message.search',
    ]);
    // (a) to (e)
    expect(allows('super_admin', [], 'duplicate.unlink', ALL)).toBe(true);
    expect(allows('prb_admin', [], 'duplicate.unlink', ALL)).toBe(true);
    expect(allows('prb_user', [noDrive('duplicate.unlink')], 'duplicate.unlink', ALL)).toBe(false);
    expect(allows('prb_user', [noDrive('duplicate.check')], 'duplicate.unlink', ALL)).toBe(false);
    expect(allows('vle_operator', [], 'duplicate.unlink', ALL)).toBe(false);
    // (f) no change of R1-08: prb_admin does not get the queue.
    expect(allows('prb_admin', [], 'duplicate.check', ALL)).toBe(false);
  });

  it('TC-R1-50-05 no role can get a grant of duplicate.unlink', () => {
    const none = { driveCode: null, boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', 'duplicate.unlink', none)).toBe('permission_not_allowed');
    expect(checkGrant('prb_user', 'duplicate.unlink', { ...none, driveCode: 'kpsi26' })).toBe(
      'permission_not_allowed',
    );
    expect(checkGrant('vle_operator', 'duplicate.unlink', none)).toBe('permission_not_allowed');
    expect(checkGrant('prb_admin', 'duplicate.unlink', none)).toBe('role_takes_no_grants');
    expect(checkGrant('super_admin', 'duplicate.unlink', none)).toBe('role_takes_no_grants');
  });
});

describe('the permission audit.export (R1-28)', () => {
  const ALL: Target = { kind: 'all' };
  const noDrive = (code: string): GrantView => ({
    code,
    driveCode: null,
    boardCode: null,
    venueCode: null,
    revokedAt: null,
  });

  it('TC-R1-28-01: audit.export is for super_admin only and audit.read stays', () => {
    expect(PERMISSIONS['audit.export' as PermissionCode]).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin'],
    });
    expect(PERMISSIONS['audit.read']).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin', 'prb_admin'],
    });
    expect(PRB_ADMIN_PERMISSIONS).toContain('audit.read');
    expect(PRB_ADMIN_PERMISSIONS).not.toContain('audit.export');
    const expected: Record<string, readonly [boolean, boolean]> = {
      super_admin: [true, true],
      prb_admin: [true, false],
      prb_user: [false, false],
      vle_operator: [false, false],
      boss: [false, false],
    };
    const codes = ['audit.read', 'audit.export'] as const;
    for (const [role, values] of Object.entries(expected)) {
      codes.forEach((code, index) => {
        // 1 active grant of the code with no drive.
        expect(allows(role, [noDrive(code)], code, ALL), `${role} ${code}`).toBe(values[index]);
      });
    }
    const none = { driveCode: null, boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', 'audit.read', none)).toBe('permission_not_allowed');
    expect(checkGrant('prb_user', 'audit.export', none)).toBe('permission_not_allowed');
    expect(checkGrant('prb_admin', 'audit.export', none)).toBe('role_takes_no_grants');
  });
});

describe('the permission duplicate.read (R1-26)', () => {
  const R = 'duplicate.read';
  const ALL: Target = { kind: 'all' };
  const noDrive = (code: string): GrantView => ({
    code,
    driveCode: null,
    boardCode: null,
    venueCode: null,
    revokedAt: null,
  });

  it('TC-R1-26-01 duplicate.read is built-in for prb_admin and comes to a prb_user only through a grant of duplicate.check', () => {
    expect(PERMISSIONS[R]).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin', 'prb_admin', 'prb_user'],
    });
    const check = noDrive('duplicate.check');
    expect(allows('super_admin', [], R, ALL), '(a)').toBe(true);
    expect(allows('prb_admin', [], R, ALL), '(b)').toBe(true);
    expect(allows('prb_user', [check], R, ALL), '(c)').toBe(true);
    expect(allows('prb_user', [{ ...check, revokedAt: new Date() }], R, ALL), '(d)').toBe(false);
    expect(allows('prb_user', [grant('duplicate.review', 'kpsi26')], R, ALL), '(e)').toBe(false);
    expect(allows('prb_user', [], R, ALL), '(f)').toBe(false);
    expect(allows('vle_operator', [check], R, ALL), '(g)').toBe(false);
    expect(allows('boss', [check], R, ALL), '(h)').toBe(false);
    // A stored grant of the code itself gives nothing; a grant of duplicate.check in 1 drive does
    // not cover the target `all`.
    expect(allows('prb_user', [noDrive(R)], R, ALL)).toBe(false);
    expect(allows('prb_user', [grant('duplicate.check', 'kpsi26')], R, ALL)).toBe(false);
    expect(allows('prb_admin', [], 'duplicate.check', ALL), '(i)').toBe(false);
    expect(allows('prb_user', [check], 'duplicate.unlink', ALL), '(j)').toBe(false);

    expect(PRB_ADMIN_PERMISSIONS).toContain(R);
    expect(PRB_ADMIN_PERMISSIONS).toContain('duplicate.unlink');
    expect(PRB_ADMIN_PERMISSIONS).not.toContain('duplicate.check');
    const none = { driveCode: null, boardCode: null, venueCode: null };
    expect(checkGrant('prb_user', R, none)).toBe('permission_not_allowed');
    expect(checkGrant('prb_user', 'duplicate.check', none)).toBeNull();
    expect(checkGrant('prb_admin', R, none)).toBe('role_takes_no_grants');
  });
});

describe('the permission hold.decide (R1-68)', () => {
  it('TC-R1-68-10 hold.decide is for super_admin and built-in for prb_admin', () => {
    expect(PERMISSIONS['hold.decide']).toStrictEqual({
      scopes: ['all', 'drive'],
      roles: ['super_admin', 'prb_admin'],
    });
    expect(PRB_ADMIN_PERMISSIONS).toStrictEqual([
      'dashboard.read',
      'results.confirm',
      'audit.read',
      'duplicate.unlink',
      'duplicate.read',
      'config.read',
      'corrigendum.approve',
      'hold.decide',
      // R1-105
      'candidate.contact_change',
      // R1-107
      'master.read',
      // R1-114
      'message.search',
    ]);
    const target: Target = { kind: 'drive', driveCode: 't_nofee_2024' };
    const noDrive: GrantView = {
      code: 'duplicate.check',
      driveCode: null,
      boardCode: null,
      venueCode: null,
      revokedAt: null,
    };
    expect(allows('super_admin', [], 'hold.decide', target), '(a)').toBe(true);
    expect(allows('prb_admin', [], 'hold.decide', target), '(b)').toBe(true);
    expect(
      allows('prb_user', [grant('hold.decide', 't_nofee_2024')], 'hold.decide', target),
      '(c)',
    ).toBe(false);
    expect(allows('prb_user', [noDrive], 'hold.decide', target), '(d)').toBe(false);
    expect(allows('vle_operator', [], 'hold.decide', target), '(e)').toBe(false);
  });
});

describe('the permissions of the master data (R1-107)', () => {
  it('TC-R1-107-05 master.read and master.manage: the roles, the scope all and no grant', () => {
    const ALL: Target = { kind: 'all' };
    const noDrive = (code: string): GrantView => ({
      code,
      driveCode: null,
      boardCode: null,
      venueCode: null,
      revokedAt: null,
    });
    expect(PERMISSIONS['master.read' as PermissionCode]).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin', 'prb_admin'],
    });
    expect(PERMISSIONS['master.manage' as PermissionCode]).toStrictEqual({
      scopes: ['all'],
      roles: ['super_admin'],
    });
    expect(PRB_ADMIN_PERMISSIONS).toContain('master.read');
    expect(PRB_ADMIN_PERMISSIONS).not.toContain('master.manage');
    const expected: Record<string, readonly [boolean, boolean]> = {
      super_admin: [true, true],
      prb_admin: [true, false],
      prb_user: [false, false],
      vle_operator: [false, false],
      boss: [false, false],
    };
    const codes = ['master.read', 'master.manage'] as const;
    for (const [role, values] of Object.entries(expected)) {
      codes.forEach((code, index) => {
        // With no grant, and with 1 active grant of the code with no drive.
        expect(allows(role, [], code, ALL), `${role} ${code}`).toBe(values[index]);
        expect(allows(role, [noDrive(code)], code, ALL), `${role} ${code} grant`).toBe(
          values[index],
        );
      });
    }
    const none = { driveCode: null, boardCode: null, venueCode: null };
    for (const code of codes) {
      expect(checkGrant('prb_user', code, none), code).toBe('permission_not_allowed');
      expect(checkGrant('vle_operator', code, none), code).toBe('permission_not_allowed');
      expect(checkGrant('prb_admin', code, none), code).toBe('role_takes_no_grants');
    }
  });
});
