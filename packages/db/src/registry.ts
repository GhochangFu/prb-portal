// Queries on the drive list (table drive_database of the central database). Values are
// parameters of Kysely queries.
import type { Kysely } from 'kysely';
import type { CentralDatabase } from './schema.js';

export type DriveState = 'creating' | 'ready' | 'failed';

export interface DriveRegistryRow {
  driveCode: string;
  host: string;
  port: number;
  databaseName: string;
  state: DriveState;
}

export type DriveClaim = Omit<DriveRegistryRow, 'state'>;

// Takes over a row with state 'failed' ('retry'), or inserts the row with state 'creating'
// ('new'). Returns undefined when the row is held by another request or the drive is already made.
// The row lock of the update and the unique key make 2 requests at the same time safe: only 1 gets
// the row.
export async function claimDrive(
  db: Kysely<CentralDatabase>,
  row: DriveClaim,
): Promise<'new' | 'retry' | undefined> {
  const retried = await db
    .updateTable('drive_database')
    .set({ state: 'creating', host: row.host, port: row.port })
    .where('drive_code', '=', row.driveCode)
    .where('state', '=', 'failed')
    .returning('drive_code')
    .execute();
  if (retried.length === 1) return 'retry';
  const inserted = await db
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
  return inserted.length === 1 ? 'new' : undefined;
}

// Undoes a 'new' claim: deletes the row that the claim inserted. Only a row in state 'creating' is
// deleted, so a row of another state is never lost.
export async function releaseClaim(db: Kysely<CentralDatabase>, code: string): Promise<void> {
  await db
    .deleteFrom('drive_database')
    .where('drive_code', '=', code)
    .where('state', '=', 'creating')
    .execute();
}

export async function setDriveState(
  db: Kysely<CentralDatabase>,
  code: string,
  state: DriveState,
  schemaVersion?: string,
): Promise<void> {
  await db
    .updateTable('drive_database')
    .set({ state, ...(schemaVersion === undefined ? {} : { schema_version: schemaVersion }) })
    .where('drive_code', '=', code)
    .execute();
}

export async function setSchemaVersion(
  db: Kysely<CentralDatabase>,
  code: string,
  name: string,
): Promise<void> {
  await db
    .updateTable('drive_database')
    .set({ schema_version: name })
    .where('drive_code', '=', code)
    .execute();
}

interface RegistryTableRow {
  drive_code: string;
  host: string;
  port: number;
  database_name: string;
  state: DriveState;
}

function toRow(row: RegistryTableRow): DriveRegistryRow {
  return {
    driveCode: row.drive_code,
    host: row.host,
    port: row.port,
    databaseName: row.database_name,
    state: row.state,
  };
}

export async function listDrives(db: Kysely<CentralDatabase>): Promise<DriveRegistryRow[]> {
  const rows = await db
    .selectFrom('drive_database')
    .select(['drive_code', 'host', 'port', 'database_name', 'state'])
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
    .select(['drive_code', 'host', 'port', 'database_name', 'state'])
    .where('drive_code', '=', code)
    .executeTakeFirst();
  return row === undefined ? undefined : toRow(row);
}
