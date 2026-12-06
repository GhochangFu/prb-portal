// Kysely table types of the central database.
import type { ColumnType, Generated, GeneratedAlways } from 'kysely';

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

// Kysely table types of a drive database.
export interface ApplicationTable {
  id: GeneratedAlways<string>;
  application_no: string;
  name: string;
  // node-pg returns a date as a JavaScript Date.
  dob: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  gender: string | null;
  caste: string | null;
  is_ex_serviceman: Generated<boolean>;
  is_civic_volunteer: Generated<boolean>;
  is_home_guard: Generated<boolean>;
  is_msp: Generated<boolean>;
  is_sports: Generated<boolean>;
  domicile_state: string | null;
  post: string | null;
  post_preferences: string[] | null;
  education_level: string | null;
  fee: string | null;
  payment_state: string | null;
  extra_fields: ColumnType<
    Record<string, unknown>,
    Record<string, unknown> | undefined,
    Record<string, unknown>
  >;
}

export interface DriveColumnTable {
  column_name: string;
  data_type: string;
  added_by: Generated<string>;
  added_at: ColumnType<Date, never, never>;
}

export interface DriveDatabase {
  application: ApplicationTable;
  drive_column: DriveColumnTable;
  schema_migration: SchemaMigrationTable;
}
