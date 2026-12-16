// The SQL of the document jobs for application, application_document and application_message
// (R1-17 planner decision P16): fixed `sql` templates, each value a parameter.
import type { FormColumns } from '@prb/application';
import { sql, type Kysely, type Transaction } from 'kysely';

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
