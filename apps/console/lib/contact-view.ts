// The pure functions of the contact change pages (R1-105): the checks of the forms before a call,
// the outcome of each answer of the admin group, the words, the times and the queries. The admin
// group checks each value and each permission again: these functions only decide what the page
// shows and when it calls the admin group. No 'server-only': the client forms use them. It imports
// no .server module as a value, and it writes no log line (the values are candidate values).
import { proofOf, referenceAllowed } from '@prb/contact-requests/proofs';
import { CANDIDATE_ID, formatTime, validateSearch } from './helpdesk-view';
import { HOLD_ID } from './hold-view';
import { CONTACT_TEXT, LOCK_TEXT, TEXT, tooManyTriesMessage, wordOf } from './messages';

export { CANDIDATE_ID };
/** The ID of a request in a path or a body. */
export const CONTACT_REQUEST_ID = HOLD_ID;

// Copies of the rules of @prb/notify (recipient.ts) and @prb/contact-requests (parse.ts):
// these packages have server code. A test compares them with the source.
export const MOBILE_PATTERN = /^(?:\+91|91|0)?([6-9][0-9]{9})$/;
export const EMAIL_PATTERN = /^[a-z0-9._%+'-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;
export const REFERENCE_MAX = 100; // code points
export const REASON_MAX = 1000; // code points
const MOBILE_INPUT_MAX = 20;
const EMAIL_MAX = 254;

export const LOST_KINDS = ['mobile', 'email', 'both'] as const;
export type LostKind = (typeof LOST_KINDS)[number];
/** The kinds of the finder: the kinds of the helpdesk search with no application number. */
export const FIND_KINDS = ['registration_no', 'mobile', 'email', 'name_dob'] as const;

/** The ids of the fields: the links of the ErrorSummary. */
export const FIELD = {
  findKind: 'contact-find-kind',
  findValue: 'contact-find-value',
  findDob: 'contact-find-dob',
  lost: 'contact-lost',
  newMobile: 'contact-new-mobile',
  newEmail: 'contact-new-email',
  proofKind: 'contact-proof-kind',
  proofReference: 'contact-proof-reference',
  reason: 'contact-reason',
  code: 'contact-code',
  cancelReason: 'contact-cancel-reason',
  // ChoiceGroup gives the first box the id of its name.
  confirm: 'confirm',
} as const;

export interface FieldProblem {
  field: string;
  message: string;
}
export type Checked =
  { ok: true; body: Record<string, string> } | { ok: false; errors: FieldProblem[] };

/** 1 candidate of the finder. The contact values are masked. */
export interface FindItemView {
  candidateId: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string; // '' when the account has no e-mail address
}

export interface CandidateRequestView {
  id: string;
  lost: string;
  state: string;
  endReason: string | null;
  requestedAt: string;
  completableFrom: string | null;
  expiresAt: string;
  endedAt: string | null;
  requestedByName: string;
}

export interface ClosingDriveView {
  driveCode: string;
  name: string;
  closesAt: string;
}

/** The answer of GET /admin/v1/contact-requests/candidates/:id. */
export interface ContactCandidateView extends FindItemView {
  hasEmail: boolean;
  requests: CandidateRequestView[]; // newest first
  closingDrives: ClosingDriveView[];
}

/** 1 request of the list. The contact values are masked. */
export interface RequestItemView {
  id: string;
  candidateId: string;
  registrationNo: string;
  lost: string;
  bothLost: boolean;
  state: string;
  endReason: string | null;
  requestedByName: string;
  requestedAt: string;
  completableFrom: string | null;
  expiresAt: string;
  endedAt: string | null;
  oldMobile: string;
  oldEmail: string;
  newMobile: string | null;
  newEmail: string | null;
}

export interface RequestListAnswer {
  items: RequestItemView[];
  nextCursor: string | null;
}

export interface RequestDetailView extends RequestItemView {
  proofKind: string;
  proofReference: string;
  reason: string;
  endText: string | null;
  endedByName: string | null;
}

/** The open request of the confirmation before a replace. */
export type OpenRequestView = Pick<
  CandidateRequestView,
  'id' | 'lost' | 'requestedAt' | 'expiresAt' | 'requestedByName'
>;

/** The search body, or the errors, with the rules of the helpdesk search. */
export function validateFind(form: { kind: string; value: string; dateOfBirth: string }): Checked {
  if (!(FIND_KINDS as readonly string[]).includes(form.kind)) {
    return { ok: false, errors: [{ field: FIELD.findKind, message: CONTACT_TEXT.chooseKind }] };
  }
  const checked = validateSearch(form);
  if (checked.ok) return checked;
  return {
    ok: false,
    errors: checked.errors.map(({ field, message }) => ({
      field: field.replace(/^helpdesk-/, 'contact-find-'),
      message,
    })),
  };
}

export function normalMobile(text: string): string | null {
  if (text.length > MOBILE_INPUT_MAX) return null;
  return MOBILE_PATTERN.exec(text.replace(/[ -]/g, ''))?.[1] ?? null;
}

export function normalEmail(text: string): string | null {
  const email = text.trim().toLowerCase();
  if (email.length > EMAIL_MAX || !EMAIL_PATTERN.test(email)) return null;
  const labels = email.slice(email.indexOf('@') + 1).split('.');
  return labels.some((label) => label.startsWith('-') || label.endsWith('-')) ? null : email;
}

/** The code points of a text. */
export function lengthOf(text: string): number {
  return Array.from(text).length;
}

/** The entries of the form as the person typed them. */
export interface ContactInput {
  lost: string;
  newMobile: string;
  newEmail: string;
  proofKind: string;
  proofReference: string;
  reason: string;
}

export function needsMobile(lost: string): boolean {
  return lost === 'mobile' || lost === 'both';
}

export function needsEmail(lost: string): boolean {
  return lost === 'email' || lost === 'both';
}

/**
 * The create body with no candidate ID, or the errors in the order of the fields. The body has
 * only the new values of the kind, in the normal form.
 */
export function validateContact(input: ContactInput): Checked {
  const errors: FieldProblem[] = [];
  const body: Record<string, string> = { lost: input.lost };
  const fail = (field: string, message: string) => errors.push({ field, message });
  if (!(LOST_KINDS as readonly string[]).includes(input.lost)) {
    fail(FIELD.lost, CONTACT_TEXT.selectKind);
  }
  if (needsMobile(input.lost)) {
    const mobile = normalMobile(input.newMobile);
    if (mobile === null) fail(FIELD.newMobile, CONTACT_TEXT.badMobile);
    else body.newMobile = mobile;
  }
  if (needsEmail(input.lost)) {
    const email = normalEmail(input.newEmail);
    if (email === null) fail(FIELD.newEmail, CONTACT_TEXT.badEmail);
    else body.newEmail = email;
  }
  if (proofOf(input.proofKind) === undefined) {
    fail(FIELD.proofKind, CONTACT_TEXT.selectProof);
  }
  const reference = input.proofReference.trim();
  if (reference === '') fail(FIELD.proofReference, CONTACT_TEXT.enterReference);
  else if (lengthOf(reference) > REFERENCE_MAX) {
    fail(FIELD.proofReference, CONTACT_TEXT.referenceTooLong);
  } else if (!referenceAllowed(input.proofKind, reference)) {
    fail(FIELD.proofReference, CONTACT_TEXT.lastFourOnly);
  }
  const reason = input.reason.trim();
  if (reason === '') fail(FIELD.reason, CONTACT_TEXT.enterReason);
  else if (lengthOf(reason) > REASON_MAX) fail(FIELD.reason, CONTACT_TEXT.reasonTooLong);
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    body: { ...body, proofKind: input.proofKind, proofReference: reference, reason },
  };
}

/** The cancel body, or the errors: the reason, then the confirmation. */
export function validateCancel(input: { reason: string; confirmed: boolean }): Checked {
  const errors: FieldProblem[] = [];
  const reason = input.reason.trim();
  if (reason === '') {
    errors.push({ field: FIELD.cancelReason, message: CONTACT_TEXT.enterCancelReason });
  } else if (lengthOf(reason) > REASON_MAX) {
    errors.push({ field: FIELD.cancelReason, message: CONTACT_TEXT.reasonTooLong });
  }
  if (!input.confirmed) {
    errors.push({ field: FIELD.confirm, message: CONTACT_TEXT.confirmCancel });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, body: { reason } };
}

export type ContactErrorCode =
  | 'bad_request'
  | 'account_exists'
  | 'account_on_hold'
  | 'account_linked'
  | 'email_required'
  | 'request_not_open'
  | 'daily_limit_reached'
  | 'notice_failed'
  | 'already_locked' // R1-116: the staff lock
  | 'not_locked'
  | 'second_factor_invalid'
  | 'enrolment_required'
  | 'too_many_requests'
  | 'unavailable';

export interface ContactErrorOutcome {
  kind: 'error';
  code: ContactErrorCode;
  field?: 'mobile' | 'email';
  retryAfterSeconds?: number;
  requestId?: string;
}

/** The JSON answer of each route handler of the contact change pages: a closed list of kinds. */
export type ContactOutcome =
  | { kind: 'found'; items: FindItemView[]; more: boolean }
  | { kind: 'created'; completableFrom: string; expiresAt: string }
  | { kind: 'renewed' }
  | { kind: 'cancelled' }
  | { kind: 'locked' } // R1-116: the staff lock
  | { kind: 'unlocked' }
  | { kind: 'renew' } // the action needs a new code of the authenticator app
  | { kind: 'open'; open: OpenRequestView | null } // the candidate has an open request
  | { kind: 'ended' } // the session ended
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | ContactErrorOutcome;

export const OUTCOME_KINDS: readonly ContactOutcome['kind'][] = [
  'found',
  'created',
  'renewed',
  'cancelled',
  'locked',
  'unlocked',
  'renew',
  'open',
  'ended',
  'no-access',
  'not-found',
  'error',
];

/** The answer of the admin group to a POST: the status and the body, or no answer. */
export type ContactAnswer =
  { status: number; body: unknown; retryAfterSeconds?: number } | { network: true };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const UNAVAILABLE: ContactErrorOutcome = { kind: 'error', code: 'unavailable' };

// The outcome of an answer that is not a success. Only the codes of the list for the status go on:
// each other answer is `unavailable`.
const CODES: Readonly<Record<number, readonly ContactErrorCode[]>> = {
  400: ['bad_request'],
  401: ['second_factor_invalid'],
  409: [
    'account_exists',
    'account_on_hold',
    'account_linked',
    'email_required',
    'request_not_open',
    'enrolment_required',
    'already_locked',
    'not_locked',
  ],
  429: ['daily_limit_reached', 'too_many_requests'],
  503: ['notice_failed'],
};

/** The outcome of an answer that is not a success. */
export function refusalOf(answer: ContactAnswer): ContactOutcome {
  if (!('status' in answer)) return UNAVAILABLE;
  const { status, retryAfterSeconds } = answer;
  const body = isObject(answer.body) ? answer.body : {};
  const code = CODES[status]?.find((known) => known === body.error);
  if (code !== undefined) {
    const { field } = body;
    return {
      kind: 'error',
      code,
      ...(code === 'account_exists' && (field === 'mobile' || field === 'email') ? { field } : {}),
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    };
  }
  if (status === 401) return { kind: 'ended' };
  if (status === 403) {
    return body.error === 'second_factor_required' ? { kind: 'renew' } : { kind: 'no-access' };
  }
  if (status === 404) return { kind: 'not-found' };
  if (status === 409 && body.error === 'request_open') return { kind: 'open', open: null };
  return UNAVAILABLE;
}

// The body of an answer with the status, or undefined.
function bodyOf(answer: ContactAnswer, status: number): Record<string, unknown> | undefined {
  return 'status' in answer && answer.status === status && isObject(answer.body)
    ? answer.body
    : undefined;
}

export function findOutcome(answer: ContactAnswer): ContactOutcome {
  const body = bodyOf(answer, 200);
  if (body === undefined) return refusalOf(answer);
  if (!Array.isArray(body.items) || typeof body.more !== 'boolean') return UNAVAILABLE;
  return { kind: 'found', items: body.items as FindItemView[], more: body.more };
}

export function createOutcome(answer: ContactAnswer): ContactOutcome {
  const body = bodyOf(answer, 201);
  if (body === undefined) return refusalOf(answer);
  const { completableFrom, expiresAt } = body;
  if (typeof completableFrom !== 'string' || typeof expiresAt !== 'string') return UNAVAILABLE;
  return { kind: 'created', completableFrom, expiresAt };
}

export function renewOutcome(answer: ContactAnswer): ContactOutcome {
  return 'status' in answer && answer.status === 204 ? { kind: 'renewed' } : refusalOf(answer);
}

export function cancelOutcome(answer: ContactAnswer): ContactOutcome {
  return 'status' in answer && answer.status === 204 ? { kind: 'cancelled' } : refusalOf(answer);
}

/** The open request of the answer of the admin group for a candidate, or null. */
export function openRequestOf(
  requests: readonly CandidateRequestView[] | undefined,
): OpenRequestView | null {
  const open = requests?.find((request) => request.state === 'waiting');
  if (open === undefined) return null;
  const { id, lost, requestedAt, expiresAt, requestedByName } = open;
  return { id, lost, requestedAt, expiresAt, requestedByName };
}

/** The text of an error and the id of its field (null: the error is about the whole form).
 *  replacing: the create replaced an open request, which stays ended when the warning fails. */
export function contactErrorOf(
  error: ContactErrorOutcome,
  replacing = false,
): {
  field: string | null;
  message: string;
} {
  const whole = (message: string) => ({ field: null, message });
  switch (error.code) {
    case 'account_exists':
      if (error.field === 'mobile') {
        return { field: FIELD.newMobile, message: CONTACT_TEXT.mobileTaken };
      }
      if (error.field === 'email') {
        return { field: FIELD.newEmail, message: CONTACT_TEXT.emailTaken };
      }
      return whole(CONTACT_TEXT.valueTaken);
    case 'email_required':
      return { field: FIELD.lost, message: CONTACT_TEXT.emailRequired };
    case 'second_factor_invalid':
      return { field: FIELD.code, message: TEXT.code };
    case 'too_many_requests':
      return { field: FIELD.code, message: tooManyTriesMessage(error.retryAfterSeconds) };
    case 'enrolment_required':
      return { field: FIELD.code, message: CONTACT_TEXT.enrolment };
    case 'bad_request':
      return whole(CONTACT_TEXT.badRequest);
    case 'account_on_hold':
      return whole(CONTACT_TEXT.onHold);
    case 'account_linked':
      return whole(CONTACT_TEXT.linked);
    case 'request_not_open':
      return whole(CONTACT_TEXT.notOpen);
    case 'daily_limit_reached':
      return whole(CONTACT_TEXT.dailyLimit);
    case 'notice_failed':
      return whole(replacing ? CONTACT_TEXT.noticeFailedReplace : CONTACT_TEXT.noticeFailed);
    case 'already_locked':
      return whole(LOCK_TEXT.notices['already-locked']);
    case 'not_locked':
      return whole(LOCK_TEXT.notices['not-locked']);
    case 'unavailable':
      return whole(CONTACT_TEXT.unavailable);
  }
}

/** 'Mobile number', 'E-mail address' or 'Both lost'. */
export function lostWord(lost: string): string {
  return wordOf(CONTACT_TEXT.lostWords, lost, CONTACT_TEXT.unknown);
}

export function stateWord(state: string): string {
  return wordOf(CONTACT_TEXT.stateWords, state, CONTACT_TEXT.unknown);
}

export function endReasonWord(reason: string | null): string | null {
  return reason === null ? null : wordOf(CONTACT_TEXT.endReasonWords, reason, CONTACT_TEXT.unknown);
}

export function proofWord(kind: string): string {
  return proofOf(kind)?.label ?? CONTACT_TEXT.unknown;
}

const MINUTE_MS = 60_000;

/**
 * The start of a time in IST, up to the next full minute (as in the messages to the candidate):
 * before the shown time the candidate cannot confirm. null: 'Not set'.
 */
export function formatFrom(iso: string | null): string {
  if (iso === null) return CONTACT_TEXT.notSet;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return formatTime(new Date(Math.ceil(ms / MINUTE_MS) * MINUTE_MS).toISOString());
}

/** The end time of a request. A request that ended by time has no stored end time (`expiresAt`). */
export function endedText(
  request: Pick<CandidateRequestView, 'state' | 'expiresAt' | 'endedAt'>,
): string {
  if (request.endedAt !== null) return formatTime(request.endedAt);
  return request.state === 'expired' ? formatTime(request.expiresAt) : CONTACT_TEXT.notEnded;
}

export const FIND_PATH = '/contact-changes';
export const REQUESTS_PATH = '/contact-changes/requests';

export function candidateHref(id: string): string {
  return `${FIND_PATH}/candidates/${id.toLowerCase()}`;
}

export function requestHref(id: string): string {
  return `${REQUESTS_PATH}/${id.toLowerCase()}`;
}

/** The link of the list: only the open requests, or `view=all`. */
export function requestListHref(all: boolean, cursor: string | null): string {
  const query = new URLSearchParams(all ? { view: 'all' } : {});
  if (cursor !== null) query.set('cursor', cursor);
  return query.size === 0 ? REQUESTS_PATH : `${REQUESTS_PATH}?${query.toString()}`;
}

type Params = Record<string, string | string[] | undefined>;
const CURSOR = /^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/;

/** The query of the list, or null for a key or a value that is not known. */
export function requestQuery(params: Params): { all: boolean; cursor: string | null } | null {
  if (Object.keys(params).some((key) => key !== 'view' && key !== 'cursor')) return null;
  const { view, cursor } = params;
  if (view !== undefined && view !== 'all') return null;
  if (cursor !== undefined && (typeof cursor !== 'string' || !CURSOR.test(cursor))) return null;
  return { all: view === 'all', cursor: cursor ?? null };
}

export type ContactNoticeKey = keyof typeof CONTACT_TEXT.notices;

/** The notice of the query of a request page: only a key of the closed list. */
export function readContactNotice(params: Params): ContactNoticeKey | undefined {
  const { notice } = params;
  return notice === 'cancelled' || notice === 'not-open' ? notice : undefined;
}
