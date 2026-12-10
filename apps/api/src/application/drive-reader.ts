// The current configuration of a drive (R1-14 lead decision L6; R1-13 Q5): a ready drive and its
// highest recorded version (a new draft starts with it), read through the read entry of the drive config package, which
// checks the content hash. A code that is not of the form of a drive code makes no query.
import type { DriveFacts } from '@prb/drives';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { listReadyDrives, readConfigVersion } from '@prb/drive-config/read';
import type { RuleConfig } from '@prb/rules';
import type { AccountRuntime } from '../account/account.runtime.js';

export type CurrentDrive =
  | { ok: true; facts: DriveFacts; rules: RuleConfig; version: number; rulesVersion: string }
  | { ok: false; unreadable?: { version: number; code: string } };

/** `db`: prb_central as prb_app. Not known, not ready or not readable: ok false. */
export async function readCurrentDrive(
  db: AccountRuntime['db'],
  driveCode: string,
): Promise<CurrentDrive> {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) return { ok: false };
  const ready = (await listReadyDrives(db)).find((drive) => drive.driveCode === driveCode);
  if (ready === undefined) return { ok: false };
  const read = await readConfigVersion(db, driveCode, ready.version);
  if (!read.ok) return { ok: false, unreadable: { version: ready.version, code: read.code } };
  return {
    ok: true,
    facts: read.facts,
    rules: read.rules,
    version: read.version,
    rulesVersion: read.rulesVersion,
  };
}

/**
 * A recorded version of a ready drive: the version of a draft (design §8.4, the draft keeps the
 * version it started with until the corrigendum moves it). Not readable: ok false.
 */
export async function readDriveVersion(
  db: AccountRuntime['db'],
  driveCode: string,
  version: number,
): Promise<CurrentDrive> {
  const read = await readConfigVersion(db, driveCode, version);
  if (!read.ok) return { ok: false, unreadable: { version, code: read.code } };
  return {
    ok: true,
    facts: read.facts,
    rules: read.rules,
    version: read.version,
    rulesVersion: read.rulesVersion,
  };
}
