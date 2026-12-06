// Kysely table types of the central database.
import type { ColumnType, Generated } from 'kysely';

export interface DriveDatabaseTable {
  drive_code: string;
  host: string;
  port: number;
  database_name: string;
  state: 'creating' | 'ready' | 'failed';
  schema_version: string | null;
  created_at: Generated<Date>;
}

export interface SchemaMigrationTable {
  name: string;
  checksum: string;
  applied_by: Generated<string>;
  applied_at: ColumnType<Date, never, never>;
}

export interface CentralDatabase {
  drive_database: DriveDatabaseTable;
  schema_migration: SchemaMigrationTable;
}
