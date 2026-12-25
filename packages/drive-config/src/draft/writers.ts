// The persons behind a recorded version, and its source (R1-108, owner answer Q1 (a)): the publish
// store refuses an approval of a person who changed or sent the draft of the version.
import { sql } from 'kysely';
import type { Db } from '../publish/types.js';

/** 1 recorded version with the hash of its content. */
export interface VersionKey {
  driveCode: string;
  version: number;
  contentHash: string;
}

/**
 * The staff IDs (lower case) of each person who changed or sent a draft of the version. A request
 * counts in each state (R14): the insert of the version and the end of its request are 2
 * transactions, so a recorded version can have a request that still runs. A writer row stays when
 * the draft moves to a later version: a person who wrote only a later version of the same draft is
 * then also refused, and this is the safe side. Empty: a version of the command with no draft.
 */
export async function draftWritersOf(db: Db, version: VersionKey): Promise<ReadonlySet<string>> {
  const { driveCode, contentHash } = version;
  const result = await sql<{ id: string }>`select r.requested_by::text as id
      from drive_config_record_request r
      where r.drive_code = ${driveCode} and r.version = ${version.version}
        and r.content_hash = ${contentHash}
    union
    select w.staff_id::text from drive_config_draft_writer w
      join drive_config_record_request r on r.draft_id = w.draft_id
      where r.drive_code = ${driveCode} and r.version = ${version.version}
        and r.content_hash = ${contentHash}`.execute(db);
  return new Set(result.rows.map((row) => row.id));
}

/** The source of the draft of a version, from its newest request. `null`: it has no draft. */
export async function versionOrigin(
  db: Db,
  version: VersionKey,
): Promise<{ sourceDrive: string; sourceVersion: number } | null> {
  const result = await sql<{
    source_drive_code: string;
    source_version: number;
  }>`select d.source_drive_code, d.source_version
    from drive_config_record_request r
    join drive_config_draft d on d.id = r.draft_id
    where r.drive_code = ${version.driveCode} and r.version = ${version.version}
      and r.content_hash = ${version.contentHash}
    order by r.requested_at desc, r.id desc limit 1`.execute(db);
  const row = result.rows[0];
  return row === undefined
    ? null
    : { sourceDrive: row.source_drive_code, sourceVersion: row.source_version };
}
