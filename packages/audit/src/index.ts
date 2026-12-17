export { AuditError, AuditJobError } from './errors.js';
export type { AuditErrorCode, AuditJobErrorCode } from './errors.js';
export { ACTOR_ROLES, isAuditIp, validateAuditContext } from './context.js';
export type { ActorRole, AuditContext } from './context.js';
export { openAuditDatabases } from './databases.js';
export type { AuditDatabaseRef, AuditDatabases } from './databases.js';
export {
  isStatementTimeout,
  isUnavailable,
  openDatabase,
  parseConnectionUrl,
} from './connection.js';
export type { ConnectionTarget, PoolOptions } from './connection.js';
export { addAuditEvent, withAudit, withAuditContext } from './with-audit.js';
export type { AuditActorContext, WithAuditOptions } from './with-audit.js';
export { JsonNumber, canonicalJson, parseLossless } from './canonical-json.js';
export type { JsonValue } from './canonical-json.js';
export {
  AUDIT_CHANGE_COLUMNS,
  AUDIT_EVENT_COLUMNS,
  auditHash,
  auditLine,
  parseAuditLine,
} from './hash.js';
export type { AuditRow, AuditTable } from './hash.js';
export { checkAuditChain } from './chain-check.js';
export type { ChainCheckOptions, ChainCheckResult, ChainReason } from './chain-check.js';
export { runAuditLink } from './jobs/link.js';
export type { AuditJobDeps, AuditLinkEntry, AuditLogger } from './jobs/link.js';
export { runAuditChainCheck } from './jobs/chain-check.js';
export type { AuditChainCheckDeps, AuditChainCheckEntry } from './jobs/chain-check.js';
export { runAuditDailyCopy } from './jobs/daily-copy.js';
export { errorFields } from './jobs/failures.js';
export type { AuditCopyEntry, AuditDailyCopyDeps } from './jobs/daily-copy.js';
export { AUDIT_ANCHOR_JOB, AUDIT_ANCHOR_QUEUE, runAuditAnchor } from './jobs/anchor.js';
export type { AuditAnchorDeps, AuditAnchorEntry } from './jobs/anchor.js';
// R1-65: the run rows of the anchor job.
export { recordAnchorRun } from './jobs/anchor-run.js';
export type { AnchorRunErrorCode, AnchorRunRow, AnchorRunStatus } from './jobs/anchor-run.js';
export { MAX_COPY_OBJECT_BYTES, createS3AuditStore } from './store.js';
export type {
  AuditS3Config,
  AuditStore,
  AuditStoreKey,
  AuditStoreTimeouts,
  AuditStoredVersion,
} from './store.js';
export { endOfIstDay, istClock, istDay, objectKeys, retainUntil } from './days.js';
export {
  ANCHOR_PREFIX,
  DATABASE_NAME,
  MAX_ANCHOR_BYTES,
  anchorBytes,
  anchorKey,
  anchorPrefixOfDay,
  anchorRetainUntil,
  buildAnchorSet,
  isAnchorKey,
  readAnchorObject,
  readAnchors,
} from './anchors.js';
export type {
  AnchorSet,
  AnchorStart,
  AuditAnchor,
  ReadAnchor,
  TableAnchors,
  WindowAdditions,
} from './anchors.js';
// R1-43: the window of the windowed chain check and the daily summary of the anchors.
export { MAX_WINDOW_DAYS, anchorWindow, readWindowAnchors } from './anchor-window.js';
export type { AnchorWindow } from './anchor-window.js';
export {
  SUMMARY_PREFIX,
  isSummaryKey,
  readSummaryObject,
  summaryBytes,
  summaryKey,
  summaryPrefix,
} from './anchor-summary.js';
export type { AnchorSummary, SummaryPoint } from './anchor-summary.js';
export { loadAuditJobsConfig } from './config.js';
export type { AuditJobsConfig } from './config.js';
// R1-28: the read functions of the audit log view.
export { AUDIT_CHANGE_OPERATIONS } from './read/types.js';
export type {
  AuditChangeDetail,
  AuditChangeFilter,
  AuditChangeOperation,
  AuditChangeRow,
  AuditEventDetail,
  AuditEventFilter,
  AuditEventRow,
  AuditReadPosition,
  AuditReadRange,
} from './read/types.js';
export {
  countAuditEvents,
  exportAuditEvents,
  findAuditEvent,
  listAuditEvents,
  listAuditEventsQuery,
} from './read/events.js';
export {
  countAuditChanges,
  exportAuditChanges,
  findAuditChange,
  listAuditChanges,
  listAuditChangesQuery,
} from './read/changes.js';
export { readReadyAuditDatabases } from './read/databases.js';
export type { AuditReadDatabase } from './read/databases.js';
export {
  ANCHOR_STALE_MS,
  auditChainKeys,
  buildChainStatus,
  readLastChainChecks,
} from './read/chain-status.js';
export type { AuditChainCheck, AuditChainEntry, AuditChainStatus } from './read/chain-status.js';
// R1-65: the last anchor time of each chain from the run rows of the anchor job.
export { lastAnchorRunsQuery, readLastAnchorRuns } from './read/anchor-runs.js';
export type { AuditAnchorRunLast, AuditChainKey, AuditChainRunStatus } from './read/anchor-runs.js';
