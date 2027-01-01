// The reads of the download of a full re-check list (R1-55, lead decisions D3 and D5): the newest
// re-check list of a version with the count of its entries of 1 kind, and the entries in keyset
// batches in the order of application_id collate "C". The API calls both functions in 1 read-only
// repeatable-read transaction, so the count and the batches see 1 snapshot. The functions write
// nothing and take no lock. Each query is a fixed `sql` template with parameters (never sql.raw).
import { sql } from 'kysely';
import { badInput, driveStateOf, refuse, versionRow } from './store.js';
import type { Db, Outcome } from './types.js';

/** The 2 lists of a re-check: the applications that are not eligible now, and the fee changes. */
export type RecheckExportList = 'not_eligible' | 'fee_changes';

/** The most entries of 1 batch (and the only batch size of the API). */
export const RECHECK_EXPORT_BATCH = 1000;

/** 1 entry of a re-check list as the table has it. The bigint columns are integer text. */
export interface RecheckExportItem {
  applicationId: string;
  status: string;
  channel: string | null;
  ageResult: string | null;
  /** `[]` when the column is null; only the string entries. */
  failedRules: string[];
  oldFeePaise: string | null;
  oldFeeCode: string | null;
  newFeePaise: string | null;
  newFeeCode: string | null;
  differencePaise: string | null;
}

/** The value of the column `kind` of a list. */
function kindOf(list: RecheckExportList): 'not_eligible' | 'fee_change' {
  return list === 'fee_changes' ? 'fee_change' : 'not_eligible';
}

/**
 * The newest complete re-check list of the version and the count of its entries of 1 kind. A run that
 * works or that failed is no list, and a dropped entry does not count (R1-92).
 */
export async function findRecheckExport(
  db: Db,
  driveCode: string,
  version: number,
  list: RecheckExportList,
): Promise<Outcome<{ recheckId: string; rows: number }>> {
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  if ((await driveStateOf(db, driveCode)) === undefined) {
    return refuse('drive_not_found');
  }
  if ((await versionRow(db, driveCode, version)) === undefined) {
    return refuse('version_not_found');
  }
  const found = await sql<{ id: string }>`select id::text as id from drive_config_recheck
    where drive_code = ${driveCode} and to_version = ${version}
      and state not in ('running', 'failed')
    order by id desc limit 1`.execute(db);
  const recheckId = found.rows[0]?.id;
  if (recheckId === undefined) {
    return refuse('recheck_not_found');
  }
  const counted = await sql<{ rows: number }>`select count(*)::int as rows
    from drive_config_recheck_item
    where recheck_id = ${recheckId}::bigint and kind = ${kindOf(list)}
      and not dropped`.execute(db);
  return { ok: true, recheckId, rows: counted.rows[0]?.rows ?? 0 };
}

interface ItemRow {
  application_id: string;
  status: string;
  channel: string | null;
  age_result: string | null;
  failed_rules: unknown;
  old_fee_paise: string | null;
  old_fee_code: string | null;
  new_fee_paise: string | null;
  new_fee_code: string | null;
  difference_paise: string | null;
}

function rulesOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((rule): rule is string => typeof rule === 'string')
    : [];
}

/**
 * 1 keyset batch of the entries of 1 kind, in the order of application_id collate "C": the
 * entries after `afterId` (all from the start when it is null), at most `limit`. Never an offset.
 * `limit` must be an integer from 1 to RECHECK_EXPORT_BATCH, else a RangeError (an error of the
 * caller, not of the user).
 */
export async function readRecheckExportItems(
  db: Db,
  input: { recheckId: string; list: RecheckExportList; afterId: string | null; limit: number },
): Promise<RecheckExportItem[]> {
  const { recheckId, list, afterId, limit } = input;
  if (!Number.isInteger(limit) || limit < 1 || limit > RECHECK_EXPORT_BATCH) {
    throw new RangeError('recheck_export_limit');
  }
  const after =
    afterId === null ? sql`` : sql`and application_id collate "C" > ${afterId} collate "C"`;
  const result = await sql<ItemRow>`select application_id, status, channel, age_result,
      failed_rules, old_fee_paise::text as old_fee_paise, old_fee_code,
      new_fee_paise::text as new_fee_paise, new_fee_code,
      difference_paise::text as difference_paise
    from drive_config_recheck_item
    where recheck_id = ${recheckId}::bigint and kind = ${kindOf(list)}
      and not dropped ${after}
    order by application_id collate "C" limit ${limit}`.execute(db);
  return result.rows.map((row): RecheckExportItem => ({
    applicationId: row.application_id,
    status: row.status,
    channel: row.channel,
    ageResult: row.age_result,
    failedRules: rulesOf(row.failed_rules),
    oldFeePaise: row.old_fee_paise,
    oldFeeCode: row.old_fee_code,
    newFeePaise: row.new_fee_paise,
    newFeeCode: row.new_fee_code,
    differencePaise: row.difference_paise,
  }));
}
