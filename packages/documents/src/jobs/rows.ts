// The SQL of the document jobs for application, application_document, application_message and
// document_todo (R1-17 planner decision P16; item gate R2): fixed `sql` templates, each value a
// parameter.
//
// Module boundaries (design §5.1, gate finding F15): application_document, application_message
// and document_todo belong to this module; other modules read them only through
// readCurrentDocument (exported from `@prb/documents`). The reads of the table application of a
// drive here follow the precedent of @prb/summary and @prb/duplicates (they read the application
// table of a drive) and of @prb/files/jobs (it reads application_file of the drive for the print
// job).
import type { FormColumns } from '@prb/application';
import { sql, type Kysely, type Transaction } from 'kysely';
import { z } from 'zod';

export interface DocumentApplicationRow {
  id: string;
  applicationNo: string;
  candidateId: string | null;
  state: string | null;
  paymentState: string | null;
  submittedAt: Date | null;
  configVersion: number | null;
  columns: FormColumns;
  profileSnapshot: unknown;
  place: string | null;
  /** { language } is read from it. */
  declaration: unknown;
  declarations: unknown;
}

interface ApplicationResult {
  id: string;
  application_no: string;
  candidate_id: string | null;
  state: string | null;
  payment_state: string | null;
  submitted_at: Date | null;
  config_version: number | null;
  dob: string | null;
  gender: string | null;
  caste: string | null;
  domicile_state: string | null;
  post: string | null;
  post_preferences: string[] | null;
  extra_fields: FormColumns['extraFields'];
  profile_snapshot: unknown;
  place: string | null;
  declaration: unknown;
  declarations: unknown;
}

const DECLARATION = z.object({ language: z.enum(['en', 'bn']) });

/** The language of the declaration of an application: 'en' or 'bn', else 'en'. */
export function languageOf(declaration: unknown): 'en' | 'bn' {
  const result = DECLARATION.safeParse(declaration);
  return result.success ? result.data.language : 'en';
}

/** The application row of the ID (the columns of the store of the API), or undefined. */
export async function readDocumentApplication(
  db: Kysely<unknown>,
  applicationId: string,
): Promise<DocumentApplicationRow | undefined> {
  const result = await sql<ApplicationResult>`select id::text as id, application_no,
      candidate_id, state, payment_state, submitted_at, config_version, dob::text as dob, gender,
      caste, domicile_state, post, post_preferences, extra_fields, profile_snapshot, place,
      declaration, declarations
    from application where id = ${applicationId}::bigint`.execute(db);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    id: row.id,
    applicationNo: row.application_no,
    candidateId: row.candidate_id,
    state: row.state,
    paymentState: row.payment_state,
    submittedAt: row.submitted_at,
    configVersion: row.config_version,
    columns: {
      dob: row.dob,
      gender: row.gender,
      caste: row.caste,
      domicileState: row.domicile_state,
      post: row.post,
      postPreferences: row.post_preferences,
      extraFields: row.extra_fields,
    },
    profileSnapshot: row.profile_snapshot,
    place: row.place,
    declaration: row.declaration,
    declarations: row.declarations,
  };
}

/** The application PDF row of the digest, or undefined. */
export async function findDocument(
  db: Kysely<unknown>,
  applicationId: string,
  sourceDigest: string,
): Promise<{ id: string } | undefined> {
  const result = await sql<{ id: string }>`select id::text as id from application_document
    where application_id = ${applicationId}::bigint and kind = 'application_pdf'
      and source_digest = ${sourceDigest}`.execute(db);
  return result.rows[0];
}

/** The id of the new row, or undefined when the row of the digest exists (on conflict do nothing). */
export async function insertDocument(
  trx: Transaction<unknown>,
  row: {
    applicationId: string;
    sourceDigest: string;
    templateCode: string;
    templateVersion: number;
    language: 'en' | 'bn';
    objectKey: string;
    sizeBytes: number;
    sha256: string;
    madeAt: Date;
  },
): Promise<string | undefined> {
  const result = await sql<{ id: string }>`insert into application_document (application_id,
      kind, source_digest, template_code, template_version, language, object_key, size_bytes,
      sha256, made_at)
    values (${row.applicationId}::bigint, 'application_pdf', ${row.sourceDigest},
      ${row.templateCode}, ${row.templateVersion}, ${row.language}, ${row.objectKey},
      ${row.sizeBytes}, ${row.sha256}, ${row.madeAt})
    on conflict (application_id, kind, source_digest) do nothing
    returning id::text as id`.execute(trx);
  return result.rows[0]?.id;
}

/** The count of the confirmation rows of the application (0 to 2). */
export async function countMessages(db: Kysely<unknown>, applicationId: string): Promise<number> {
  const result = await sql<{ count: number }>`select count(*)::int as count
    from application_message
    where application_id = ${applicationId}::bigint and kind = 'confirmation'`.execute(db);
  return result.rows[0]?.count ?? 0;
}

/** The count of the new rows (0 to 2): insert ... on conflict (application_id, kind, channel) do nothing. */
export async function insertMessages(
  trx: Transaction<unknown>,
  applicationId: string,
  rows: readonly {
    channel: 'sms' | 'email';
    state: 'queued' | 'skipped';
    jobId: string | null;
    templateCode: string;
    queuedAt: Date;
  }[],
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    const result = await sql<{ id: string }>`insert into application_message (application_id,
        kind, channel, state, job_id, template_code, queued_at)
      values (${applicationId}::bigint, 'confirmation', ${row.channel}, ${row.state},
        ${row.jobId}::uuid, ${row.templateCode}, ${row.queuedAt})
      on conflict (application_id, kind, channel) do nothing
      returning id::text as id`.execute(trx);
    count += result.rows.length;
  }
  return count;
}

/**
 * The IDs of the submitted applications with a todo row 'application_pdf' and no application_pdf
 * row, oldest first, after the ID `afterId` (the keyset cursor of the sweep; '0' for the start).
 * The sweep reads the todo list (item gate R2): its cost follows the backlog, not the size of the
 * drive. The triggers of migration 0015 add and delete the todo rows.
 */
export async function readPdfTodo(
  db: Kysely<unknown>,
  limit: number,
  afterId = '0',
): Promise<string[]> {
  const result = await sql<{ id: string }>`select t.application_id::text as id
    from document_todo t join application a on a.id = t.application_id
    where t.kind = 'application_pdf' and t.application_id > ${afterId}::bigint
      and a.submitted_at is not null
      and not exists (select 1 from application_document d
                       where d.application_id = t.application_id and d.kind = 'application_pdf')
    order by t.application_id limit ${limit}`.execute(db);
  return result.rows.map((row) => row.id);
}

/**
 * The IDs of the complete applications with a todo row 'confirmation' and fewer than 2
 * confirmation rows, oldest first, after the ID `afterId` (the keyset cursor of the sweep; '0' for
 * the start).
 */
export async function readConfirmationTodo(
  db: Kysely<unknown>,
  limit: number,
  afterId = '0',
): Promise<string[]> {
  const result = await sql<{ id: string }>`select t.application_id::text as id
    from document_todo t join application a on a.id = t.application_id
    where t.kind = 'confirmation' and t.application_id > ${afterId}::bigint
      and a.submitted_at is not null and a.state = 'submitted'
      and a.payment_state in ('not_required', 'paid')
      and (select count(*) from application_message m
            where m.application_id = t.application_id and m.kind = 'confirmation') < 2
    order by t.application_id limit ${limit}`.execute(db);
  return result.rows.map((row) => row.id);
}

/** The newest application_pdf row of an application (the highest id), or undefined. */
export async function readCurrentDocument<DB>(
  db: Kysely<DB>,
  applicationId: string,
): Promise<{ id: string; objectKey: string } | undefined> {
  const result = await sql<{ id: string; object_key: string }>`select id::text as id, object_key
    from application_document
    where application_id = ${applicationId}::bigint and kind = 'application_pdf'
    order by id desc limit 1`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : { id: row.id, objectKey: row.object_key };
}
