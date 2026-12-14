// The databases that the audit log view can read (R1-28): the central database and each drive
// database with state 'ready'. The server of a drive comes only from drive_database.
import { sql, type Kysely } from 'kysely';

export interface AuditReadDatabase {
  database: string;
  driveCode: string | null; // null: the central database
  host: string | null; // null: the server of the central URL
  port: number | null;
}

interface DriveRow {
  drive_code: string;
  database_name: string;
  host: string;
  port: number;
}

// The central database (current_database(), driveCode null, host null, port null) first, then each
// drive_database row with state 'ready' in "C" order of drive_code.
export async function readReadyAuditDatabases(
  central: Kysely<unknown>,
): Promise<AuditReadDatabase[]> {
  const current = await sql<{
    database: string;
  }>`select pg_catalog.current_database()::text as "database"`.execute(central);
  const drives = await sql<DriveRow>`select drive_code, database_name, host, port
    from public.drive_database where state = 'ready'
    order by drive_code collate "C"`.execute(central);
  return [
    { database: current.rows[0]?.database ?? '', driveCode: null, host: null, port: null },
    ...drives.rows.map((row) => ({
      database: row.database_name,
      driveCode: row.drive_code,
      host: row.host,
      port: row.port,
    })),
  ];
}
