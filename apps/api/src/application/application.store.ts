// The store of the submitted application (R1-16 lead decisions L5, L6): the only file of the API
// with SQL for the table application and the sequence application_no_seq of a drive database.
// Each query is a Kysely builder call with parameters. The JSON columns go in as JSON text. The
// row is inserted with the state 'submitted' and the payment state that the submit service gives
// (R1-69: paymentStateOf of the fee); the R1-04 trigger of the table writes the summary_outbox
// row in the same transaction.
import type {
  ApplicationColumns,
  DraftDeclarations,
  FormColumns,
  paymentStateOf,
} from '@prb/application';
import { sql } from 'kysely';
import { DOMICILE_COLUMN, GENDER_COLUMN } from '../drives/application-columns.js';
import type { ProfileSnapshot } from '../drives/profile-input.js';
import type { DriveDb, DriveTrx } from './drive-connections.provider.js';

/** The record of the ticked declaration (planner decision P3): no text. */
export interface DeclarationRecord {
  source: 'drive' | 'default';
  set: string;
  itemIds: string[];
  language: 'en' | 'bn';
  /** ISO. */
  tickedAt: string;
}

export interface ApplicationRow {
  id: string;
  applicationNo: string;
  candidateId: string;
  configVersion: number;
  rulesVersion: string;
  /** The text columns, post_preferences and extra_fields: the values of formValuesOf. */
  columns: FormColumns;
  profileSnapshot: unknown;
  place: string;
  /** The copied upload declarations of R1-60, as stored. */
  declarations: unknown;
  submittedAt: Date;
  /** As stored (R1-69). The draft service checks it. */
  paymentState: string | null;
}

export interface NewApplication {
  applicationNo: string;
  candidateId: string;
  name: string;
  columns: ApplicationColumns;
  /** The highest education level of the profile snapshot, else null. */
  educationLevel: string | null;
  /** The permanent district code of a West Bengal address, else null. */
  district: string | null;
  configVersion: number;
  rulesVersion: string;
  profileSnapshot: ProfileSnapshot;
  place: string;
  declaration: DeclarationRecord;
  checklist: string[];
  /** The 2 upload declarations of the draft (R1-60), at the current text versions. */
  declarations: DraftDeclarations;
  /** paymentStateOf of the fee of the candidate (R1-69). No literal state in the store. */
  paymentState: ReturnType<typeof paymentStateOf>;
  now: Date;
}

/** select nextval('public.application_no_seq'). */
export async function nextApplicationSeq(trx: DriveTrx): Promise<number> {
  const result = await sql<{
    seq: string;
  }>`select nextval('public.application_no_seq')::text as seq`.execute(trx);
  const seq = result.rows[0]?.seq;
  if (seq === undefined) throw new Error('no sequence value');
  return Number(seq);
}

/** Inserts the row with state 'submitted' and the payment state of the service. The id of the row. */
export async function insertApplication(trx: DriveTrx, row: NewApplication): Promise<string> {
  const { columns } = row;
  const made = await trx
    .insertInto('application')
    .values({
      application_no: row.applicationNo,
      name: row.name,
      dob: columns.dob,
      [GENDER_COLUMN]: columns.gender,
      caste: columns.caste,
      is_ex_serviceman: columns.isExServiceman,
      is_civic_volunteer: columns.isCivicVolunteer,
      is_home_guard: columns.isHomeGuard,
      is_msp: columns.isMsp,
      is_sports: columns.isSports,
      [DOMICILE_COLUMN]: columns.domicileState,
      post: columns.post,
      post_preferences: columns.postPreferences,
      education_level: row.educationLevel,
      fee: columns.fee,
      payment_state: row.paymentState,
      extra_fields: columns.extraFields,
      candidate_id: row.candidateId,
      state: 'submitted',
      district: row.district,
      config_version: row.configVersion,
      rules_version: row.rulesVersion,
      profile_snapshot: JSON.stringify(row.profileSnapshot),
      place: row.place,
      declaration: JSON.stringify(row.declaration),
      checklist: JSON.stringify(row.checklist),
      declarations: JSON.stringify(row.declarations),
      submitted_at: row.now,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return made.id;
}

/** The submitted application of a candidate (dob as the text YYYY-MM-DD), or undefined. */
export async function readApplication(
  db: DriveDb | DriveTrx,
  candidateId: string,
): Promise<ApplicationRow | undefined> {
  const row = await db
    .selectFrom('application')
    .select([
      'id',
      'application_no',
      'candidate_id',
      'config_version',
      'rules_version',
      sql<string | null>`dob::text`.as('dob'),
      GENDER_COLUMN,
      'caste',
      DOMICILE_COLUMN,
      'post',
      'post_preferences',
      'extra_fields',
      'profile_snapshot',
      'place',
      'declarations',
      'submitted_at',
      'payment_state',
    ])
    .where('candidate_id', '=', candidateId)
    .where('submitted_at', 'is not', null)
    .executeTakeFirst();
  // The check application_submitted_check (migration 0011) sets these columns with submitted_at.
  if (
    row === undefined ||
    row.candidate_id === null ||
    row.config_version === null ||
    row.rules_version === null ||
    row.place === null ||
    row.submitted_at === null
  ) {
    return undefined;
  }
  return {
    id: row.id,
    applicationNo: row.application_no,
    candidateId: row.candidate_id,
    configVersion: row.config_version,
    rulesVersion: row.rules_version,
    columns: {
      dob: row.dob,
      gender: row[GENDER_COLUMN],
      caste: row.caste,
      domicileState: row[DOMICILE_COLUMN],
      post: row.post,
      postPreferences: row.post_preferences,
      extraFields: row.extra_fields as ApplicationColumns['extraFields'],
    },
    profileSnapshot: row.profile_snapshot,
    place: row.place,
    declarations: row.declarations,
    submittedAt: row.submitted_at,
    paymentState: row.payment_state,
  };
}
