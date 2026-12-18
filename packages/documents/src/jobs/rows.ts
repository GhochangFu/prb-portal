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
  /** R1-22: the count of the saved edits (0 to 10). The version is editCount + 1. */
  editCount: number;
  /**
   * R1-22 Q13 (b): `edited_at` of the application_edit row of the edit number editCount, read in
   * the same statement as editCount. null when editCount is 0 or when the row is not there.
   */
  editedAt: Date | null;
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
  edit_count: number;
  edited_at: Date | null;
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
      declaration, declarations, edit_count,
      (select e.edited_at from application_edit e
        where e.application_id = application.id and e.edit_no = application.edit_count) as edited_at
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
    editCount: row.edit_count,
    editedAt: row.edited_at,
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

/**
 * The id of the new row, or undefined when the row of the digest exists (on conflict do nothing).
 * `editNo` is the edit_count that the job read (R1-22 P18): 0 for the PDF of the submit.
 */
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
    editNo: number;
  },
): Promise<string | undefined> {
  const result = await sql<{ id: string }>`insert into application_document (application_id,
      kind, source_digest, template_code, template_version, language, object_key, size_bytes,
      sha256, made_at, edit_no)
    values (${row.applicationId}::bigint, 'application_pdf', ${row.sourceDigest},
      ${row.templateCode}, ${row.templateVersion}, ${row.language}, ${row.objectKey},
      ${row.sizeBytes}, ${row.sha256}, ${row.madeAt}, ${row.editNo})
    on conflict (application_id, kind, source_digest) do nothing
    returning id::text as id`.execute(trx);
  return result.rows[0]?.id;
}

/** The kind of a message row: the confirmation of the submit, or the notice of an edit (R1-22). */
export type MessageKind = 'confirmation' | 'edit';

/**
 * The count of the message rows of the application of the kind and the edit number (0 to 2). The
 * confirmation has the edit number 0.
 */
export async function countMessages(
  db: Kysely<unknown>,
  applicationId: string,
  kind: MessageKind,
  editNo: number,
): Promise<number> {
  const result = await sql<{ count: number }>`select count(*)::int as count
    from application_message
    where application_id = ${applicationId}::bigint and kind = ${kind}
      and edit_no = ${editNo}`.execute(db);
  return result.rows[0]?.count ?? 0;
}

/**
 * The count of the new rows (0 to 2): insert ... on conflict (application_id, kind, edit_no,
 * channel) do nothing. The confirmation has the edit number 0; an edit notice its edit number.
 */
export async function insertMessages(
  trx: Transaction<unknown>,
  applicationId: string,
  kind: MessageKind,
  editNo: number,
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
        kind, edit_no, channel, state, job_id, template_code, queued_at)
      values (${applicationId}::bigint, ${kind}, ${editNo}, ${row.channel}, ${row.state},
        ${row.jobId}::uuid, ${row.templateCode}, ${row.queuedAt})
      on conflict (application_id, kind, edit_no, channel) do nothing
      returning id::text as id`.execute(trx);
    count += result.rows.length;
  }
  return count;
}

/**
 * The IDs of the submitted applications with a todo row 'application_pdf' and no application_pdf
 * row of the current edit (edit_no >= edit_count; R1-22 P18), with the current edit_count, oldest
 * first, after the ID `afterId` (the keyset cursor of the sweep; '0' for the start). The sweep
 * reads the todo list (item gate R2): its cost follows the backlog, not the size of the drive. The
 * triggers of migrations 0015 and 0018 add and delete the todo rows.
 */
export async function readPdfTodo(
  db: Kysely<unknown>,
  limit: number,
  afterId = '0',
): Promise<{ id: string; editNo: number }[]> {
  const result = await sql<{ id: string; edit_no: number }>`select t.application_id::text as id,
      a.edit_count as edit_no
    from document_todo t join application a on a.id = t.application_id
    where t.kind = 'application_pdf' and t.application_id > ${afterId}::bigint
      and a.submitted_at is not null
      and not exists (select 1 from application_document d
                       where d.application_id = t.application_id and d.kind = 'application_pdf'
                         and d.edit_no >= a.edit_count)
    order by t.application_id limit ${limit}`.execute(db);
  return result.rows.map((row) => ({ id: row.id, editNo: row.edit_no }));
}

/**
 * R1-22 P19: the IDs of the submitted applications with a todo row 'edit_notice', at least 1 edit
 * and fewer than 2 message rows of kind 'edit' of the current edit, with the current edit_count,
 * oldest first, after the ID `afterId` (the keyset cursor of the sweep). The notice is for the
 * latest edit only.
 */
export async function readEditNoticeTodo(
  db: Kysely<unknown>,
  limit: number,
  afterId = '0',
): Promise<{ id: string; editNo: number }[]> {
  const result = await sql<{ id: string; edit_no: number }>`select t.application_id::text as id,
      a.edit_count as edit_no
    from document_todo t join application a on a.id = t.application_id
    where t.kind = 'edit_notice' and t.application_id > ${afterId}::bigint
      and a.submitted_at is not null and a.edit_count > 0
      and (select count(*) from application_message m
            where m.application_id = t.application_id and m.kind = 'edit'
              and m.edit_no = a.edit_count) < 2
    order by t.application_id limit ${limit}`.execute(db);
  return result.rows.map((row) => ({ id: row.id, editNo: row.edit_no }));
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

/**
 * The current application_pdf row of an application: the highest edit number, then the highest id
 * (R1-22 P18; the older rows stay), or undefined. With `editCount` (R1-22 owner review), also
 * undefined while that row has an edit number below the edit count: the PDF of the last edit is
 * not made yet, and the older PDF has the old values.
 */
export async function readCurrentDocument<DB>(
  db: Kysely<DB>,
  applicationId: string,
  options: { editCount?: number } = {},
): Promise<{ id: string; objectKey: string } | undefined> {
  const result = await sql<{
    id: string;
    object_key: string;
    edit_no: number;
  }>`select id::text as id, object_key, edit_no
    from application_document
    where application_id = ${applicationId}::bigint and kind = 'application_pdf'
    order by edit_no desc, id desc limit 1`.execute(db);
  const row = result.rows[0];
  if (row === undefined || row.edit_no < (options.editCount ?? 0)) return undefined;
  return { id: row.id, objectKey: row.object_key };
}
