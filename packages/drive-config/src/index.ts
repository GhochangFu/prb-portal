export { runDriveConfigCli } from './run-cli.js';
export type { CliIo } from './run-cli.js';
export { DEFAULT_DRIVES_ROOT, readDriveFiles } from './files.js';
export type { DriveFileSet, DriveFilesResult } from './files.js';
export { collectSecrets, redact } from './redact.js';
export { recordDriveConfig } from './record.js';
export type { RecordErrorCode, RecordOptions, RecordResult } from './record.js';
export type { CentralTables, DriveConfigVersionTable, DriveDatabaseTable } from './tables.js';
