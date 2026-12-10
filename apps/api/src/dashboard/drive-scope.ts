// The drive scope of the dashboard (R1-24, design §10): the drives that the permission check of
// the caller allows. The check comes from the caller (allows() of @prb/staff with the role and the
// active grants that StaffGuard read for the request).
export function visibleDrives<T extends { driveCode: string }>(
  drives: readonly T[],
  can: (driveCode: string) => boolean,
): T[] {
  return drives.filter((drive) => can(drive.driveCode));
}
