// The read of a recorded configuration version for the prb_app login (design §8.3 "go back to an
// earlier version", §8.4 point 4, §8.6). The stored content is checked against its hash and loaded
// again: a changed or a wrong content gives no rules. Each query is a fixed `sql` template (with
// parameters, never sql.raw); a bad drive code or version makes no query. R1-13: the list of the
// ready drives (R1-29: with their published version). R1-97: the same list with the live date,
// and a time limit for the reads of a public route.
import { DRIVE_CODE_PATTERN, encodeUtf8, loadDriveConfigText, sha256Hex } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import { sql } from 'kysely';
import type { Kysely, QueryExecutorProvider, Transaction } from 'kysely';

export type ReadVersionResult =
  | {
      ok: true;
      driveCode: string;
      version: number;
      facts: DriveFacts;
      rules: RuleConfig;
      contentHash: string;
      rulesVersion: string;
      recordedAt: Date;
    }
  | {
      ok: false;
      code: 'drive_not_found' | 'version_not_found' | 'content_hash_mismatch' | 'invalid_content';
    };

export type LatestVersionResult =
  { ok: true; version: number | null } | { ok: false; code: 'drive_not_found' };

/** The highest version of the table check `drive_config_version_version_check`. */
const MAX_VERSION = 999_999;

function isVersion(version: number): boolean {
  return Number.isInteger(version) && version >= 1 && version <= MAX_VERSION;
}

/**
 * Reads 1 recorded version of a drive. `db`: a Kysely or a transaction of the prb_app login on
 * prb_central.
 */
export async function readConfigVersion(
  db: QueryExecutorProvider,
  driveCode: string,
  version: number,
): Promise<ReadVersionResult> {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) {
    return { ok: false, code: 'drive_not_found' };
  }
  if (!isVersion(version)) {
    return { ok: false, code: 'version_not_found' };
  }
  // 1 row for a known drive; the version columns are null when the version is not recorded.
  const result = await sql<{
    content_hash: string | null;
    content: string | null;
    rules_version: string | null;
    recorded_at: Date | null;
  }>`select v.content_hash, v.content, v.rules_version, v.recorded_at
    from drive_database d
    left join drive_config_version v on v.drive_code = d.drive_code and v.version = ${version}
    where d.drive_code = ${driveCode}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) {
    return { ok: false, code: 'drive_not_found' };
  }
  const { content_hash: contentHash, content, rules_version: rulesVersion } = row;
  if (
    contentHash === null ||
    content === null ||
    rulesVersion === null ||
    row.recorded_at === null
  ) {
    return { ok: false, code: 'version_not_found' };
  }
  if (sha256Hex(encodeUtf8(content)) !== contentHash) {
    return { ok: false, code: 'content_hash_mismatch' };
  }
  const loaded = loadDriveConfigText(content);
  if (
    !loaded.ok ||
    loaded.facts.driveCode !== driveCode ||
    loaded.facts.version !== version ||
    loaded.rules.version !== rulesVersion
  ) {
    return { ok: false, code: 'invalid_content' };
  }
  return {
    ok: true,
    driveCode,
    version,
    facts: loaded.facts,
    rules: loaded.rules,
    contentHash,
    rulesVersion,
    recordedAt: row.recorded_at,
  };
}

/** The highest recorded version of a drive; `null` when the drive has no version. */
export async function latestConfigVersion(
  db: QueryExecutorProvider,
  driveCode: string,
): Promise<LatestVersionResult> {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) {
    return { ok: false, code: 'drive_not_found' };
  }
  const result = await sql<{ version: number | null }>`select max(v.version) as version
    from drive_database d
    left join drive_config_version v on v.drive_code = d.drive_code
    where d.drive_code = ${driveCode}
    group by d.drive_code`.execute(db);
  const row = result.rows[0];
  return row === undefined
    ? { ok: false, code: 'drive_not_found' }
    : { ok: true, version: row.version };
}

export interface ReadyDrive {
  driveCode: string;
  /** The published version (R1-29). */
  version: number;
}

/**
 * The drives with the state `ready` and a published version, with that version, ordered by drive
 * code (R1-29: a recorded version is not live before its publish). `db`: a Kysely or a transaction
 * of the prb_app login on prb_central.
 */
export async function listReadyDrives(db: QueryExecutorProvider): Promise<ReadyDrive[]> {
  // A fixed text with no parameter (R1-13 Q5). A drive has at most 1 published row (unique index).
  const result = await sql<{
    drive_code: string;
    version: number;
  }>`select d.drive_code, p.version
    from drive_database d
    join drive_config_publish p on p.drive_code = d.drive_code and p.state = 'published'
    where d.state = 'ready'
    order by d.drive_code`.execute(db);
  return result.rows.map((row) => ({ driveCode: row.drive_code, version: row.version }));
}

export interface PublicReadyDrive {
  driveCode: string;
  /** The published version. */
  version: number;
  /** The time when the version went live. */
  liveAt: Date;
  /** The time when the first published version of the drive went live. */
  firstLiveAt: Date;
  /** true: the version replaced an earlier published version of the drive. */
  replacesEarlier: boolean;
}

/**
 * The drives of `listReadyDrives` with the live date of the published version, ordered by drive
 * code (R1-97: the public read route). `db`: a Kysely or a transaction of the prb_app login on
 * prb_central.
 */
export async function listPublicDrives(db: QueryExecutorProvider): Promise<PublicReadyDrive[]> {
  // A fixed text with no parameter. The publish step sets live_at with the state `published`.
  const result = await sql<{
    drive_code: string;
    version: number;
    live_at: Date;
    first_live_at: Date;
    replaces_earlier: boolean;
  }>`select d.drive_code, p.version, p.live_at,
      (
        select min(f.live_at) from drive_config_publish f
        where f.drive_code = d.drive_code and f.state in ('published', 'superseded')
      ) as first_live_at,
      exists (
        select from drive_config_publish s
        where s.drive_code = d.drive_code and s.state = 'superseded'
      ) as replaces_earlier
    from drive_database d
    join drive_config_publish p on p.drive_code = d.drive_code and p.state = 'published'
    where d.state = 'ready'
    order by d.drive_code`.execute(db);
  return result.rows.map((row) => ({
    driveCode: row.drive_code,
    version: row.version,
    liveAt: row.live_at,
    firstLiveAt: row.first_live_at,
    replacesEarlier: row.replaces_earlier,
  }));
}

/**
 * Runs `read` in 1 transaction on 1 connection. The database stops each statement after `limitMs`
 * (SQL state 57014), so a read that hangs on a lock gives its connection back (R1-97).
 */
export async function withStatementLimit<T>(
  db: Kysely<unknown>,
  limitMs: number,
  read: (trx: Transaction<unknown>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`select pg_catalog.set_config('statement_timeout', ${String(limitMs)}, true)`.execute(
      trx,
    );
    return read(trx);
  });
}
