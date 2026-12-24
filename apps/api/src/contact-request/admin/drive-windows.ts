// The application windows of the published drives, for the 2 warnings of the console about a drive
// that closes soon: the page of a contact change (R1-105) and the staff lock (R1-116).
import { listReadyDrives, readConfigVersion } from '@prb/drive-config/read';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';

export interface ClosingDrive {
  driveCode: string;
  name: string;
  closesAt: string; // ISO 8601
}

export interface DriveWindow {
  driveCode: string;
  name: string;
  opensAt: number; // milliseconds
  closesAt: number;
}

// The window of each published drive, or only of the drives of `only`. A version that is not readable
// is left out, with 1 warning line.
export async function readDriveWindows(
  trx: Transaction<unknown>,
  log: { logger: Logger; requestId: string | null },
  only?: ReadonlySet<string>,
): Promise<DriveWindow[]> {
  const windows: DriveWindow[] = [];
  for (const { driveCode, version } of await listReadyDrives(trx)) {
    if (only !== undefined && !only.has(driveCode)) continue;
    const read = await readConfigVersion(trx, driveCode, version);
    if (!read.ok) {
      log.logger.warn(
        {
          event: 'drive_config_unreadable',
          driveCode,
          version,
          errorCode: read.code,
          requestId: log.requestId,
        },
        'drive config unreadable',
      );
      continue;
    }
    const { facts } = read;
    windows.push({
      driveCode,
      name: facts.names.en,
      opensAt: Date.parse(facts.opensAtInstant),
      closesAt: Date.parse(facts.closesAtInstant),
    });
  }
  return windows;
}

// The drives that end after now and before now plus `within` milliseconds, the first end first.
export function closingDrivesOf(
  drives: readonly DriveWindow[],
  now: Date,
  within: number,
): ClosingDrive[] {
  const at = now.getTime();
  return drives
    .filter((drive) => drive.closesAt > at && drive.closesAt < at + within)
    .sort((a, b) => a.closesAt - b.closesAt)
    .map(({ driveCode, name, closesAt }) => ({
      driveCode,
      name,
      closesAt: new Date(closesAt).toISOString(),
    }));
}
