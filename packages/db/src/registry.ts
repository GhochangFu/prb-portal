// Queries on the drive list (table drive_database of the central database). Values are
// parameters of Kysely queries.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { CentralDatabase } from './schema.js';

export type DriveState = 'creating' | 'ready' | 'failed';

export interface DriveRegistryRow {
  driveCode: string;
  host: string;
  port: number;
  databaseName: string;
  state: DriveState;
  schemaVersion: string | null; // the last drive migration file that `migrate` recorded
}

export type DriveClaim = Omit<DriveRegistryRow, 'state' | 'schemaVersion'>;

// Each write of a row runs in a read committed transaction, whatever the default of the server or
// the role. Under repeatable read, a write that waited for another writer of the same row fails
// with 40001. Under read committed it continues with the new row.
async function readCommitted<T>(
  db: Kysely<CentralDatabase>,
  fn: (trx: Transaction<CentralDatabase>) => Promise<T>,
): Promise<T> {
  return db.transaction().setIsolationLevel('read committed').execute(fn);
}

export type ClaimResult = { kind: 'new' } | { kind: 'retry'; host: string; port: number };

// Takes over a row with state 'failed' ('retry'), or inserts the row with state 'creating'
// ('new'). A retry keeps the server of the row and returns it: the drive database is there.
// Returns undefined when the row is held by another request or the drive is already made.
// The row lock of the update and the unique key make 2 requests at the same time safe: only 1 gets
// the row.
export async function claimDrive(
  db: Kysely<CentralDatabase>,
  row: DriveClaim,
): Promise<ClaimResult | undefined> {
  return readCommitted(db, async (trx) => {
    const retried = await trx
      .updateTable('drive_database')
      .set({ state: 'creating' })
      .where('drive_code', '=', row.driveCode)
      .where('state', '=', 'failed')
      .returning(['host', 'port'])
      .execute();
    const stored = retried[0];
    if (stored !== undefined) return { kind: 'retry', host: stored.host, port: stored.port };
    const inserted = await trx
      .insertInto('drive_database')
      .values({
        drive_code: row.driveCode,
        host: row.host,
        port: row.port,
        database_name: row.databaseName,
        state: 'creating',
      })
      .onConflict((oc) => oc.column('drive_code').doNothing())
      .returning('drive_code')
      .execute();
    return inserted.length === 1 ? { kind: 'new' } : undefined;
  });
}

// R1-42: the reason that audit_change records for the delete of releaseClaim.
export const RELEASE_CLAIM_REASON = 'release of a drive claim that failed';

// Undoes a 'new' claim: deletes the row that the claim inserted. Only a row in state 'creating' is
// deleted, so a row of another state is never lost. R1-42: a delete needs the audit context
// (trigger audit_delete_guard). The migration login sets the role 'system' and a fixed reason for
// this transaction; audit_change records them with db_user prb_migrator. No person is known here.
export async function releaseClaim(db: Kysely<CentralDatabase>, code: string): Promise<void> {
  await readCommitted(db, async (trx) => {
    await sql`select pg_catalog.set_config('prb.actor_role', 'system', true),
      pg_catalog.set_config('prb.reason', ${RELEASE_CLAIM_REASON}, true)`.execute(trx);
    await trx
      .deleteFrom('drive_database')
      .where('drive_code', '=', code)
      .where('state', '=', 'creating')
      .execute();
  });
}

export async function setDriveState(
  db: Kysely<CentralDatabase>,
  code: string,
  state: DriveState,
  schemaVersion?: string,
): Promise<void> {
  await readCommitted(db, (trx) =>
    trx
      .updateTable('drive_database')
      .set({ state, ...(schemaVersion === undefined ? {} : { schema_version: schemaVersion }) })
      .where('drive_code', '=', code)
      .execute(),
  );
}

export async function setSchemaVersion(
  db: Kysely<CentralDatabase>,
  code: string,
  name: string,
): Promise<void> {
  await readCommitted(db, (trx) =>
    trx
      .updateTable('drive_database')
      .set({ schema_version: name })
      .where('drive_code', '=', code)
      .execute(),
  );
}

interface RegistryTableRow {
  drive_code: string;
  host: string;
  port: number;
  database_name: string;
  state: DriveState;
  schema_version: string | null;
}

function toRow(row: RegistryTableRow): DriveRegistryRow {
  return {
    driveCode: row.drive_code,
    host: row.host,
    port: row.port,
    databaseName: row.database_name,
    state: row.state,
    schemaVersion: row.schema_version,
  };
}

export async function listDrives(db: Kysely<CentralDatabase>): Promise<DriveRegistryRow[]> {
  const rows = await db
    .selectFrom('drive_database')
    .select(['drive_code', 'host', 'port', 'database_name', 'state', 'schema_version'])
    .orderBy(
      (eb) => eb.ref('drive_code').$castTo<string>(),
      (ob) => ob.collate('C'),
    )
    .execute();
  return rows.map(toRow);
}

export async function findDrive(
  db: Kysely<CentralDatabase>,
  code: string,
): Promise<DriveRegistryRow | undefined> {
  const row = await db
    .selectFrom('drive_database')
    .select(['drive_code', 'host', 'port', 'database_name', 'state', 'schema_version'])
    .where('drive_code', '=', code)
    .executeTakeFirst();
  return row === undefined ? undefined : toRow(row);
}
