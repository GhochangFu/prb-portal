// Each error response is { error, requestId } and shows no technical detail (design §16). Only
// profile_invalid (R1-12) also has fields: the path and the code of each field that fails.
// draft_invalid (R1-14) also has fields: the path, the field ID, the code and the params of each
// field that fails. file_invalid (R1-15) also has code and params. profile_incomplete (R1-14)
// also has missingSections.
// invalid_state and version_in_progress (R1-29) and export_too_large (R1-28) also have 1 checked
// detail key. account_exists (R1-105) also has the name of the field, when the service gives it.
// config_draft_exists (R1-108) also has the ID of the open draft.
// A status of 500 or more gives 500 internal_error and an error log line, except a
// CodedHttpException with status 503 and the code recheck_unavailable (R1-29),
// drive_unavailable (R1-14 review), storage_unavailable (R1-15), audit_database_unavailable
// (R1-28), notice_failed (R1-105) or masters_busy (R1-107): it keeps its status and code and writes no log line. The
// service that throws it writes its own line. The codes of the final submit (R1-16) also have 1
// list of IDs (sections, slots, rules or items).
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';

const CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  429: 'too_many_requests',
};

// The codes that are not 1 fixed code for each status. otp_invalid (422): the code of a verify is
// wrong, used or expired, or no OTP exists. The code is the same for each cause. The codes of the
// candidate accounts (R1-06) and of the candidate profile (R1-12) follow.
export type HttpErrorCode =
  | 'too_many_requests'
  | 'otp_invalid'
  | 'bot_check_required' // 428: the request needs a solution of a challenge, or it was wrong
  | 'verification_invalid' // 422
  | 'registration_expired' // 422
  | 'registration_incomplete' // 422
  | 'account_exists' // 409
  | 'password_too_short' // 422
  | 'password_too_long' // 422
  | 'password_personal_data' // 422
  | 'current_password_wrong' // 422
  | 'password_same' // 422: the new password of a change is the current password
  | 'unsupported_media_type' // 415: a request of the OTP service that changes data has no JSON body
  // The codes of the staff accounts (R1-07).
  | 'password_change_required' // 403: a staff account must change its first password
  | 'second_factor_required' // 403: no recent second factor of the session (R1-105)
  | 'second_factor_invalid' // 401: the code of the second factor is wrong, used or not in the window
  | 'enrolment_required' // 409
  | 'enrolment_started' // 409
  | 'already_enrolled' // 409
  | 'staff_email_taken' // 409
  | 'no_change' // 409
  | 'self_change_refused' // 409
  | 'last_super_admin' // 409
  | 'grants_exist' // 409
  | 'grant_exists' // 409
  | 'invalid_role' // 422
  | 'reason_required' // 422
  | 'unknown_permission' // 422
  | 'scope_not_allowed' // 422
  | 'permission_not_allowed' // 422
  | 'role_takes_no_grants' // 422
  | 'unknown_drive' // 422
  | 'grant_not_found' // 404
  | 'staff_not_found' // 404
  | 'profile_invalid' // 422: the body also has fields
  | 'identity_locked' // 409: the account has a submitted application (R1-152)
  | 'profile_changed' // 409: an old profile version (R1-12); an old checklist digest (R1-16 OQ6)
  | 'aadhaar_invalid' // 422
  // The codes of the duplicate check (R1-08).
  | 'duplicate_not_found' // 404
  | 'duplicate_already_decided' // 409
  | 'reason_too_long' // 422: a reason of more than 1000 code points
  // The codes of the unlink (R1-50).
  | 'duplicate_not_linked' // 409: the entry has no active link
  | 'reason_code_invalid' // 422: the reason code is not in the list
  // The codes of the held applications (R1-68).
  | 'hold_not_found' // 404: no hold with the ID in the drive of the path
  | 'hold_already_decided' // 409: the hold is not open (decided or lifted)
  // The code of the dashboard (R1-24).
  | 'drive_not_found' // 404: not a ready drive, or not the form of a drive code
  // The codes of the application draft (R1-14).
  | 'section_not_found' // 404
  | 'draft_not_found' // 404
  | 'drive_not_open' // 409
  | 'profile_incomplete' // 409: the body also has missingSections
  | 'not_eligible' // 409
  | 'draft_changed' // 409
  | 'draft_invalid' // 422: the body also has fields with fieldId and params
  | 'draft_too_large' // 422: the stored values would be larger than 64 KiB
  | 'drive_unavailable' // 503: the database of the drive does not answer; try again later
  // The codes of the final submit (R1-16).
  | 'section_incomplete' // 409: the body also has sections
  | 'upload_incomplete' // 409: the body also has slots
  | 'upload_declarations_missing' // 422: the body also has declarations (R1-60 IDs)
  | 'checklist_not_ticked' // 422: the body also has items
  | 'declaration_not_ticked' // 422
  | 'place_required' // 422
  | 'place_too_long' // 422
  | 'place_invalid' // 422
  | 'application_submitted' // 409: a change of a submitted application
  // The draft PDF before the submit (R1-153).
  | 'draft_pdf_not_found' // 404
  | 'draft_pdf_not_ready' // 409: no PDF to open, or no way out
  | 'draft_pdf_not_opened' // 409
  | 'draft_pdf_not_confirmed' // 409: the submit, also after a change of the content
  // The codes of the configuration publish (R1-29).
  | 'approver_is_preparer' // 403
  | 'version_not_found' // 404
  | 'recheck_not_found' // 404
  | 'invalid_state' // 409: the body also has the state
  | 'version_in_progress' // 409: the body also has the version
  | 'version_not_newer' // 409
  | 'drive_not_ready' // 409
  | 'version_unreadable' // 409
  | 'content_changed' // 409
  | 'recheck_stale' // 409
  | 'recheck_running' // 409 (R1-92)
  | 'recheck_too_many_late' // 409 (R1-92)
  | 'same_version' // 422
  | 'test_candidates_missing' // 422
  | 'test_candidates_failed' // 422
  | 'legacy_layout_overflow' // 422: a drive version that does not fit page 2 of the legacy PDF
  | 'recheck_unavailable' // 503: the re-check port is not available
  // The codes of the uploads (R1-15).
  | 'slot_not_found' // 404
  | 'upload_not_found' // 404
  | 'file_not_found' // 404
  | 'document_not_needed' // 409
  | 'upload_expired' // 409
  | 'file_invalid' // 422: the body also has code and params
  | 'too_many_uploads' // 429: with Retry-After
  | 'earlier_document_not_found' // 404: no earlier application has the document (R1-172)
  | 'earlier_document_changed' // 409: another application than the page showed (R1-172)
  | 'storage_unavailable' // 503: the file store does not answer; try again later
  // The virus scan of a file that staff open (R1-173).
  | 'file_scan_pending' // 409: no result yet
  | 'file_scan_threat' // 409: the scan found a threat
  | 'file_not_scanned' // 409: the scan could not check the file
  // The official PDF of an advertisement (R1-131).
  | 'official_pdf_waiting' // 409: a PDF of the drive waits for the approval
  | 'official_pdf_changed' // 409: the PDF does not have the state that the person saw
  | 'approver_is_uploader' // 403: another super admin must approve the PDF
  // The codes of the upload declarations (R1-60).
  | 'declaration_not_found' // 404
  | 'declaration_outdated' // 409: the text version is not the current text version
  // The codes of the download of the application PDF (R1-17).
  | 'application_not_found' // 404: no submitted application of the account in the drive
  | 'pdf_not_ready' // 404: the application has no PDF yet
  // The codes of the edit after the submit (R1-22). no_change (above) is also the code of an edit
  // with no changed value (422).
  | 'application_not_submitted' // 409: the account has only a draft in the drive
  | 'edit_not_available' // 409: the version of the application has no edit window or no field
  | 'edit_window_not_open' // 409
  | 'edit_window_closed' // 409
  | 'application_held' // 409: the application has an open hold (R1-68)
  | 'application_cancelled' // 409: the PRB admin cancelled the application (R1-68)
  | 'edit_limit_reached' // 409: the body also has maxEdits
  | 'application_changed' // 409: the version of the body is not the version of the application
  | 'field_not_editable' // 422: the body also has fields (the field IDs)
  | 'category_change_not_allowed' // 422
  | 'fee_change_not_supported' // 409: the fee would change; the hook of R1-18
  | 'document_needed' // 409: the body also has documents (the document IDs) to upload before the save
  | 'email_required' // 409: the account has no e-mail address for the e-mail OTP of an edit
  // The code of the helpdesk search (R1-25).
  | 'candidate_not_found' // 404
  // The codes of the audit log view (R1-28).
  | 'audit_event_not_found' // 404
  | 'export_too_large' // 422: the body also has the limit
  | 'audit_export_in_progress' // 429: an export of the same database runs; with Retry-After
  | 'audit_database_unavailable' // 503: the audit database does not answer; try again later
  // The codes of the staff change of a lost contact value (R1-105). account_exists (above) also has
  // the field there.
  | 'account_on_hold' // 409: an application of the candidate has an open hold
  | 'account_linked' // 409: the account has an active duplicate link
  | 'request_open' // 409: the account has an open request
  | 'request_not_found' // 404: no request with the ID
  | 'request_not_open' // 409: the request of the ID is not open
  | 'daily_limit_reached' // 429: with Retry-After; also the codes of a candidate in 1 day (R1-122)
  | 'notice_failed' // 503: a warning did not come into the queue; the request is invalid
  // The codes of the staff lock of a candidate account (R1-116). They are not the login delay.
  | 'account_staff_locked' // 403: the right password of an account with a staff lock
  | 'already_locked' // 409: the account has a staff lock
  | 'not_locked' // 409: the account has no staff lock
  // The codes of the master data (R1-107).
  | 'master_not_found' // 404
  | 'master_duplicate' // 409: a row with the code exists
  | 'master_changed' // 409: the version of the body is not the version of the row
  | 'master_in_use' // 409: a police station names the commissionerate
  | 'master_wb_required' // 409: West Bengal must stay an active state
  | 'master_code_invalid' // 422
  | 'master_name_invalid' // 422
  | 'master_parent_unknown' // 422
  | 'master_commissionerate_unknown' // 422
  | 'master_commissionerate_inactive' // 422
  | 'masters_busy' // 503: the lock of the master data is not free; try again later
  // The codes of the configuration drafts (R1-108).
  | 'config_draft_not_found' // 404
  | 'config_draft_changed' // 409: the revision of the body is not the revision of the draft
  | 'config_draft_exists' // 409: the body also has the draftId of the open draft
  | 'config_draft_closed' // 409: the draft is not open
  | 'config_draft_open_limit' // 409: too many open drafts
  | 'drive_exists' // 409: the drive code of a new drive has a recorded version
  | 'config_draft_code_invalid' // 422: not the form of a drive code
  | 'config_draft_invalid' // 422
  | 'config_draft_too_large' // 422
  | 'config_draft_day_limit' // 429: too many starts of the person in 24 hours; with Retry-After
  // The codes of the send of a draft (R1-108).
  | 'approver_changed_draft' // 403: the person changed or sent the draft of the version
  | 'approver_took_part' // 403: re-check: the person prepared, approved or published the version
  | 'config_draft_send_closed' // 409: the request does not wait, or its version is recorded
  | 'config_draft_version_free' // 409: the version of the draft is free: no move is necessary
  | 'config_draft_not_passed' // 422: the check of the send is not passed
  | 'config_draft_not_acceptable' // 422: a loader error, a file error or a gap
  | 'config_draft_result_unknown' // 422: an ID that is not in the list of the changed results
  | 'config_draft_send_limit'; // 429: too many sends of the person in 24 hours; with Retry-After

// The detail keys of a coded error. The filter writes state only for invalid_state, version only
// for version_in_progress, limit only for export_too_large (R1-28), maxEdits only for
// edit_limit_reached (R1-22), field only for account_exists (R1-105) and draftId only for
// config_draft_exists (R1-108), and only a value that passes its check.
export type HttpErrorDetails = {
  state?: string;
  version?: number;
  limit?: number;
  /** R1-22: the edit count of the version of edit_limit_reached (1 to 10). */
  maxEdits?: number;
  /** R1-105: the new value of account_exists that another account has. */
  field?: 'mobile' | 'email';
  /** R1-108: the ID of the open draft of config_draft_exists. */
  draftId?: string;
};

// The ID lists of the codes of the final submit (R1-16 P12): section IDs, slot names, rule IDs,
// checklist IDs and upload declaration IDs. The filter writes sections only for
// section_incomplete, slots only for upload_incomplete, rules only for not_eligible, items only
// for checklist_not_ticked, declarations only for upload_declarations_missing, fields only for
// field_not_editable and documents only for document_needed (R1-22), and only the IDs
// of a safe form.
export type HttpErrorLists = {
  sections?: readonly string[];
  slots?: readonly string[];
  rules?: readonly string[];
  items?: readonly string[];
  declarations?: readonly string[];
  /** R1-22: the field IDs of field_not_editable. */
  fields?: readonly string[];
  /** R1-22 (owner review Q12): the document IDs of document_needed. */
  documents?: readonly string[];
};

// The check result of file_invalid (R1-15): a fixed code and the numbers or names of the limits.
export interface HttpFileError {
  code: string;
  params: Readonly<Record<string, string | number | readonly string[]>>;
}

// A field that fails: the path in the body and a fixed code. Never the value. draft_invalid
// (R1-14) also gives the field ID and the params of the code (for example the limit).
export interface HttpFieldError {
  path: string;
  code: string;
  fieldId?: string;
  params?: Readonly<Record<string, string | number>>;
}

// An HttpException with a fixed code. The filter writes this code for a status below
// 500 and for the kept 503 codes (KEPT_503), and the header Retry-After (whole seconds) when
// retryAfterSeconds is given. The code is never a text of a caller. The filter writes fields only
// for profile_invalid and draft_invalid, missingSections only for profile_incomplete, details
// only for invalid_state and version_in_progress, and file (code and params) only for
// file_invalid.
export class CodedHttpException extends HttpException {
  readonly code: HttpErrorCode;
  readonly retryAfterSeconds: number | undefined;
  readonly fields: readonly HttpFieldError[] | undefined;
  readonly missingSections: readonly string[] | undefined;
  readonly details: HttpErrorDetails | undefined;
  readonly file: HttpFileError | undefined;
  readonly lists: HttpErrorLists | undefined;

  constructor(
    status: number,
    code: HttpErrorCode,
    options: {
      retryAfterSeconds?: number;
      fields?: readonly HttpFieldError[];
      missingSections?: readonly string[];
      details?: HttpErrorDetails;
      file?: HttpFileError;
      lists?: HttpErrorLists;
    } = {},
  ) {
    super(code, status);
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.fields = options.fields;
    this.missingSections = options.missingSections;
    this.details = options.details;
    this.file = options.file;
    this.lists = options.lists;
  }
}

interface ErrorBody {
  error: string;
  fields?: HttpFieldError[];
  missingSections?: string[];
  state?: string;
  version?: number;
  limit?: number;
  maxEdits?: number;
  field?: string;
  draftId?: string;
  code?: string;
  params?: Record<string, string | number | string[]>;
  sections?: string[];
  slots?: string[];
  rules?: string[];
  items?: string[];
  declarations?: string[];
  documents?: string[];
  requestId: string;
}

// The list key of each code that has one (R1-16 P12).
const LIST_KEYS: Readonly<Partial<Record<HttpErrorCode, keyof HttpErrorLists>>> = {
  section_incomplete: 'sections',
  upload_incomplete: 'slots',
  not_eligible: 'rules',
  checklist_not_ticked: 'items',
  upload_declarations_missing: 'declarations',
  field_not_editable: 'fields',
  document_needed: 'documents',
};

// An ID of a list: a section, rule or checklist ID, or a slot name (document.<id>). The rules
// accept upper-case letters in these IDs (otherId of @prb/rules), so the pattern does too.
const LIST_ID = /^[A-Za-z][A-Za-z0-9_.]{0,127}$/;

// The list of the code, with the IDs of a safe form only. undefined: the code has no list.
function listOf(exception: CodedHttpException): Partial<Record<string, string[]>> {
  const key = LIST_KEYS[exception.code];
  const list = key === undefined ? undefined : exception.lists?.[key];
  if (key === undefined || list === undefined) return {};
  return { [key]: list.filter((id) => LIST_ID.test(id)) };
}

const STATE_FORM = /^[a-z_]{1,32}$/;
const DRAFT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The coded errors with a status of 500 or more: a service that is down for a short time. The
// caller can try again. recheck_unavailable (R1-29): the re-check port. drive_unavailable (R1-14
// review): the database of the drive. masters_busy (R1-107): the lock of the master data.
const KEPT_503: readonly HttpErrorCode[] = [
  'recheck_unavailable',
  'drive_unavailable',
  'storage_unavailable',
  'audit_database_unavailable',
  'notice_failed',
  'masters_busy',
];

// The param keys that file_invalid can have. The filter drops any other key.
const FILE_PARAM_KEYS: readonly string[] = [
  'minBytes',
  'maxBytes',
  'sizeBytes',
  'expectedBytes',
  'widthPx',
  'heightPx',
  'expectedWidthPx',
  'expectedHeightPx',
  'expected',
  'allowed',
];

const PARAM_TEXT = /^[a-z0-9/_.+-]{1,32}$/;
const MAX_PARAM_NUMBER = 2 ** 31;
const MAX_ALLOWED = 10;

// The value of a param, or undefined when it is not safe: a whole number of 0 to 2^31, or for
// expected and allowed a short text of a fixed form (allowed: at most 10 of them).
function safeParam(key: string, value: unknown): string | number | string[] | undefined {
  if (key === 'expected') {
    return typeof value === 'string' && PARAM_TEXT.test(value) ? value : undefined;
  }
  if (key === 'allowed') {
    const ok =
      Array.isArray(value) &&
      value.length <= MAX_ALLOWED &&
      value.every((v) => typeof v === 'string' && PARAM_TEXT.test(v));
    return ok ? [...(value as string[])] : undefined;
  }
  const ok =
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_PARAM_NUMBER;
  return ok ? value : undefined;
}

function fileBodyOf(file: HttpFileError): Pick<ErrorBody, 'code' | 'params'> | undefined {
  if (!STATE_FORM.test(file.code)) return undefined;
  const params: Record<string, string | number | string[]> = {};
  for (const key of FILE_PARAM_KEYS) {
    const value = safeParam(key, file.params[key]);
    if (value !== undefined) params[key] = value;
  }
  return { code: file.code, params };
}

function keepsCode(status: number, exception: unknown): boolean {
  if (status < 500) return true;
  return (
    status === 503 && exception instanceof CodedHttpException && KEPT_503.includes(exception.code)
  );
}

// Only the keys of the code: an item can have more keys (a value).
function fieldsOf(code: string, fields: readonly HttpFieldError[]): HttpFieldError[] | undefined {
  if (code === 'profile_invalid') return fields.map(({ path, code: c }) => ({ path, code: c }));
  if (code === 'draft_invalid') {
    return fields.map(({ path, fieldId, code: c, params }) => ({
      path,
      fieldId: fieldId ?? '',
      code: c,
      params: params ?? {},
    }));
  }
  return undefined;
}

// Only an HttpException sets the status. Nest already turns the errors of the body parser into
// an HttpException. Any other error is a fault of the server, also when it has a `status` field
// (for example from an HTTP client of another service): it gives 500 and a log line.
function statusOf(exception: unknown): number {
  return exception instanceof HttpException ? exception.getStatus() : 500;
}

@Catch()
export class SafeErrorFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();
    const requestId = typeof req.id === 'string' ? req.id : '';
    let status = statusOf(exception);
    if (status >= 500 && !keepsCode(status, exception)) {
      this.logger.error({ err: exception, requestId }, 'unhandled error');
      status = 500;
    }
    let error = status === 500 ? 'internal_error' : (CODES[status] ?? 'bad_request');
    let fields: HttpFieldError[] | undefined;
    let missingSections: string[] | undefined;
    let detail: Pick<
      ErrorBody,
      | 'state'
      | 'version'
      | 'limit'
      | 'maxEdits'
      | 'field'
      | 'draftId'
      | 'code'
      | 'params'
      | 'sections'
      | 'slots'
      | 'rules'
      | 'items'
    > = {};
    if (keepsCode(status, exception) && exception instanceof CodedHttpException) {
      error = exception.code;
      const seconds = exception.retryAfterSeconds;
      if (seconds !== undefined) res.setHeader('Retry-After', String(Math.ceil(seconds)));
      if (exception.fields !== undefined) fields = fieldsOf(error, exception.fields);
      if (error === 'profile_incomplete' && exception.missingSections !== undefined) {
        missingSections = [...exception.missingSections];
      }
      const state = exception.details?.state;
      const version = exception.details?.version;
      if (error === 'invalid_state' && state !== undefined && STATE_FORM.test(state)) {
        detail = { state };
      }
      if (
        error === 'version_in_progress' &&
        version !== undefined &&
        Number.isInteger(version) &&
        version >= 1 &&
        version <= 999999
      ) {
        detail = { version };
      }
      detail = { ...detail, ...listOf(exception) };
      const limit = exception.details?.limit;
      if (
        error === 'export_too_large' &&
        limit !== undefined &&
        Number.isInteger(limit) &&
        limit >= 1 &&
        limit <= 1_000_000
      ) {
        detail = { limit };
      }
      const maxEdits = exception.details?.maxEdits;
      if (
        error === 'edit_limit_reached' &&
        maxEdits !== undefined &&
        Number.isInteger(maxEdits) &&
        maxEdits >= 1 &&
        maxEdits <= 10
      ) {
        detail = { maxEdits };
      }
      const field = exception.details?.field;
      if (error === 'account_exists' && (field === 'mobile' || field === 'email')) {
        detail = { field };
      }
      const draftId = exception.details?.draftId;
      if (error === 'config_draft_exists' && draftId !== undefined && DRAFT_ID.test(draftId)) {
        detail = { draftId };
      }
    }
    if (error === 'file_invalid' && exception instanceof CodedHttpException && status === 422) {
      if (exception.file !== undefined) detail = fileBodyOf(exception.file) ?? {};
    }
    let body: ErrorBody = { error, ...detail, requestId };
    if (fields !== undefined) body = { error, fields, ...detail, requestId };
    else if (missingSections !== undefined) body = { error, missingSections, requestId };
    res.status(status).json(body);
  }
}
