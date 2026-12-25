// The form token of the action forms of the drive configuration (R1-29, planner decision P11, lead
// review nit c): the HMAC-SHA256 of the drive, the version and the action, with the session token
// as the key. A form of another session, drive, version or action does not have this token: the
// token of the approve form cannot send a refusal. packages/config is closed, so the console has
// no secret of its own; the main CSRF defence stays the Origin check of the admin group.
// No 'server-only': the e2e tests make the token of a forged form with formTokenOf. node:crypto
// cannot go into a browser bundle, and test/boundaries.test.ts checks that no browser code loads a
// .server module.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { DriveAction } from './admin-api.server';
import type { DraftAction } from './draft-view';
import type { DuplicateAction } from './duplicate-view';
import type { LockAction } from './lock-view';
import type { MasterAction } from './master-view';
import type { StaffAction } from './staff-view';

// The constant-time compare of a given value with the expected token (a value that is not a text:
// false).
function tokenOk(expected: string, given: unknown): boolean {
  if (typeof given !== 'string') return false;
  const want = Buffer.from(expected, 'utf8');
  const actual = Buffer.from(given, 'utf8');
  if (actual.length !== want.length) return false;
  return timingSafeEqual(actual, want);
}

/** base64url(HMAC-SHA256(key = session token, 'drive-act:<code>:<version>:<action>')). */
export function formTokenOf(
  sessionToken: string,
  code: string,
  version: string,
  action: DriveAction,
): string {
  return createHmac('sha256', sessionToken)
    .update(`drive-act:${code}:${version}:${action}`)
    .digest('base64url');
}

/** true only for a text that is the token of the session, the drive, the version and the action. */
export function formTokenOk(
  sessionToken: string,
  code: string,
  version: string,
  action: DriveAction,
  given: unknown,
): boolean {
  return tokenOk(formTokenOf(sessionToken, code, version, action), given);
}

// The form token of the action forms of the duplicate pairs (R1-26, planner decision D12): bound to
// the session, the entry and the action. The path ID is read in lower case.

/** base64url(HMAC-SHA256(key = session token, 'duplicate-act:<entry id in lower case>:<action>')). */
export function duplicateTokenOf(
  sessionToken: string,
  entryId: string,
  action: DuplicateAction,
): string {
  return createHmac('sha256', sessionToken)
    .update(`duplicate-act:${entryId.toLowerCase()}:${action}`)
    .digest('base64url');
}

/** true only for a text that is the token of the session, the entry and the action. */
export function duplicateTokenOk(
  sessionToken: string,
  entryId: string,
  action: DuplicateAction,
  given: unknown,
): boolean {
  return tokenOk(duplicateTokenOf(sessionToken, entryId, action), given);
}

// The form token of the helpdesk search (R1-25, planner decision P15): bound to the session only.
// The search changes no data; the token keeps a form of another site from running a search (and
// writing an audit event) with the cookie of the browser.

/** base64url(HMAC-SHA256(key = session token, 'helpdesk-search')). */
export function helpdeskTokenOf(sessionToken: string): string {
  return createHmac('sha256', sessionToken).update('helpdesk-search').digest('base64url');
}

/** true only for a text that is the helpdesk token of the session. */
export function helpdeskTokenOk(sessionToken: string, given: unknown): boolean {
  return tokenOk(helpdeskTokenOf(sessionToken), given);
}

// The form token of the decision form of a held application (R1-68): bound to the session, the
// drive and the hold. The path ID is read in lower case.

/** base64url(HMAC-SHA256(key = session token, 'hold-act:<drive>:<hold id in lower case>')). */
export function holdTokenOf(sessionToken: string, drive: string, holdId: string): string {
  return createHmac('sha256', sessionToken)
    .update(`hold-act:${drive}:${holdId.toLowerCase()}`)
    .digest('base64url');
}

/** true only for a text that is the token of the session, the drive and the hold. */
export function holdTokenOk(
  sessionToken: string,
  drive: string,
  holdId: string,
  given: unknown,
): boolean {
  return tokenOk(holdTokenOf(sessionToken, drive, holdId), given);
}

// The form tokens of the contact change pages (R1-105): bound to the session and to the use, and
// the forms of a candidate or of a request also to its ID (read in lower case). A token has no
// state. A second create with the same token opens no second request: the admin group permits 1
// open request for a candidate (409 request_open), and a replace names the 1 request that it ends.

function contactToken(sessionToken: string, use: string): string {
  return createHmac('sha256', sessionToken).update(use).digest('base64url');
}

/** base64url(HMAC-SHA256(key = session token, 'contact-find')). */
export function contactFindTokenOf(sessionToken: string): string {
  return contactToken(sessionToken, 'contact-find');
}

/** true only for a text that is the finder token of the session. */
export function contactFindTokenOk(sessionToken: string, given: unknown): boolean {
  return tokenOk(contactFindTokenOf(sessionToken), given);
}

/** base64url(HMAC-SHA256(key = session token, 'message-search')): the search of the messages (R1-114). */
export function messageSearchTokenOf(sessionToken: string): string {
  return contactToken(sessionToken, 'message-search');
}

/** true only for a text that is the message search token of the session. */
export function messageSearchTokenOk(sessionToken: string, given: unknown): boolean {
  return tokenOk(messageSearchTokenOf(sessionToken), given);
}

/** base64url(HMAC-SHA256(key = session token, 'contact-change:<candidate id in lower case>')). */
export function contactTokenOf(sessionToken: string, candidateId: string): string {
  return contactToken(sessionToken, `contact-change:${candidateId.toLowerCase()}`);
}

/** true only for a text that is the token of the session and the candidate. */
export function contactTokenOk(sessionToken: string, candidateId: string, given: unknown): boolean {
  return tokenOk(contactTokenOf(sessionToken, candidateId), given);
}

/** base64url(HMAC-SHA256(key = session token, 'contact-review:<request id in lower case>')). */
export function contactReviewTokenOf(sessionToken: string, requestId: string): string {
  return contactToken(sessionToken, `contact-review:${requestId.toLowerCase()}`);
}

/** true only for a text that is the review token of the session and the request. */
export function contactReviewTokenOk(
  sessionToken: string,
  requestId: string,
  given: unknown,
): boolean {
  return tokenOk(contactReviewTokenOf(sessionToken, requestId), given);
}

/**
 * R1-116, the staff lock of an account: base64url(HMAC-SHA256(key = session token,
 * 'account-lock:<candidate id in lower case>:<action>')).
 */
export function lockTokenOf(sessionToken: string, candidateId: string, action: LockAction): string {
  return contactToken(sessionToken, `account-lock:${candidateId.toLowerCase()}:${action}`);
}

/** true only for a text that is the token of the session, the candidate and the action. */
export function lockTokenOk(
  sessionToken: string,
  candidateId: string,
  action: LockAction,
  given: unknown,
): boolean {
  return tokenOk(lockTokenOf(sessionToken, candidateId, action), given);
}

// The form token of the forms of the master data (R1-107): bound to the session, the list, the row
// (no code for the add form) and the action. A code is case-sensitive.

/** base64url(HMAC-SHA256(key = session token, 'master-act:<list>:<code or nothing>:<action>')). */
export function masterTokenOf(
  sessionToken: string,
  list: string,
  code: string | null,
  action: MasterAction,
): string {
  return createHmac('sha256', sessionToken)
    .update(`master-act:${list}:${code ?? ''}:${action}`)
    .digest('base64url');
}

/** true only for a text that is the token of the session, the list, the row and the action. */
export function masterTokenOk(
  sessionToken: string,
  list: string,
  code: string | null,
  action: MasterAction,
  given: unknown,
): boolean {
  return tokenOk(masterTokenOf(sessionToken, list, code, action), given);
}

// The form token of the changes of a staff account (R1-106, decision L3): bound to the session, the
// account, the action and, for a revoke, the grant. The IDs are read in lower case.

/**
 * base64url(HMAC-SHA256(key = session token,
 * 'staff-act:<account id in lower case>:<action>[:<grant id in lower case>]')).
 */
export function staffTokenOf(
  sessionToken: string,
  accountId: string,
  action: StaffAction,
  grantId?: string,
): string {
  const grant = grantId === undefined ? '' : `:${grantId.toLowerCase()}`;
  return createHmac('sha256', sessionToken)
    .update(`staff-act:${accountId.toLowerCase()}:${action}${grant}`)
    .digest('base64url');
}

/**
 * true only for a text that is the token of the session, the account, the action and the grant. A
 * revoke with no grant and a grant with another action: false.
 */
export function staffTokenOk(
  sessionToken: string,
  accountId: string,
  action: StaffAction,
  grantId: string | undefined,
  given: unknown,
): boolean {
  if ((action === 'revoke') !== (grantId !== undefined)) return false;
  return tokenOk(staffTokenOf(sessionToken, accountId, action, grantId), given);
}

// The form token of the forms of a configuration draft (R1-108): bound to the session, the draft
// (no ID for the start form) and the action. The ID is read in lower case.

/** base64url(HMAC-SHA256(key = session token, 'drive-draft-act:<id or nothing>:<action>')). */
export function draftTokenOf(
  sessionToken: string,
  draftId: string | null,
  action: DraftAction,
): string {
  return createHmac('sha256', sessionToken)
    .update(`drive-draft-act:${draftId?.toLowerCase() ?? ''}:${action}`)
    .digest('base64url');
}

/** true only for a text that is the token of the session, the draft and the action. */
export function draftTokenOk(
  sessionToken: string,
  draftId: string | null,
  action: DraftAction,
  given: unknown,
): boolean {
  return tokenOk(draftTokenOf(sessionToken, draftId, action), given);
}
