// The test world of R1-03: one PostgreSQL server for a test file and the states of the test cases,
// on the public functions of @prb/db (plan change P3). For tests only.
export {
  ADMIN,
  ADMIN_PASSWORD,
  APP,
  APP_PASSWORD,
  CTX1,
  MIGRATOR,
  MIGRATOR_PASSWORD,
  OTP_DIR,
  OTP_DIR_PASSWORD,
  RECORDER,
  RECORDER_PASSWORD,
  SQL_USER_1,
  SQL_WRITER_1,
  startAuditWorld,
  type AuditWorld,
  type PsqlResult,
} from './world.js';
export { driveDb, withAdmin, withLogin, type Login } from './clients.js';
export { rejection, sqlState } from './errors.js';
export { testFolder, type FolderEdit } from './folders.js';
export { startSecondServer, type SecondServer } from './second-server.js';
export { seedCandidateAccount, seedLinkedRows, type AuditTable, type SeedRow } from './seed.js';
export {
  addUnreadyDrives,
  auditCounts,
  CTX_C,
  CTX_S,
  F1,
  F2,
  GROUPS,
  insertApplications,
  type AuditedChange,
  type SummaryApplication,
} from './summary.js';
