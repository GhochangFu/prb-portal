// The entry ./draft of @prb/documents (R1-153): the table application_draft_pdf, the object keys
// and the queue of the draft PDF, for the API and the worker. It loads no renderer and no browser
// library. The SQL of the table is only here. No text of an error or a log has an answer.
import { sql, type QueryExecutorProvider } from 'kysely';
import { DocumentJobError } from './jobs/errors.js';

/** The queue of the draft PDFs: its own, so a backlog of drafts does not hold a final PDF. */
export const DRAFT_PDF_QUEUE = 'draft-documents';
export const DRAFT_PDF_JOB = 'draft-pdf';

export interface DraftPdfJobData {
  driveCode: string;
  /** public_id of the row. */
  draftPdfId: string;
}

const DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;
const PUBLIC_ID = /^[a-z2-7]{26}$/;

/** True for a text that can be the ID of a draft PDF. */
export function isDraftPdfId(value: string): boolean {
  return PUBLIC_ID.test(value);
}

/** Exactly { driveCode, draftPdfId }, else DocumentJobError('bad_job_data'). */
export function parseDraftPdfJobData(data: unknown): DraftPdfJobData {
  if (typeof data === 'object' && data !== null && Object.keys(data).length === 2) {
    const { driveCode, draftPdfId } = data as Record<string, unknown>;
    if (
      typeof driveCode === 'string' &&
      DRIVE_CODE.test(driveCode) &&
      typeof draftPdfId === 'string' &&
      PUBLIC_ID.test(draftPdfId)
    ) {
      return { driveCode, draftPdfId };
    }
  }
  throw new DocumentJobError('bad_job_data');
}

/** 5 attempts with 5 s between them: the candidate waits for the PDF. */
export function draftPdfJobOptions(data: DraftPdfJobData) {
  return {
    jobId: `draft-${data.driveCode}-${data.draftPdfId}`,
    attempts: 5,
    backoff: { type: 'fixed' as const, delay: 5000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 1000 },
  };
}

/** The object of the record (DraftPdfSource as JSON). */
export function draftSourceKeyOf(driveCode: string, publicId: string): string {
  return `draft-documents/${driveCode}/${publicId}.json`;
}

/** The object of the draft PDF. */
export function draftPdfKeyOf(driveCode: string, publicId: string): string {
  return `draft-documents/${driveCode}/${publicId}.pdf`;
}

export interface DraftPdfRow {
  id: string;
  publicId: string;
  candidateId: string;
  sourceDigest: string;
  configVersion: number;
  state: 'requested' | 'made' | 'failed';
  requestedAt: Date;
  openedAt: Date | null;
  confirmedAt: Date | null;
  confirmedKind: 'pdf' | 'preview' | null;
  removedAt: Date | null;
}

const COLUMNS = sql`id::text as id, public_id as "publicId", candidate_id as "candidateId",
  source_digest as "sourceDigest", config_version as "configVersion", state,
  requested_at as "requestedAt", opened_at as "openedAt", confirmed_at as "confirmedAt",
  confirmed_kind as "confirmedKind", removed_at as "removedAt"`;

/**
 * The latest draft PDF of the candidate: only this row can open the submit. The order names the
 * table: `id` alone is the text of COLUMNS, and '9' sorts after '10'.
 */
export async function latestDraftPdf(
  db: QueryExecutorProvider,
  candidateId: string,
): Promise<DraftPdfRow | undefined> {
  const result = await sql<DraftPdfRow>`select ${COLUMNS} from application_draft_pdf
    where candidate_id = ${candidateId}
    order by application_draft_pdf.id desc limit 1`.execute(db);
  return result.rows[0];
}

/** The row of the public ID (each candidate: the caller compares candidateId). */
export async function findDraftPdf(
  db: QueryExecutorProvider,
  publicId: string,
): Promise<DraftPdfRow | undefined> {
  const result = await sql<DraftPdfRow>`select ${COLUMNS} from application_draft_pdf
    where public_id = ${publicId}`.execute(db);
  return result.rows[0];
}

/** The count of the draft PDFs of the candidate from the time on, without the refused ones. */
export async function countDraftPdfs(
  db: QueryExecutorProvider,
  candidateId: string,
  since: Date,
): Promise<number> {
  const result = await sql<{ n: number }>`select count(*)::int as n from application_draft_pdf
    where candidate_id = ${candidateId} and requested_at > ${since}
      and (error_code is null or error_code <> 'limit')`.execute(db);
  return result.rows[0]?.n ?? 0;
}

/** A new row: `requested`, or `failed` with the code. */
export async function insertDraftPdf(
  db: QueryExecutorProvider,
  row: {
    publicId: string;
    candidateId: string;
    sourceDigest: string;
    configVersion: number;
    errorCode: string | null;
    requestedAt: Date;
  },
): Promise<void> {
  const state = row.errorCode === null ? 'requested' : 'failed';
  await sql`insert into application_draft_pdf (public_id, candidate_id, source_digest,
      config_version, state, error_code, requested_at)
    values (${row.publicId}, ${row.candidateId}, ${row.sourceDigest}, ${row.configVersion},
      ${state}, ${row.errorCode}, ${row.requestedAt})`.execute(db);
}

async function changed(result: Promise<{ numAffectedRows?: bigint }>): Promise<boolean> {
  return ((await result).numAffectedRows ?? 0n) > 0n;
}

/** False when the row is not `requested` any more. */
export function markDraftPdfMade(
  db: QueryExecutorProvider,
  publicId: string,
  at: Date,
): Promise<boolean> {
  return changed(
    sql`update application_draft_pdf set state = 'made', made_at = ${at}
      where public_id = ${publicId} and state = 'requested' and removed_at is null`.execute(db),
  );
}

/** False when the row is not `requested` any more. */
export function markDraftPdfFailed(
  db: QueryExecutorProvider,
  publicId: string,
  errorCode: string,
): Promise<boolean> {
  return changed(
    sql`update application_draft_pdf set state = 'failed', error_code = ${errorCode}
      where public_id = ${publicId} and state = 'requested'`.execute(db),
  );
}

/** The time of the first opening stays. */
export async function markDraftPdfOpened(
  db: QueryExecutorProvider,
  id: string,
  at: Date,
): Promise<void> {
  await sql`update application_draft_pdf set opened_at = coalesce(opened_at, ${at})
    where id = ${id}::bigint`.execute(db);
}

export async function markDraftPdfConfirmed(
  db: QueryExecutorProvider,
  id: string,
  kind: 'pdf' | 'preview',
  at: Date,
): Promise<void> {
  await sql`update application_draft_pdf set confirmed_at = ${at}, confirmed_kind = ${kind}
    where id = ${id}::bigint`.execute(db);
}

export async function markDraftPdfRemoved(
  db: QueryExecutorProvider,
  publicId: string,
  at: Date,
): Promise<void> {
  await sql`update application_draft_pdf set removed_at = ${at}
    where public_id = ${publicId} and removed_at is null`.execute(db);
}

/** The requests that wait from before the time, oldest first. */
export async function waitingDraftPdfs(
  db: QueryExecutorProvider,
  before: Date,
  limit: number,
): Promise<{ publicId: string; requestedAt: Date }[]> {
  const result = await sql<{ publicId: string; requestedAt: Date }>`select
      public_id as "publicId", requested_at as "requestedAt" from application_draft_pdf
    where removed_at is null and state = 'requested' and requested_at <= ${before}
    order by requested_at limit ${limit}`.execute(db);
  return result.rows;
}

/**
 * The rows whose files are not necessary any more: a newer row of the same candidate is there, the
 * candidate submitted, or the request is older than the time.
 */
export async function oldDraftPdfs(
  db: QueryExecutorProvider,
  before: Date,
  limit: number,
): Promise<string[]> {
  const result = await sql<{ publicId: string }>`select d.public_id as "publicId"
    from application_draft_pdf d
    where d.removed_at is null and (
      d.requested_at <= ${before}
      or exists (select 1 from application_draft_pdf n
        where n.candidate_id = d.candidate_id and n.id > d.id)
      or exists (select 1 from application a
        where a.candidate_id = d.candidate_id and a.submitted_at is not null))
    order by d.requested_at limit ${limit}`.execute(db);
  return result.rows.map((row) => row.publicId);
}
