export { AuditError } from './errors.js';
export type { AuditErrorCode } from './errors.js';
export { ACTOR_ROLES, validateAuditContext } from './context.js';
export type { ActorRole, AuditContext } from './context.js';
export { withAudit } from './with-audit.js';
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
export type { AuditChainCheckEntry } from './jobs/chain-check.js';
