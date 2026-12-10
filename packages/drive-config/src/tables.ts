// The Kysely table types of the central database prb_central: the columns that this package reads
// and writes. The tables are made by the migrations of @prb/db.
import type { ColumnType } from 'kysely';

/** The state of a drive in the drive list (R1-02). */
export type DriveState = 'creating' | 'ready' | 'failed';

/** The drive list (`drive_database`). */
export interface DriveDatabaseTable {
  drive_code: string;
  state: DriveState;
}

/** The record of each configuration version of a drive (`drive_config_version`, insert only). */
export interface DriveConfigVersionTable {
  drive_code: string;
  version: number;
  content_hash: string;
  content: string;
  rules_version: string;
  recorded_at: ColumnType<Date, never, never>;
  recorded_by: ColumnType<string, never, never>;
}

/** The test candidate file of each version (`drive_config_test_set`, insert only). */
export interface DriveConfigTestSetTable {
  drive_code: string;
  version: number;
  candidates: string;
  open_points: string | null;
  recorded_at: ColumnType<Date, never, never>;
}

export interface CentralTables {
  drive_database: DriveDatabaseTable;
  drive_config_version: DriveConfigVersionTable;
  drive_config_test_set: DriveConfigTestSetTable;
}
