// The SQL of the print jobs for application_file (R1-15, planner decision P10): fixed `sql`
// templates, each value a parameter. Only the 2 files of P10 have SQL for this table.
import { sql, type Kysely, type Transaction } from 'kysely';

/** The columns of a row that the print job needs. */
export interface PrintRow {
  candidateId: string;
  slot: string;
  objectKey: string;
  sizeBytes: number;
  sha256: string;
  state: string;
  printState: string;
}

interface PrintRowResult {
  candidate_id: string;
  slot: string;
  object_key: string;
  size_bytes: number;
  sha256: string;
  state: string;
  print_state: string;
}

export async function readPrintRow(
  db: Kysely<unknown>,
  fileId: string,
): Promise<PrintRow | undefined> {
  const result = await sql<PrintRowResult>`select candidate_id, slot, object_key, size_bytes,
      sha256, state, print_state
    from application_file where id = ${fileId}::bigint`.execute(db);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    candidateId: row.candidate_id,
    slot: row.slot,
    objectKey: row.object_key,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    state: row.state,
    printState: row.print_state,
  };
}

/** Sets the print state `skipped` or `failed`. The count of the rows that changed (0 or 1). */
export async function setPrintState(
  trx: Transaction<unknown>,
  fileId: string,
  printState: 'skipped' | 'failed',
): Promise<number> {
  const result = await sql`update application_file set print_state = ${printState}
    where id = ${fileId}::bigint and print_state = 'none'`.execute(trx);
  return Number(result.numAffectedRows ?? 0);
}

/** Sets the print copy of a checked row that has none. The count of the rows that changed. */
export async function setPrintCopy(
  trx: Transaction<unknown>,
  fileId: string,
  copy: { key: string; sizeBytes: number; sha256: string },
): Promise<number> {
  const result = await sql`update application_file
    set print_key = ${copy.key}, print_size_bytes = ${copy.sizeBytes},
      print_sha256 = ${copy.sha256}, print_state = 'made'
    where id = ${fileId}::bigint and state = 'checked' and print_state = 'none'`.execute(trx);
  return Number(result.numAffectedRows ?? 0);
}

/** The IDs of the checked photo and signature rows with no print copy (oldest first). */
export async function readPrintTodo(db: Kysely<unknown>, limit: number): Promise<string[]> {
  const result = await sql<{ id: string }>`select id::text as id from application_file
    where state = 'checked' and print_state = 'none' and slot in ('photo', 'signature')
    order by id limit ${limit}`.execute(db);
  return result.rows.map((row) => row.id);
}
