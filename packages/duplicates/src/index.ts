// The duplicate check (R1-08): the match rule of the names, the store of the duplicate entries and
// the links, the unlink of a link (R1-50), and the check step of the worker.
export { cleanText } from './match/clean.js';
export { FIELD_THRESHOLD, MAX_SCORE, matchIdentity, nameLevel } from './match/match.js';
export type { IdentityInput, MatchFields, MatchLevel, MatchResult } from './match/match.js';
export {
  DUPLICATE_ENTRY_OBJECT_TYPE,
  DuplicateStoreError,
  claimWork,
  countEntries,
  decideEntry,
  findEntry,
  findLinkOfEntry,
  insertEntries,
  insertLink,
  linkedAccountsOf,
  listEntries,
  markWorkProcessed,
  pairOf,
  pendingWork,
  UNLINK_LOCK,
  UNLINK_REASON_CODES,
  unlinkEntry,
} from './store.js';
export type {
  DuplicateDecision,
  DuplicateEntry,
  DuplicateStatus,
  EntryFilter,
  EntryLink,
  UnlinkReasonCode,
  UnlinkResult,
  WorkItem,
} from './store.js';
export { findCandidates } from './search.js';
export type { CandidateIdentity } from './search.js';
export {
  DUPLICATE_CHECK_ACTION,
  DUPLICATE_CHECK_ACTOR,
  DUPLICATE_CHECK_BATCH,
  checkWorkItem,
  runDuplicateCheck,
} from './check.js';
export type { DuplicateCheckDeps, DuplicateCheckRun, WorkResult } from './check.js';
export { DUPLICATE_CHECK_MAX_BATCHES, runDuplicateCheckJob } from './job.js';
export type { DuplicateJobDeps } from './job.js';
