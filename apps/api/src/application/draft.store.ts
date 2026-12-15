// The store of the application draft (R1-14 lead decision L1): the only file with SQL for the
// table application_draft of a drive database. Each query is a Kysely builder call with
// parameters. prb_app can read, add and change a row; it cannot remove one.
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
}

export async function readDraft(
  db: DriveDb | DriveTrx,
  candidateId: string,
): Promise<DraftRow | undefined> {
  const row = await db
    .selectFrom('application_draft')
    .select([
      'candidate_id',
      'config_version',
      'rules_version',
      'field_values',
      'saved_sections',
      'version',
      'created_at',
      'updated_at',
      'declarations',
    ])
    .where('candidate_id', '=', candidateId)
    .executeTakeFirst();
  if (row === undefined) return undefined;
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
  };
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

/** update ... where candidate_id = ? and version = ?, version + 1, returning version. undefined
 * when the stored version is not expectedVersion. */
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
