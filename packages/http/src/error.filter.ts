// Each error response is { error, requestId } and shows no technical detail (design §16).
// profile_invalid (R1-12) also has fields: the path and the code of each field that fails.
// draft_invalid (R1-14) also has fields: the path, the field ID, the code and the params of each
// field that fails. profile_incomplete (R1-14) also has missingSections.
// A status of 500 or more gives 500 internal_error and an error log line, with 1 exception: a
// CodedHttpException with status 503 (drive_unavailable, R1-14 review) keeps its status and code
// and writes no log line. The service that throws it writes its own line.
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
  | 'profile_changed' // 409
  | 'aadhaar_invalid' // 422
  // The codes of the duplicate check (R1-08).
  | 'duplicate_not_found' // 404
  | 'duplicate_already_decided' // 409
  | 'reason_too_long' // 422: a reason of more than 1000 code points
  // The codes of the unlink (R1-50).
  | 'duplicate_not_linked' // 409: the entry has no active link
  | 'reason_code_invalid' // 422: the reason code is not in the list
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
  | 'drive_unavailable'; // 503: the database of the drive does not answer; try again later

// A field that fails: the path in the body and a fixed code. Never the value. draft_invalid
// (R1-14) also gives the field ID and the params of the code (for example the limit).
export interface HttpFieldError {
  path: string;
  code: string;
  fieldId?: string;
  params?: Readonly<Record<string, string | number>>;
}

// An HttpException with a fixed code. The filter writes this code for a status below
// 500 and for 503, and the header Retry-After (whole seconds) when retryAfterSeconds is given. The code is
// never a text of a caller. The filter writes fields only for profile_invalid and draft_invalid,
// and missingSections only for profile_incomplete.
export class CodedHttpException extends HttpException {
  readonly code: HttpErrorCode;
  readonly retryAfterSeconds: number | undefined;
  readonly fields: readonly HttpFieldError[] | undefined;
  readonly missingSections: readonly string[] | undefined;

  constructor(
    status: number,
    code: HttpErrorCode,
    options: {
      retryAfterSeconds?: number;
      fields?: readonly HttpFieldError[];
      missingSections?: readonly string[];
    } = {},
  ) {
    super(code, status);
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.fields = options.fields;
    this.missingSections = options.missingSections;
  }
}

interface ErrorBody {
  error: string;
  fields?: HttpFieldError[];
  missingSections?: string[];
  requestId: string;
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

// A coded 503: a known service that is down for a short time. The caller can try again.
function isCodedUnavailable(exception: unknown, status: number): boolean {
  return status === 503 && exception instanceof CodedHttpException;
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
    const coded = status < 500 || isCodedUnavailable(exception, status);
    if (!coded) {
      this.logger.error({ err: exception, requestId }, 'unhandled error');
      status = 500;
    }
    let error = status === 500 ? 'internal_error' : (CODES[status] ?? 'bad_request');
    let fields: HttpFieldError[] | undefined;
    let missingSections: string[] | undefined;
    if (coded && exception instanceof CodedHttpException) {
      error = exception.code;
      const seconds = exception.retryAfterSeconds;
      if (seconds !== undefined) res.setHeader('Retry-After', String(Math.ceil(seconds)));
      if (exception.fields !== undefined) fields = fieldsOf(error, exception.fields);
      if (error === 'profile_incomplete' && exception.missingSections !== undefined) {
        missingSections = [...exception.missingSections];
      }
    }
    let body: ErrorBody = { error, requestId };
    if (fields !== undefined) body = { error, fields, requestId };
    else if (missingSections !== undefined) body = { error, missingSections, requestId };
    res.status(status).json(body);
  }
}
