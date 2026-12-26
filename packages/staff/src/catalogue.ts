// The staff roles and the permission catalogue (design §10), and the decision function. Deny by
// default: a role, a code or a scope that the catalogue does not know gives false.

export const STAFF_ROLES = ['super_admin', 'prb_admin', 'prb_user', 'vle_operator'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type ScopeKind = 'all' | 'drive' | 'board' | 'venue';

export interface PermissionRule {
  scopes: readonly ScopeKind[]; // the kinds of scope that a grant or a route can have
  roles: readonly StaffRole[]; // the roles that can have the permission
}

export const PERMISSIONS = {
  'staff.manage': { scopes: ['all'], roles: ['super_admin'] },
  'audit.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
  // R1-28: the CSV export of the audit log. No grant can give it: only super_admin has it.
  'audit.export': { scopes: ['all'], roles: ['super_admin'] },
  'dashboard.read': { scopes: ['all', 'drive'], roles: ['super_admin', 'prb_admin'] },
  'results.confirm': { scopes: ['drive'], roles: ['super_admin', 'prb_admin'] },
  'helpdesk.search': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'verification.work': { scopes: ['drive', 'board', 'venue'], roles: ['super_admin', 'prb_user'] },
  'document.check': { scopes: ['drive', 'board', 'venue'], roles: ['super_admin', 'prb_user'] },
  'interview.marks': { scopes: ['drive', 'venue'], roles: ['super_admin', 'prb_user'] },
  'payment.reconcile': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'caste_change.review': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'duplicate.review': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  // R1-08: the central queue of the duplicate check. The pairs are pairs of accounts, which are
  // valid for all drives: a grant of this code has no drive.
  'duplicate.check': { scopes: ['all'], roles: ['super_admin', 'prb_user'] },
  // R1-50: the unlink of a wrong link of 2 accounts. Built-in for prb_admin; a prb_user cannot
  // get it (R1-08 owner answer Q7: only a PRB admin or a super admin).
  'duplicate.unlink': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
  // R1-26: the read of the duplicate queue (the list and 1 pair). Built-in for prb_admin. No grant
  // can give it: a prb_user has it through an active grant of duplicate.check (IMPLIED_BY).
  'duplicate.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin', 'prb_user'] },
  // R1-68: the queue of the held applications of a drive and the decision of a hold (design §7).
  // Built-in for prb_admin; a prb_user cannot get it.
  'hold.decide': { scopes: ['all', 'drive'], roles: ['super_admin', 'prb_admin'] },
  'esahaj.kiosk': { scopes: ['drive'], roles: ['super_admin', 'vle_operator'] },
  // R1-29: the publish of the drive configuration, the read of it, and the approval of a
  // corrigendum. No grant can give them: only the built-in rules of the roles apply.
  'config.publish': { scopes: ['drive'], roles: ['super_admin'] },
  'config.read': { scopes: ['drive'], roles: ['super_admin', 'prb_admin'] },
  'corrigendum.approve': { scopes: ['drive'], roles: ['prb_admin'] },
  // R1-105: the staff change of a lost mobile number or e-mail address. A candidate account is
  // valid for all drives: the scope is `all` and no grant can give one of the 2 codes.
  'candidate.contact_change': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
  'candidate.contact_change_review': { scopes: ['all'], roles: ['super_admin'] },
  // R1-116: the staff lock of a candidate account, the lock and the unlock. No grant can give it.
  'candidate.account_lock': { scopes: ['all'], roles: ['super_admin'] },
  // R1-107: the read of the master data (the 5 area lists) and the export. Built-in for prb_admin.
  // No grant can give it.
  'master.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
  // R1-107 (lead decision L1): each change of the master data. No grant can give it.
  'master.manage': { scopes: ['all'], roles: ['super_admin'] },
  // R1-114: the search of the saved messages (owner decision D2 of 2026-12-23). A message has no
  // drive: a grant of this code has no drive. Built-in for prb_admin.
  'message.search': { scopes: ['all'], roles: ['super_admin', 'prb_admin', 'prb_user'] },
} as const satisfies Record<string, PermissionRule>;

export type PermissionCode = keyof typeof PERMISSIONS;

// The built-in permissions of prb_admin, in all drives.
export const PRB_ADMIN_PERMISSIONS: readonly PermissionCode[] = [
  'dashboard.read',
  'results.confirm',
  'audit.read',
  'duplicate.unlink',
  'duplicate.read',
  'config.read',
  'corrigendum.approve',
  'hold.decide',
  'candidate.contact_change',
  'master.read',
  'message.search',
];

// A code of this map has no grant of its own. A role of GRANT_ROLES has it when an active grant of
// the implying code covers the target (R1-26).
export const IMPLIED_BY: Readonly<Partial<Record<PermissionCode, PermissionCode>>> = {
  'duplicate.read': 'duplicate.check',
};

// The roles that get their permissions only from grants.
export const GRANT_ROLES: readonly StaffRole[] = ['prb_user', 'vle_operator'];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value);
}

// Only the own keys of the catalogue: 'toString' and the other keys of Object are not codes.
export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && Object.hasOwn(PERMISSIONS, value);
}

export interface GrantScope {
  driveCode: string | null; // null: a grant with no drive, only for a code with the scope `all`
  boardCode: string | null;
  venueCode: string | null;
}

export interface GrantView extends GrantScope {
  code: string;
  revokedAt: Date | null;
}

export type Target =
  | { kind: 'all' }
  | { kind: 'drive'; driveCode: string }
  | { kind: 'board'; driveCode: string; boardCode: string }
  | { kind: 'venue'; driveCode: string; venueCode: string };

// true when the active grant covers the target. The target `all`: only a grant with no drive, no
// board and no venue. Each other target: the same drive (a grant with no drive covers none), and
// the whole drive, or the same board for a board target, or the same venue for a venue target.
// Each compare is exact.
function covers(grant: GrantView, target: Target): boolean {
  if (grant.revokedAt !== null) return false;
  if (target.kind === 'all') {
    return grant.driveCode === null && grant.boardCode === null && grant.venueCode === null;
  }
  if (grant.driveCode === null || grant.driveCode !== target.driveCode) return false;
  if (grant.boardCode === null && grant.venueCode === null) return true;
  if (target.kind === 'board')
    return grant.venueCode === null && grant.boardCode === target.boardCode;
  if (target.kind === 'venue')
    return grant.boardCode === null && grant.venueCode === target.venueCode;
  return false;
}

// Deny by default. false for an unknown role, an unknown code, and a role that is not in the
// roles of the code. super_admin: true. prb_admin: true only for PRB_ADMIN_PERMISSIONS (each
// target). prb_user and vle_operator: true only when an active grant of the code (of the implying
// code for a code of IMPLIED_BY) covers the target (the target `all`: only a grant with no drive,
// R1-08).
export function allows(
  role: string,
  grants: readonly GrantView[],
  code: string,
  target: Target,
): boolean {
  if (!isStaffRole(role) || !isPermissionCode(code)) return false;
  const rule: PermissionRule = PERMISSIONS[code];
  if (!rule.roles.includes(role)) return false;
  if (role === 'super_admin') return true;
  if (role === 'prb_admin') return PRB_ADMIN_PERMISSIONS.includes(code);
  const grantCode = Object.hasOwn(IMPLIED_BY, code) ? IMPLIED_BY[code] : code;
  return grants.some((grant) => grant.code === grantCode && covers(grant, target));
}

export type GrantRefusal =
  'unknown_permission' | 'role_takes_no_grants' | 'permission_not_allowed' | 'scope_not_allowed';

// The kind of the scope of a grant, or undefined when it is not a valid scope: a grant names 1
// drive (planner decision P7 of R1-07), and never both a board and a venue. A grant with no drive
// (null, R1-08) has the kind `all`, and no board and no venue.
function grantScopeKind(scope: GrantScope): ScopeKind | undefined {
  if (scope.driveCode === '') return undefined;
  if (scope.driveCode === null) {
    return scope.boardCode === null && scope.venueCode === null ? 'all' : undefined;
  }
  if (scope.boardCode !== null && scope.venueCode !== null) return undefined;
  if (scope.boardCode !== null) return 'board';
  if (scope.venueCode !== null) return 'venue';
  return 'drive';
}

// The first refusal in this order, or null: the code is not in the catalogue; the role is not in
// GRANT_ROLES; the code is in IMPLIED_BY (it has no grant of its own) or the role is not in the
// roles of the code; the scope is not valid, or its kind is not in the scopes of the code (a grant
// with no drive only for a code with the scope `all`).
export function checkGrant(role: StaffRole, code: string, scope: GrantScope): GrantRefusal | null {
  if (!isPermissionCode(code)) return 'unknown_permission';
  if (!GRANT_ROLES.includes(role)) return 'role_takes_no_grants';
  if (Object.hasOwn(IMPLIED_BY, code)) return 'permission_not_allowed';
  const rule: PermissionRule = PERMISSIONS[code];
  if (!rule.roles.includes(role)) return 'permission_not_allowed';
  const kind = grantScopeKind(scope);
  if (kind === undefined || !rule.scopes.includes(kind)) return 'scope_not_allowed';
  return null;
}
