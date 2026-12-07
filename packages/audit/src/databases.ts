// The central database and the drive databases of the audit jobs. The login and the password of
// each database come from the URL of the central database, never from a table. The server of a
// drive comes from drive_database.
import { sql, type Kysely } from 'kysely';
import { openDatabase, parseConnectionUrl } from './connection.js';

export interface AuditDatabaseRef {
  database: string;
  driveCode: string | null;
  host: string;
  port: number;
  state: 'ready' | 'creating' | 'failed';
}

export interface AuditDatabases {
  central: Kysely<unknown>;
  // prb_central (the database of the URL, state ready) first, then each drive of drive_database
  // in "C" order of drive_code.
  list(): Promise<AuditDatabaseRef[]>;
  // The central database (the database of the URL) or the drive with this database name.
  find(database: string): Promise<AuditDatabaseRef | undefined>;
  open(ref: AuditDatabaseRef): Kysely<unknown>; // pool of 2; the user and password of the URL
  close(): Promise<void>; // closes the central pool and each pool of open()
}

const POOL_MAX = 2;

interface DriveRow {
  drive_code: string;
  host: string;
  port: number;
  state: AuditDatabaseRef['state'];
}

interface ListRow extends DriveRow {
  database_name: string;
}

export function openAuditDatabases(centralDatabaseUrl: string): AuditDatabases {
  const target = parseConnectionUrl(centralDatabaseUrl);
  const central = openDatabase<unknown>(target, POOL_MAX);
  const opened: Kysely<unknown>[] = [];
  return {
    central,
    async list() {
      const result = await sql<ListRow>`select drive_code, database_name, host, port, state
        from public.drive_database order by drive_code collate "C"`.execute(central);
      return [
        {
          database: target.database,
          driveCode: null,
          host: target.host,
          port: target.port,
          state: 'ready',
        },
        ...result.rows.map((row) => ({
          database: row.database_name,
          driveCode: row.drive_code,
          host: row.host,
          port: row.port,
          state: row.state,
        })),
      ];
    },
    async find(database) {
      if (database === target.database) {
        return { database, driveCode: null, host: target.host, port: target.port, state: 'ready' };
      }
      const result = await sql<DriveRow>`select drive_code, host, port, state
        from public.drive_database where database_name = ${database}`.execute(central);
      const row = result.rows[0];
      if (row === undefined) return undefined;
      return {
        database,
        driveCode: row.drive_code,
        host: row.host,
        port: row.port,
        state: row.state,
      };
    },
    open(ref) {
      const db = openDatabase<unknown>(
        { ...target, host: ref.host, port: ref.port, database: ref.database },
        POOL_MAX,
      );
      opened.push(db);
      return db;
    },
    async close() {
      const all = [...opened.splice(0), central];
      await Promise.all(all.map((db) => db.destroy()));
    },
  };
}
