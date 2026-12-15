// The store of the application draft (R1-14 lead decision L1): the only file with SQL for the
// table application_draft of a drive database. Each query is a Kysely builder call with
// parameters. prb_app can read, add and change a row; it cannot remove one.
//
// The lock of a submitted draft (R1-16 lead decision L7, planner decision P9): the submit locks
// the row (select ... for update) and sets submitted_at and application_id. An update of the
// values or of the version has the condition submitted_at is null; the trigger
// application_draft_lock of the drive database is the second guard.
import type { DraftDeclarations } from '@prb/application';
import type { DriveDb, DriveTrx } from './drive-connections.provider.js';

export interface DraftRow {
  candidateId: string;
  configVersion: number;
  rulesVersion: string;
  fieldValues: Record<string, unknown>;
  savedSections: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
  /** The stored upload declarations (R1-60, drive file 0010). */
  declarations: Record<string, unknown>;
  /** The time of the final submit (R1-16). null: the draft is not submitted. */
  submittedAt: Date | null;
  /** The id of the application row of the submit. null: the draft is not submitted. */
  applicationId: string | null;
  /** The upload declarations of R1-60 (planner decision P17), as stored. */
  uploadDeclarations: unknown;
}

const DRAFT_COLUMNS = [
  'candidate_id',
  'config_version',
  'rules_version',
  'field_values',
  'saved_sections',
  'version',
  'created_at',
  'updated_at',
  'declarations',
  'submitted_at',
  'application_id',
  'upload_declarations',
] as const;

interface StoredDraft {
  candidate_id: string;
  config_version: number;
  rules_version: string;
  field_values: Record<string, unknown>;
  saved_sections: string[];
  version: number;
  created_at: Date;
  updated_at: Date;
  declarations: Record<string, unknown>;
  submitted_at: Date | null;
  application_id: string | null;
  upload_declarations: unknown;
}

function draftOf(row: StoredDraft): DraftRow {
  return {
    candidateId: row.candidate_id,
    configVersion: row.config_version,
    rulesVersion: row.rules_version,
    fieldValues: row.field_values,
    savedSections: row.saved_sections,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    declarations: row.declarations,
    submittedAt: row.submitted_at,
    applicationId: row.application_id,
    uploadDeclarations: row.upload_declarations,
  };
}

export async function readDraft(
  db: DriveDb | DriveTrx,
  candidateId: string,
): Promise<DraftRow | undefined> {
  const row = await db
    .selectFrom('application_draft')
    .select(DRAFT_COLUMNS)
    .where('candidate_id', '=', candidateId)
    .executeTakeFirst();
  return row === undefined ? undefined : draftOf(row);
}

/** select ... where candidate_id = ? for update. The lock of the submit (R1-16). */
export async function lockDraft(trx: DriveTrx, candidateId: string): Promise<DraftRow | undefined> {
  const row = await trx
    .selectFrom('application_draft')
    .select(DRAFT_COLUMNS)
    .where('candidate_id', '=', candidateId)
    .forUpdate()
    .executeTakeFirst();
  return row === undefined ? undefined : draftOf(row);
}

/** Sets submitted_at, application_id, config_version and rules_version where submitted_at is
 *  null (R1-16). true when 1 row changed. */
export async function markDraftSubmitted(
  trx: DriveTrx,
  change: {
    candidateId: string;
    applicationId: string;
    configVersion: number;
    rulesVersion: string;
    now: Date;
  },
): Promise<boolean> {
  const rows = await trx
    .updateTable('application_draft')
    .set({
      submitted_at: change.now,
      application_id: change.applicationId,
      config_version: change.configVersion,
      rules_version: change.rulesVersion,
    })
    .where('candidate_id', '=', change.candidateId)
    .where('submitted_at', 'is', null)
    .returning('candidate_id')
    .execute();
  return rows.length === 1;
}

/** insert ... on conflict (candidate_id) do nothing. true when the row was made. */
export async function insertDraft(
  trx: DriveTrx,
  row: {
    candidateId: string;
    configVersion: number;
    rulesVersion: string;
    fieldValues: Record<string, unknown>;
    now: Date;
  },
): Promise<boolean> {
  const made = await trx
    .insertInto('application_draft')
    .values({
      candidate_id: row.candidateId,
      config_version: row.configVersion,
      rules_version: row.rulesVersion,
      field_values: JSON.stringify(row.fieldValues),
      saved_sections: [],
      created_at: row.now,
      updated_at: row.now,
    })
    .onConflict((oc) => oc.column('candidate_id').doNothing())
    .returning('candidate_id')
    .execute();
  return made.length === 1;
}

/** update ... where candidate_id = ? and version = ? and submitted_at is null, version + 1,
 * returning version. undefined when the stored version is not expectedVersion or the draft is
 * submitted. */
export async function updateDraft(
  trx: DriveTrx,
  change: {
    candidateId: string;
    expectedVersion: number;
    configVersion: number;
    rulesVersion: string;
    fieldValues: Record<string, unknown>;
    savedSections: string[];
    now: Date;
  },
): Promise<number | undefined> {
  const row = await trx
    .updateTable('application_draft')
    .set((eb) => ({
      config_version: change.configVersion,
      rules_version: change.rulesVersion,
      field_values: JSON.stringify(change.fieldValues),
      saved_sections: change.savedSections,
      version: eb('version', '+', 1),
      updated_at: change.now,
    }))
    .where('candidate_id', '=', change.candidateId)
    .where('version', '=', change.expectedVersion)
    .where('submitted_at', 'is', null)
    .returning('version')
    .executeTakeFirst();
  return row?.version;
}

/** version + 1 and updated_at = now where version = expectedVersion (the confirm of a file,
 * R1-15). The new version, or undefined when the stored version is not expectedVersion. */
export async function bumpDraftVersion(
  trx: DriveTrx,
  change: { candidateId: string; expectedVersion: number; now: Date },
): Promise<number | undefined> {
  const row = await trx
    .updateTable('application_draft')
    .set((eb) => ({ version: eb('version', '+', 1), updated_at: change.now }))
    .where('candidate_id', '=', change.candidateId)
    .where('version', '=', change.expectedVersion)
    .where('submitted_at', 'is', null)
    .returning('version')
    .executeTakeFirst();
  return row?.version;
}

/** update ... set declarations, version + 1, updated_at where candidate_id = ? and version = ?
 * (the PUT of an upload declaration, R1-60). The new version, or undefined when the stored
 * version is not expectedVersion. */
export async function setDraftDeclarations(
  trx: DriveTrx,
  change: {
    candidateId: string;
    expectedVersion: number;
    declarations: DraftDeclarations;
    now: Date;
  },
): Promise<number | undefined> {
  const row = await trx
    .updateTable('application_draft')
    .set((eb) => ({
      declarations: JSON.stringify(change.declarations),
      version: eb('version', '+', 1),
      updated_at: change.now,
    }))
    .where('candidate_id', '=', change.candidateId)
    .where('version', '=', change.expectedVersion)
    .returning('version')
    .executeTakeFirst();
  return row?.version;
}
