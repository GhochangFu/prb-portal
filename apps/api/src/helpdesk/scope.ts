// The drive scope of the helpdesk (R1-25, planner decision P2, design §10): the ready drives in
// which helpdesk.search allows the caller (allows() of @prb/staff with the role and the active
// grants that StaffGuard read for the request).
import { GRANT_ROLES, allows, isStaffRole, type GrantView } from '@prb/staff';
import { visibleDrives } from '../dashboard/drive-scope.js';

const PERMISSION = 'helpdesk.search';

export interface HelpdeskScope {
  drives: string[]; // D: the drive codes, in the order of the ready drives
  // true: a role with built-in permissions (super_admin) also finds a candidate with no visible
  // application. A role of GRANT_ROLES finds only a candidate with 1 visible application or more.
  allCandidates: boolean;
}

export function helpdeskScope(
  readyDrives: readonly { driveCode: string }[],
  role: string,
  grants: readonly GrantView[],
): HelpdeskScope {
  const drives = visibleDrives(readyDrives, (driveCode) =>
    allows(role, grants, PERMISSION, { kind: 'drive', driveCode }),
  ).map((drive) => drive.driveCode);
  return { drives, allCandidates: !(isStaffRole(role) && GRANT_ROLES.includes(role)) };
}
