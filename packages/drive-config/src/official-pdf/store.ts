// The store of the official PDF of an advertisement (R1-131), for the prb_admin login: the start of
// an upload, the result of the check, the approval by a second super admin (design §8.4) and the
// removal. Each function that changes a row takes a transaction of withAudit (@prb/audit) with the
// isolation read committed, and gives a refusal as a result: the caller then throws in the callback,
// so a refusal writes nothing. Such a function first takes the transaction lock of the drive, so 2
// requests on 1 drive run one after the other. Each query is a fixed `sql` template with parameters.
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { sql } from 'kysely';
import type { Db, Trx } from '../publish/types.js';

/**
 * The first key of the transaction lock of a drive; the second is hashtext(<driveCode>). The keys
 * 7262 to 7271 are in use.
 */
const LOCK_KEY = 7272;

const HOUR_MS = 3_600_000;

export type OfficialPdfState =
  'pending' | 'refused' | 'waiting' | 'public' | 'replaced' | 'removed';

/** 1 upload. A person is a staff account ID. */
export interface OfficialPdf {
  uploadId: string;
  objectKey: string;
  sizeBytes: number;
  /** base64 */
  sha256: string;
  state: OfficialPdfState;
  refusalCode: string | null;
  uploadedBy: string;
  issuedAt: Date;
  checkedAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  endedBy: string | null;
  endedAt: Date | null;
  endReason: string | null;
}

type Refused<C extends string> = { ok: false; code: C };

/** The key of 1 upload and the person who acts. */
interface Step {
  driveCode: string;
  uploadId: string;
  actorId: string;
  now: Date;
}

interface PdfColumns {
  upload_id: string;
  object_key: string;
  size_bytes: number;
  sha256: string;
  state: OfficialPdfState;
  refusal_code: string | null;
  uploaded_by: string;
  issued_at: Date;
  checked_at: Date | null;
  approved_by: string | null;
  approved_at: Date | null;
  ended_by: string | null;
  ended_at: Date | null;
  end_reason: string | null;
}

const COLUMNS = sql`upload_id, object_key, size_bytes, sha256, state, refusal_code,
  uploaded_by::text as uploaded_by, issued_at, checked_at, approved_by::text as approved_by,
  approved_at, ended_by::text as ended_by, ended_at, end_reason`;

function pdfOf(row: PdfColumns): OfficialPdf {
  return {
    uploadId: row.upload_id,
    objectKey: row.object_key,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    state: row.state,
    refusalCode: row.refusal_code,
    uploadedBy: row.uploaded_by,
    issuedAt: row.issued_at,
    checkedAt: row.checked_at,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    endedBy: row.ended_by,
    endedAt: row.ended_at,
    endReason: row.end_reason,
  };
}

function refuse<C extends string>(code: C): Refused<C> {
  return { ok: false, code };
}

async function lock(trx: Trx, name: string): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${sql.lit(LOCK_KEY)},
    pg_catalog.hashtext(${name}))`.execute(trx);
}

const lockDrive = (trx: Trx, driveCode: string): Promise<void> => lock(trx, driveCode);

async function hasWaiting(db: Db, driveCode: string): Promise<boolean> {
  const found = await sql`select from drive_official_pdf
    where drive_code = ${driveCode} and state = 'waiting'`.execute(db);
  return found.rows.length > 0;
}

/** true when the drive list has the drive (in each state). */
export async function driveExists(db: Db, driveCode: string): Promise<boolean> {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) return false;
  const found = await sql`select from drive_database where drive_code = ${driveCode}`.execute(db);
  return found.rows.length > 0;
}

/** The PDF that waits, the public one, and the one that a person removed last. */
export async function readOfficialPdfs(
  db: Db,
  driveCode: string,
): Promise<{
  waiting: OfficialPdf | null;
  public: OfficialPdf | null;
  removed: OfficialPdf | null;
}> {
  const { rows } = await sql<PdfColumns>`select distinct on (state) ${COLUMNS}
    from drive_official_pdf
    where drive_code = ${driveCode} and state in ('waiting', 'public', 'removed')
    order by state, ended_at desc, issued_at desc`.execute(db);
  const of = (state: OfficialPdfState): OfficialPdf | null => {
    const row = rows.find((one) => one.state === state);
    return row === undefined ? null : pdfOf(row);
  };
  return { waiting: of('waiting'), public: of('public'), removed: of('removed') };
}

/** 1 upload of the drive. */
export async function readPdfUpload(
  db: Db,
  driveCode: string,
  uploadId: string,
): Promise<OfficialPdf | undefined> {
  const { rows } = await sql<PdfColumns>`select ${COLUMNS} from drive_official_pdf
    where drive_code = ${driveCode} and upload_id = ${uploadId}`.execute(db);
  return rows[0] === undefined ? undefined : pdfOf(rows[0]);
}

/**
 * The row of a new upload link. `linksPerHour`: the most links of 1 person in 1 hour; `oldest`: the
 * oldest link of this hour.
 */
export async function startPdfUpload(
  trx: Trx,
  input: Step & { objectKey: string; sizeBytes: number; sha256: string; linksPerHour: number },
): Promise<
  | { ok: true }
  | Refused<'drive_not_found' | 'official_pdf_waiting'>
  | (Refused<'too_many_uploads'> & { oldest: Date })
> {
  const { driveCode, actorId, now } = input;
  if (!(await driveExists(trx, driveCode))) return refuse('drive_not_found');
  // The person first, then the drive: the count sees the links of the person for each drive.
  await lock(trx, `person:${actorId}`);
  await lockDrive(trx, driveCode);
  if (await hasWaiting(trx, driveCode)) return refuse('official_pdf_waiting');
  const since = new Date(now.getTime() - HOUR_MS);
  const recent = await sql<{ count: number; oldest: Date | null }>`
    select count(*)::int as count, min(issued_at) as oldest from drive_official_pdf
    where uploaded_by = ${actorId} and issued_at > ${since}`.execute(trx);
  const { count = 0, oldest = null } = recent.rows[0] ?? {};
  if (oldest !== null && count >= input.linksPerHour) {
    return { ...refuse('too_many_uploads'), oldest };
  }
  await sql`insert into drive_official_pdf
      (drive_code, upload_id, object_key, size_bytes, sha256, uploaded_by, issued_at)
    values (${driveCode}, ${input.uploadId}, ${input.objectKey}, ${input.sizeBytes},
      ${input.sha256}, ${actorId}, ${now})`.execute(trx);
  return { ok: true };
}

/**
 * The result of the check of the stored file: `waiting`, or `refused` with a code. Only the uploader
 * can send it. An upload that already has a result keeps it: `state` is this state and `changed` is
 * false.
 */
export async function settlePdfUpload(
  trx: Trx,
  input: Step & { refusalCode: string | null },
): Promise<
  | { ok: true; state: OfficialPdfState; changed: boolean }
  | Refused<'upload_not_found' | 'official_pdf_waiting'>
> {
  const { driveCode, uploadId, refusalCode, now } = input;
  await lockDrive(trx, driveCode);
  const pdf = await readPdfUpload(trx, driveCode, uploadId);
  if (pdf?.uploadedBy !== input.actorId) return refuse('upload_not_found');
  if (pdf.state !== 'pending') return { ok: true, state: pdf.state, changed: false };
  if (refusalCode === null && (await hasWaiting(trx, driveCode))) {
    return refuse('official_pdf_waiting');
  }
  const state = refusalCode === null ? 'waiting' : 'refused';
  await sql`update drive_official_pdf
    set state = ${state}, refusal_code = ${refusalCode}, checked_at = ${now}
    where drive_code = ${driveCode} and upload_id = ${uploadId}`.execute(trx);
  return { ok: true, state, changed: true };
}

/**
 * The approval of the PDF that waits, by another person than the uploader. The public PDF of the
 * drive is replaced. `replaced`: its upload ID.
 */
export async function approveOfficialPdf(
  trx: Trx,
  input: Step,
): Promise<
  | { ok: true; replaced: string | null }
  | Refused<'upload_not_found' | 'official_pdf_changed' | 'approver_is_uploader'>
> {
  const { driveCode, uploadId, actorId, now } = input;
  await lockDrive(trx, driveCode);
  const pdf = await readPdfUpload(trx, driveCode, uploadId);
  if (pdf === undefined) return refuse('upload_not_found');
  if (pdf.state !== 'waiting') return refuse('official_pdf_changed');
  if (pdf.uploadedBy === actorId) return refuse('approver_is_uploader');
  const old = await sql<{ upload_id: string }>`update drive_official_pdf
    set state = 'replaced', ended_by = ${actorId}, ended_at = ${now}
    where drive_code = ${driveCode} and state = 'public' returning upload_id`.execute(trx);
  await sql`update drive_official_pdf
    set state = 'public', approved_by = ${actorId}, approved_at = ${now}
    where drive_code = ${driveCode} and upload_id = ${uploadId}`.execute(trx);
  return { ok: true, replaced: old.rows[0]?.upload_id ?? null };
}

/**
 * The removal of the PDF that waits or of the public PDF. `seen`: the state that the person saw. A
 * PDF that another person approved after that stays.
 */
export async function removeOfficialPdf(
  trx: Trx,
  input: Step & { reason: string; seen: 'waiting' | 'public' },
): Promise<{ ok: true } | Refused<'upload_not_found' | 'official_pdf_changed'>> {
  const { driveCode, uploadId, actorId, now } = input;
  await lockDrive(trx, driveCode);
  const pdf = await readPdfUpload(trx, driveCode, uploadId);
  if (pdf === undefined) return refuse('upload_not_found');
  if (pdf.state !== input.seen) return refuse('official_pdf_changed');
  await sql`update drive_official_pdf
    set state = 'removed', ended_by = ${actorId}, ended_at = ${now}, end_reason = ${input.reason}
    where drive_code = ${driveCode} and upload_id = ${uploadId}`.execute(trx);
  return { ok: true };
}
