// The store of the files of a draft (R1-15 lead decision L3, planner decision P10): the only file
// of the API with SQL for the table application_file of a drive database. Each query is a Kysely
// builder call or a fixed sql template with parameters. prb_app can read, add and change a row;
// it cannot remove one.
import { sql } from 'kysely';
import type { DriveDb, DriveTrx } from './drive-connections.provider.js';

export interface FileRow {
  id: string;
  candidateId: string;
  uploadId: string;
  slot: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  configVersion: number;
  state: 'pending' | 'checked' | 'refused' | 'replaced';
  refusalCode: string | null;
  issuedAt: Date;
  checkedAt: Date | null;
  printState: 'none' | 'made' | 'skipped' | 'failed';
}

const COLUMNS = [
  'id',
  'candidate_id',
  'upload_id',
  'slot',
  'object_key',
  'content_type',
  'size_bytes',
  'sha256',
  'config_version',
  'state',
  'refusal_code',
  'issued_at',
  'checked_at',
  'print_state',
] as const;

interface Selected {
  id: string;
  candidate_id: string;
  upload_id: string;
  slot: string;
  object_key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  config_version: number;
  state: FileRow['state'];
  refusal_code: string | null;
  issued_at: Date;
  checked_at: Date | null;
  print_state: FileRow['printState'];
}

function fileRowOf(row: Selected): FileRow {
  return {
    id: row.id,
    candidateId: row.candidate_id,
    uploadId: row.upload_id,
    slot: row.slot,
    objectKey: row.object_key,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    configVersion: row.config_version,
    state: row.state,
    refusalCode: row.refusal_code,
    issuedAt: row.issued_at,
    checkedAt: row.checked_at,
    printState: row.print_state,
  };
}

/** The checked files of a candidate (at most 1 for each slot), ordered by id. */
export async function readCheckedFiles(
  db: DriveDb | DriveTrx,
  candidateId: string,
): Promise<FileRow[]> {
  const rows = await db
    .selectFrom('application_file')
    .select(COLUMNS)
    .where('candidate_id', '=', candidateId)
    .where('state', '=', 'checked')
    .orderBy('id')
    .execute();
  return rows.map(fileRowOf);
}

/** The number of rows with issued_at > since, and the oldest issued_at of them. */
export async function countLinksSince(
  trx: DriveDb | DriveTrx,
  candidateId: string,
  since: Date,
): Promise<{ count: number; oldest: Date | null }> {
  const row = await trx
    .selectFrom('application_file')
    .select((eb) => [
      eb.fn.countAll<string>().as('count'),
      eb.fn.min<Date | null>('issued_at').as('oldest'),
    ])
    .where('candidate_id', '=', candidateId)
    .where('issued_at', '>', since)
    .executeTakeFirstOrThrow();
  return { count: Number(row.count), oldest: row.oldest };
}

/** A new pending row. The id of the row. */
export async function insertPendingFile(
  trx: DriveTrx,
  row: {
    candidateId: string;
    uploadId: string;
    slot: string;
    objectKey: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
    configVersion: number;
    now: Date;
  },
): Promise<string> {
  const made = await trx
    .insertInto('application_file')
    .values({
      candidate_id: row.candidateId,
      upload_id: row.uploadId,
      slot: row.slot,
      object_key: row.objectKey,
      content_type: row.contentType,
      size_bytes: row.sizeBytes,
      sha256: row.sha256,
      config_version: row.configVersion,
      issued_at: row.now,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return made.id;
}

/**
 * pg_advisory_xact_lock on the candidate (fixed sql template, 1 parameter). The class key 7269 is
 * the key of the files; the keys 7262 to 7268 are in use (see the publish store of the drive
 * config package).
 */
export async function lockCandidateFiles(trx: DriveTrx, candidateId: string): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(7269, pg_catalog.hashtext(${candidateId}))`.execute(
    trx,
  );
}

/** The row of an upload ID of a candidate, or undefined. */
export async function readFileByUploadId(
  db: DriveDb | DriveTrx,
  candidateId: string,
  uploadId: string,
): Promise<FileRow | undefined> {
  const row = await db
    .selectFrom('application_file')
    .select(COLUMNS)
    .where('candidate_id', '=', candidateId)
    .where('upload_id', '=', uploadId)
    .executeTakeFirst();
  return row === undefined ? undefined : fileRowOf(row);
}

/** state pending -> refused with the code. false when the row is not pending. */
export async function refuseFile(trx: DriveTrx, id: string, code: string): Promise<boolean> {
  const rows = await trx
    .updateTable('application_file')
    .set({ state: 'refused', refusal_code: code })
    .where('id', '=', id)
    .where('state', '=', 'pending')
    .returning('id')
    .execute();
  return rows.length === 1;
}

/** The checked row of the slot -> replaced. The upload ID of that row, or undefined. */
export async function replaceCheckedFile(
  trx: DriveTrx,
  candidateId: string,
  slot: string,
): Promise<string | undefined> {
  const row = await trx
    .updateTable('application_file')
    .set({ state: 'replaced' })
    .where('candidate_id', '=', candidateId)
    .where('slot', '=', slot)
    .where('state', '=', 'checked')
    .returning('upload_id')
    .executeTakeFirst();
  return row?.upload_id;
}

/** state pending -> checked, checked_at = now. false when the row is not pending. */
export async function markFileChecked(trx: DriveTrx, id: string, now: Date): Promise<boolean> {
  const rows = await trx
    .updateTable('application_file')
    .set({ state: 'checked', checked_at: now })
    .where('id', '=', id)
    .where('state', '=', 'pending')
    .returning('id')
    .execute();
  return rows.length === 1;
}
