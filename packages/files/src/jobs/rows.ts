// The SQL of the jobs for application_file (R1-15 planner decision P10; R1-17: the read of the
// images of the application PDF): fixed `sql` templates, each value a parameter. Only the 2 files
// of P10 have SQL for this table.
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

/** A checked photo or signature row, for the application PDF of R1-17. */
export interface ApplicationImageRow {
  slot: 'photo' | 'signature';
  objectKey: string;
  sizeBytes: number;
  sha256: string;
  printState: 'none' | 'made' | 'skipped' | 'failed';
  printKey: string | null;
  printSizeBytes: number | null;
  printSha256: string | null;
}

interface ApplicationImageResult {
  slot: ApplicationImageRow['slot'];
  object_key: string;
  size_bytes: number;
  sha256: string;
  print_state: ApplicationImageRow['printState'];
  print_key: string | null;
  print_size_bytes: number | null;
  print_sha256: string | null;
}

/** The checked photo and signature rows of a candidate (0 to 2 rows, photo first). */
export async function readApplicationImages(
  db: Kysely<unknown>,
  candidateId: string,
): Promise<ApplicationImageRow[]> {
  const result = await sql<ApplicationImageResult>`select slot, object_key, size_bytes, sha256,
      print_state, print_key, print_size_bytes, print_sha256
    from application_file where candidate_id = ${candidateId} and state = 'checked'
      and slot in ('photo', 'signature') order by slot`.execute(db);
  return result.rows.map((row) => ({
    slot: row.slot,
    objectKey: row.object_key,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    printState: row.print_state,
    printKey: row.print_key,
    printSizeBytes: row.print_size_bytes,
    printSha256: row.print_sha256,
  }));
}

/** The slots of the checked document files of a candidate (R1-153: the table of the PDF). */
export async function readDocumentSlots(
  db: Kysely<unknown>,
  candidateId: string,
): Promise<string[]> {
  const result = await sql<{ slot: string }>`select slot from application_file
    where candidate_id = ${candidateId} and state = 'checked'
      and slot not in ('photo', 'signature') order by slot`.execute(db);
  return result.rows.map((row) => row.slot);
}
