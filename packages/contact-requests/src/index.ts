// The staff change of a lost mobile number or e-mail address (R1-105): the time rules, the parser
// of the create body, the masks and the audit values, and the store of contact_request.
export { PROOFS, PROOF_KINDS, proofOf, referenceAllowed, type ProofKind } from './proofs.js';
export { CONTACT_REQUEST_OBJECT_TYPE, canComplete, isOpen, stateAt } from './rules.js';
export type { ContactRequest, EndReason, Lost, RequestState } from './rules.js';
export { REASON_MAX, REFERENCE_MAX, parseCancelBody, parseCreateBody } from './parse.js';
export type { CreateInput } from './parse.js';
export { maskEmail, maskMobile, requestAuditValue } from './mask.js';
export { ContactRequestError, ContactRequestInputError } from './errors.js';
export type { ContactRequestErrorCode } from './errors.js';
export {
  completeRequest,
  countOpenOf,
  endRequest,
  findRequest,
  findWaitingOf,
  listRequests,
  markWarned,
  openRequest,
  requestsOf,
} from './store.js';
