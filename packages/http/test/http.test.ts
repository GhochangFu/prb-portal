// The shared HTTP parts of the API and of the OTP service (lead change L7): the logger with the
// redaction, the NestJS logger bridge, the HTTP logger and the error filter (design 16).
import 'reflect-metadata';
import { createServer, type Server } from 'node:http';
import { Writable } from 'node:stream';
import { type ArgumentsHost, BadRequestException } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import type { Request } from 'express';
import {
  clientIpOf,
  CodedHttpException,
  cookieText,
  cookieValue,
  createHttpLogger,
  createLogger,
  isSafeMethod,
  LOGGER,
  originAllowed,
  PinoNestLogger,
  requestIdOf,
  SAFE_METHODS,
  SafeErrorFilter,
} from '../src/index.js';
import type { HttpErrorCode, HttpFieldError } from '../src/index.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Records each log line.
class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }

  records(): Record<string, unknown>[] {
    return this.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

interface SentAnswer {
  status?: number;
  headers: Record<string, string>;
  body?: unknown;
}

// An ArgumentsHost of 1 HTTP request with the request ID, and the answer that the filter sends.
function hostOf(requestId: string): { host: ArgumentsHost; sent: SentAnswer } {
  const sent: SentAnswer = { headers: {} };
  const res = {
    setHeader(name: string, value: string) {
      sent.headers[name] = value;
      return res;
    },
    status(code: number) {
      sent.status = code;
      return res;
    },
    json(body: unknown) {
      sent.body = body;
      return res;
    },
  };
  const http = { getRequest: () => ({ id: requestId }), getResponse: () => res };
  const host = { switchToHttp: () => http } as unknown as ArgumentsHost;
  return { host, sent };
}

let server: Server | undefined;

afterEach(async () => {
  const open = server;
  server = undefined;
  if (open !== undefined) await new Promise((resolve) => open.close(resolve));
});

describe('@prb/http', () => {
  it('TC-R1-05-79 the logger writes the base fields of the caller and hides the sensitive keys', () => {
    const logs = new LogCapture();
    const logger = createLogger({ logLevel: 'info', base: { service: 'otp' } }, logs);
    logger.info(
      { password: 'pw-1', otpCode: '482913', token: 'tok-1', slotPeriod: 'morning' },
      'test',
    );
    logger.debug({ note: 'below the level' }, 'hidden');
    const records = logs.records();
    expect(records).toHaveLength(1);
    const line = records[0] ?? {};
    expect(line.service).toBe('otp');
    expect(line.password).toBe('[Redacted]');
    expect(line.otpCode).toBe('[Redacted]');
    expect(line.token).toBe('[Redacted]');
    expect(line.slotPeriod).toBe('morning');
    expect('pid' in line || 'hostname' in line).toBe(false);
    for (const value of ['pw-1', '482913', 'tok-1']) expect(logs.lines[0]).not.toContain(value);
  });

  it('TC-R1-05-79 (base) the API gives its group as the base field', () => {
    const logs = new LogCapture();
    createLogger({ logLevel: 'info', base: { group: 'candidate' } }, logs).info(
      { nested: { apiKey: 'k-1', list: [{ aadhaar: '777766665555' }] }, at: new Date(0) },
      'test',
    );
    const line = logs.records()[0] ?? {};
    expect(line.group).toBe('candidate');
    expect(line.nested).toEqual({ apiKey: '[Redacted]', list: [{ aadhaar: '[Redacted]' }] });
    expect(line.at).toBe('1970-01-01T00:00:00.000Z');
  });

  it('TC-R1-05-79 the filter gives a coded exception its status, Retry-After and code', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const { host, sent } = hostOf('req-1');
    filter.catch(new CodedHttpException(429, 'too_many_requests', { retryAfterSeconds: 60 }), host);
    expect(sent).toEqual({
      status: 429,
      headers: { 'Retry-After': '60' },
      body: { error: 'too_many_requests', requestId: 'req-1' },
    });

    const invalid = hostOf('req-2');
    filter.catch(new CodedHttpException(422, 'otp_invalid'), invalid.host);
    expect(invalid.sent).toEqual({
      status: 422,
      headers: {},
      body: { error: 'otp_invalid', requestId: 'req-2' },
    });
    expect(logs.lines).toEqual([]);
  });

  it('R1-14 review: a coded 503 drive_unavailable keeps its status and code, with no error log', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const { host, sent } = hostOf('req-9');
    filter.catch(new CodedHttpException(503, 'drive_unavailable', { retryAfterSeconds: 30 }), host);
    expect(sent).toEqual({
      status: 503,
      headers: { 'Retry-After': '30' },
      body: { error: 'drive_unavailable', requestId: 'req-9' },
    });
    expect(logs.lines).toEqual([]);
    // Another 5xx stays 500 internal_error with an error log.
    const other = hostOf('req-10');
    filter.catch(new Error('boom'), other.host);
    expect(other.sent.status).toBe(500);
    expect(other.sent.body).toEqual({ error: 'internal_error', requestId: 'req-10' });
  });

  it('R1-12 base: profile_invalid has fields, each other error has only error and requestId', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    // An item can have more keys (for example the value): the filter copies only path and code.
    const fields = [
      { path: 'a.b', code: 'required', value: 'x' },
      { path: 'c', code: 'too_long', value: 'y' },
    ] as never;
    const invalid = hostOf('req-1');
    filter.catch(new CodedHttpException(422, 'profile_invalid', { fields }), invalid.host);
    expect(invalid.sent.status).toBe(422);
    expect(invalid.sent.body).toStrictEqual({
      error: 'profile_invalid',
      fields: [
        { path: 'a.b', code: 'required' },
        { path: 'c', code: 'too_long' },
      ],
      requestId: 'req-1',
    });
    // Each other code has no fields, also when the exception has fields.
    const codes: [number, HttpErrorCode][] = [
      [409, 'profile_changed'],
      [422, 'aadhaar_invalid'],
      [422, 'otp_invalid'],
    ];
    for (const [status, code] of codes) {
      const { host, sent } = hostOf(`req-${code}`);
      filter.catch(new CodedHttpException(status, code, { fields }), host);
      expect(sent.status).toBe(status);
      expect(sent.body).toStrictEqual({ error: code, requestId: `req-${code}` });
    }
    // profile_invalid with no fields has only error and requestId.
    const bare = hostOf('req-2');
    filter.catch(new CodedHttpException(422, 'profile_invalid'), bare.host);
    expect(bare.sent.body).toStrictEqual({ error: 'profile_invalid', requestId: 'req-2' });
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-14-30 (filter) draft_invalid has fields with path, fieldId, code and params only', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const { host, sent } = hostOf('req-1');
    filter.catch(
      new CodedHttpException(422, 'draft_invalid', {
        fields: [
          {
            path: 'values.a',
            fieldId: 'a',
            code: 'above_max',
            params: { max: 40 },
            value: 'secret',
          } as HttpFieldError,
        ],
      }),
      host,
    );
    expect(sent.status).toBe(422);
    expect(sent.body).toStrictEqual({
      error: 'draft_invalid',
      fields: [{ path: 'values.a', fieldId: 'a', code: 'above_max', params: { max: 40 } }],
      requestId: 'req-1',
    });
    // An item with no fieldId and no params gets '' and {}.
    const bare = hostOf('req-2');
    filter.catch(
      new CodedHttpException(422, 'draft_invalid', {
        fields: [{ path: 'values', code: 'too_large' }],
      }),
      bare.host,
    );
    expect(bare.sent.body).toStrictEqual({
      error: 'draft_invalid',
      fields: [{ path: 'values', fieldId: '', code: 'too_large', params: {} }],
      requestId: 'req-2',
    });
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-14-30 (filter) profile_incomplete has missingSections', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const { host, sent } = hostOf('req-1');
    filter.catch(
      new CodedHttpException(409, 'profile_incomplete', { missingSections: ['address'] }),
      host,
    );
    expect(sent.status).toBe(409);
    expect(sent.body).toStrictEqual({
      error: 'profile_incomplete',
      missingSections: ['address'],
      requestId: 'req-1',
    });
    // Another code has no missingSections, also when the exception has them.
    const other = hostOf('req-2');
    filter.catch(
      new CodedHttpException(409, 'not_eligible', { missingSections: ['address'] }),
      other.host,
    );
    expect(other.sent.body).toStrictEqual({ error: 'not_eligible', requestId: 'req-2' });
  });

  it('R1-16 P12 (filter) the list key of each submit code, and only the IDs of a safe form', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const cases: [
      number,
      HttpErrorCode,
      'sections' | 'slots' | 'rules' | 'items' | 'declarations',
      string[],
    ][] = [
      [409, 'section_incomplete', 'sections', ['education', 'Service']],
      [
        409,
        'upload_incomplete',
        'slots',
        ['signature', 'document.caste_cert', 'document.Caste_Cert'],
      ],
      [409, 'not_eligible', 'rules', ['age', 'min_service', 'F1']],
      [422, 'checklist_not_ticked', 'items', ['name', 'photo']],
      // TC-R1-16-65: the upload declarations of R1-60 that are missing or have an old text.
      [422, 'upload_declarations_missing', 'declarations', ['photo', 'signature']],
    ];
    for (const [status, code, key, ids] of cases) {
      const { host, sent } = hostOf('req-1');
      filter.catch(
        new CodedHttpException(status, code, { lists: { [key]: [...ids, 'Bad Text', ''] } }),
        host,
      );
      expect(sent.status).toBe(status);
      expect(sent.body).toStrictEqual({ error: code, [key]: ids, requestId: 'req-1' });
    }
    // Another code has no list, also when the exception has one.
    const other = hostOf('req-2');
    filter.catch(
      new CodedHttpException(409, 'drive_not_open', { lists: { sections: ['a'] } }),
      other.host,
    );
    expect(other.sent.body).toStrictEqual({ error: 'drive_not_open', requestId: 'req-2' });
    // The other submit codes have only error and requestId.
    for (const [status, code] of [
      [422, 'declaration_not_ticked'],
      [422, 'place_required'],
      [422, 'place_too_long'],
      [422, 'place_invalid'],
      [409, 'application_submitted'],
      // R1-153: the draft PDF.
      [404, 'draft_pdf_not_found'],
      [409, 'draft_pdf_not_ready'],
      [409, 'draft_pdf_not_opened'],
      [409, 'draft_pdf_not_confirmed'],
    ] as const) {
      const { host, sent } = hostOf('req-3');
      filter.catch(new CodedHttpException(status, code), host);
      expect(sent.status).toBe(status);
      expect(sent.body).toStrictEqual({ error: code, requestId: 'req-3' });
    }
  });

  it('R1-22 P15 the edit codes: fields of field_not_editable, maxEdits of edit_limit_reached', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const sentOf = (exception: CodedHttpException): unknown => {
      const { host, sent } = hostOf('req-22');
      filter.catch(exception, host);
      return sent.body;
    };
    expect(
      sentOf(
        new CodedHttpException(422, 'field_not_editable', {
          lists: { fields: ['birth_date', 'domicile_state', 'Bad Text'] },
        }),
      ),
    ).toStrictEqual({
      error: 'field_not_editable',
      fields: ['birth_date', 'domicile_state'],
      requestId: 'req-22',
    });
    expect(
      sentOf(new CodedHttpException(409, 'edit_limit_reached', { details: { maxEdits: 2 } })),
    ).toStrictEqual({ error: 'edit_limit_reached', maxEdits: 2, requestId: 'req-22' });
    for (const maxEdits of [0, 11, 1.5, Number.NaN]) {
      expect(
        sentOf(new CodedHttpException(409, 'edit_limit_reached', { details: { maxEdits } })),
        String(maxEdits),
      ).toStrictEqual({ error: 'edit_limit_reached', requestId: 'req-22' });
    }
    // maxEdits and the field list of another code are not written.
    expect(
      sentOf(
        new CodedHttpException(409, 'application_changed', {
          details: { maxEdits: 2 },
          lists: { fields: ['gender'] },
        }),
      ),
    ).toStrictEqual({ error: 'application_changed', requestId: 'req-22' });
    for (const [status, code] of [
      [404, 'application_not_found'],
      [409, 'application_not_submitted'],
      [409, 'edit_not_available'],
      [409, 'edit_window_not_open'],
      [409, 'edit_window_closed'],
      [409, 'application_held'],
      [409, 'application_cancelled'],
      [409, 'application_changed'],
      [422, 'category_change_not_allowed'],
      [422, 'no_change'],
      [409, 'fee_change_not_supported'],
      // R1-22 P16 (owner answer Q5 (b)): the account has no e-mail address for the e-mail OTP.
      [409, 'email_required'],
    ] as const) {
      expect(sentOf(new CodedHttpException(status, code)), code).toStrictEqual({
        error: code,
        requestId: 'req-22',
      });
    }
  });

  it('TC-R1-22-91 (filter) document_needed: 409 with the document IDs of a safe form only', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const sentOf = (
      exception: CodedHttpException,
    ): { status: number | undefined; body: unknown } => {
      const { host, sent } = hostOf('req-91');
      filter.catch(exception, host);
      return { status: sent.status, body: sent.body };
    };
    expect(
      sentOf(
        new CodedHttpException(409, 'document_needed', {
          lists: { documents: ['caste_cert', 'Bad Text', 'msp_cert'] },
        }),
      ),
    ).toStrictEqual({
      status: 409,
      body: {
        error: 'document_needed',
        documents: ['caste_cert', 'msp_cert'],
        requestId: 'req-91',
      },
    });
    // The document list of another code is not written.
    expect(
      sentOf(new CodedHttpException(409, 'application_changed', { lists: { documents: ['x'] } })),
    ).toStrictEqual({ status: 409, body: { error: 'application_changed', requestId: 'req-91' } });
  });

  it('TC-R1-14-30 (filter) the other new codes give only error and requestId with their status', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const fields = [{ path: 'values.a', fieldId: 'a', code: 'required' }];
    const codes: [number, HttpErrorCode][] = [
      [404, 'section_not_found'],
      [404, 'draft_not_found'],
      [409, 'drive_not_open'],
      [409, 'not_eligible'],
      [409, 'draft_changed'],
    ];
    for (const [status, code] of codes) {
      const { host, sent } = hostOf(`req-${code}`);
      filter.catch(new CodedHttpException(status, code, { fields }), host);
      expect(sent.status, code).toBe(status);
      expect(sent.body, code).toStrictEqual({ error: code, requestId: `req-${code}` });
    }
  });

  it('TC-R1-14-30 (filter) profile_invalid with fieldId and params in an item still gives only path and code', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const { host, sent } = hostOf('req-1');
    filter.catch(
      new CodedHttpException(422, 'profile_invalid', {
        fields: [{ path: 'a.b', fieldId: 'b', code: 'required', params: { max: 1 } }],
      }),
      host,
    );
    expect(sent.body).toStrictEqual({
      error: 'profile_invalid',
      fields: [{ path: 'a.b', code: 'required' }],
      requestId: 'req-1',
    });
  });

  it('TC-R1-05-79 the filter gives an Error 500 with no message or stack', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const { host, sent } = hostOf('req-3');
    filter.catch(
      Object.assign(new Error('db password p@ss'), { status: 401, password: 'SECRET-5' }),
      host,
    );
    expect(sent).toEqual({
      status: 500,
      headers: {},
      body: { error: 'internal_error', requestId: 'req-3' },
    });
    // 1 error line with the request ID. The secret field of the error is hidden.
    const records = logs.records();
    expect(records).toHaveLength(1);
    expect(records[0]?.level).toBe(50);
    expect(records[0]?.requestId).toBe('req-3');
    expect(logs.lines[0]).not.toContain('SECRET-5');
  });

  it('TC-R1-05-79 (HTTP logger) a new request ID and a log line without query or headers', async () => {
    const logs = new LogCapture();
    const httpLogger = createHttpLogger(createLogger({ logLevel: 'info', base: {} }, logs));
    const open = createServer((req, res) => {
      httpLogger(req, res);
      res.statusCode = 204;
      res.end();
    });
    server = open;
    await new Promise<void>((resolve) => open.listen(0, '127.0.0.1', resolve));
    const address = open.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    const res = await fetch(`http://127.0.0.1:${String(address.port)}/a/b?otp=482913`, {
      headers: { 'x-request-id': 'req-attack', authorization: 'Bearer tok-2' },
    });
    expect(res.status).toBe(204);
    const id = res.headers.get('x-request-id') ?? '';
    expect(id).toMatch(UUID_V4);
    const line = logs.records().find((record) => record.req !== undefined);
    expect(line?.requestId).toBe(id);
    expect(line?.req).toEqual({ method: 'GET', path: '/a/b' });
    expect(line?.res).toEqual({ statusCode: 204 });
    const text = logs.lines.join('\n');
    for (const value of ['482913', 'tok-2', 'req-attack']) expect(text).not.toContain(value);
  });

  it('TC-R1-05-79 (NestJS logger) each level of NestJS goes to pino', () => {
    const logs = new LogCapture();
    const nest = new PinoNestLogger(createLogger({ logLevel: 'debug', base: {} }, logs));
    nest.log('started', 'App');
    nest.error('failed', 'trace-1', 'App');
    nest.warn('slow', 'App');
    nest.debug('detail', 'App');
    nest.verbose('more');
    expect(logs.records().map((r) => [r.level, r.msg, r.context])).toEqual([
      [30, 'started', 'App'],
      [50, 'failed', 'App'],
      [40, 'slow', 'App'],
      [20, 'detail', 'App'],
    ]);
    expect(typeof LOGGER).toBe('symbol');
  });

  it('TC-R1-06-36 (unit) the filter writes each new code, and the cookie helpers', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const codes: [number, HttpErrorCode][] = [
      [428, 'bot_check_required'],
      [422, 'verification_invalid'],
      [422, 'registration_expired'],
      [422, 'registration_incomplete'],
      [409, 'account_exists'],
      [422, 'password_too_short'],
      [422, 'password_too_long'],
      [422, 'password_personal_data'],
      [422, 'current_password_wrong'],
      [422, 'password_same'],
      [415, 'unsupported_media_type'],
    ];
    for (const [status, code] of codes) {
      const { host, sent } = hostOf(`req-${code}`);
      filter.catch(new CodedHttpException(status, code), host);
      expect(sent).toEqual({
        status,
        headers: {},
        body: { error: code, requestId: `req-${code}` },
      });
    }
    expect(logs.lines).toEqual([]);

    const device = '__Host-prb_device';
    expect(cookieValue(`a=1; ${device}=xyz`, device)).toBe('xyz');
    expect(cookieValue(`${device}=first; ${device}=second`, device)).toBe('first');
    expect(cookieValue(`x${device}=1;${device}=2`, device)).toBe('2');
    // The name without the prefix is another cookie.
    expect(cookieValue('prb_device=1', device)).toBeUndefined();
    expect(cookieValue('a=1', device)).toBeUndefined();
    expect(cookieValue('', device)).toBeUndefined();
    expect(cookieValue(undefined, device)).toBeUndefined();

    expect(cookieText('__Host-prb_session', 't')).toBe(
      '__Host-prb_session=t; Path=/; HttpOnly; Secure; SameSite=Strict',
    );
    expect(cookieText('__Host-prb_session', '', { maxAgeSeconds: 0 })).toBe(
      '__Host-prb_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
    );
    expect(cookieText(device, 'abc', { maxAgeSeconds: 31536000 })).toBe(
      '__Host-prb_device=abc; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000',
    );
    // A value that would add an attribute is refused. The error does not hold the value.
    for (const [name, value] of [
      ['__Host-prb_session', 'x; Domain=evil.test'],
      ['__Host-prb_session', 'a b'],
      ['prb session', 'x'],
      ['', 'x'],
    ] as const) {
      expect(() => cookieText(name, value)).toThrow(/^invalid_cookie$/);
    }
    expect(() => cookieText('__Host-prb_session', 't', { maxAgeSeconds: -1 })).toThrow(
      /^invalid_cookie$/,
    );
  });

  it('TC-R1-07-27 (filter) a coded 401 gives its code', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    // The codes of the staff accounts (R1-07).
    const codes: [number, HttpErrorCode][] = [
      [401, 'second_factor_invalid'],
      [409, 'enrolment_required'],
      [409, 'enrolment_started'],
      [409, 'already_enrolled'],
      [403, 'password_change_required'],
      [409, 'staff_email_taken'],
      [409, 'no_change'],
      [409, 'self_change_refused'],
      [409, 'last_super_admin'],
      [409, 'grants_exist'],
      [409, 'grant_exists'],
      [422, 'invalid_role'],
      [422, 'reason_required'],
      [422, 'unknown_permission'],
      [422, 'scope_not_allowed'],
      [422, 'permission_not_allowed'],
      [422, 'role_takes_no_grants'],
      [422, 'unknown_drive'],
      [404, 'grant_not_found'],
      [404, 'staff_not_found'],
    ];
    for (const [status, code] of codes) {
      const { host, sent } = hostOf(`req-${code}`);
      filter.catch(new CodedHttpException(status, code), host);
      expect(sent).toEqual({
        status,
        headers: {},
        body: { error: code, requestId: `req-${code}` },
      });
    }
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-105-16 (filter) the codes of the contact change, and the field of account_exists', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const sentOf = (exception: CodedHttpException) => {
      const { host, sent } = hostOf('req-105');
      filter.catch(exception, host);
      return sent;
    };
    const codes: [number, HttpErrorCode][] = [
      [409, 'account_on_hold'],
      [409, 'account_linked'],
      [409, 'request_open'],
      [409, 'request_not_open'],
      [429, 'daily_limit_reached'],
      [503, 'notice_failed'],
    ];
    for (const [status, code] of codes) {
      // A field of another code is not written.
      const sent = sentOf(new CodedHttpException(status, code, { details: { field: 'mobile' } }));
      expect(sent.status).toBe(status);
      expect(sent.body).toStrictEqual({ error: code, requestId: 'req-105' });
    }
    expect(
      sentOf(new CodedHttpException(429, 'daily_limit_reached', { retryAfterSeconds: 1 })).headers,
    ).toEqual({ 'Retry-After': '1' });
    for (const field of ['mobile', 'email'] as const) {
      expect(
        sentOf(new CodedHttpException(409, 'account_exists', { details: { field } })).body,
      ).toStrictEqual({ error: 'account_exists', field, requestId: 'req-105' });
    }
    // Each other text is not written: it could be a value.
    const bad = { field: '9876500002' } as unknown as { field: 'mobile' };
    expect(
      sentOf(new CodedHttpException(409, 'account_exists', { details: bad })).body,
    ).toStrictEqual({ error: 'account_exists', requestId: 'req-105' });
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-05-67 (unit) clientIpOf takes req.ip only, and requestIdOf the ID of the HTTP logger', () => {
    const req = (fields: Record<string, unknown>) => fields as unknown as Request;
    expect(clientIpOf(req({ ip: '203.0.113.7' }))).toBe('203.0.113.7');
    expect(clientIpOf(req({ ip: '2001:db8::1' }))).toBe('2001:db8::1');
    for (const ip of [
      undefined,
      '',
      'fe80::1%eth0',
      "'; DROP TABLE x;--",
      '203.0.113.7, 1.1.1.1',
    ]) {
      expect(() => clientIpOf(req({ ip }))).toThrow(BadRequestException);
    }
    expect(requestIdOf(req({ id: 'req-9' }))).toBe('req-9');
    expect(requestIdOf(req({ id: 9 }))).toBeNull();
    expect(requestIdOf(req({}))).toBeNull();
  });

  it('TC-R1-06-108 (unit) the Origin rule: a safe method passes, each other method needs the portal Origin', () => {
    const portal = 'https://portal.example.test';
    expect([...SAFE_METHODS].sort()).toEqual(['GET', 'HEAD', 'OPTIONS']);
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(isSafeMethod(method)).toBe(true);
      expect(originAllowed(method, undefined, portal)).toBe(true);
      expect(originAllowed(method, 'https://evil.example', portal)).toBe(true);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'get']) {
      expect(isSafeMethod(method), method).toBe(false);
      expect(originAllowed(method, portal, portal), method).toBe(true);
      expect(originAllowed(method, undefined, portal), method).toBe(false);
      expect(originAllowed(method, 'https://evil.example', portal), method).toBe(false);
      expect(originAllowed(method, `${portal}/`, portal), method).toBe(false);
      expect(originAllowed(method, 'null', portal), method).toBe(false);
    }
  });

  it('TC-R1-29-10 (filter) invalid_state and version_in_progress show 1 detail key', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const bodyOf = (exception: CodedHttpException): unknown => {
      const { host, sent } = hostOf('req-10');
      filter.catch(exception, host);
      return sent.body;
    };
    expect(
      bodyOf(new CodedHttpException(409, 'invalid_state', { details: { state: 'published' } })),
    ).toStrictEqual({ error: 'invalid_state', state: 'published', requestId: 'req-10' });
    expect(
      bodyOf(new CodedHttpException(409, 'version_in_progress', { details: { version: 2 } })),
    ).toStrictEqual({ error: 'version_in_progress', version: 2, requestId: 'req-10' });
    // Details with another code are not written.
    expect(
      bodyOf(new CodedHttpException(409, 'version_not_newer', { details: { state: 'x' } })),
    ).toStrictEqual({ error: 'version_not_newer', requestId: 'req-10' });
    // A state that does not match ^[a-z_]{1,32}$ is not written.
    for (const state of ['a b', "x'--", '', 'A', 'a'.repeat(33)]) {
      expect(
        bodyOf(new CodedHttpException(409, 'invalid_state', { details: { state } })),
        state,
      ).toStrictEqual({ error: 'invalid_state', requestId: 'req-10' });
    }
    expect(
      bodyOf(new CodedHttpException(409, 'invalid_state', { details: { state: 'a'.repeat(32) } })),
    ).toStrictEqual({ error: 'invalid_state', state: 'a'.repeat(32), requestId: 'req-10' });
    // A version that is not an integer from 1 to 999999 is not written.
    for (const version of [0, -1, 1.5, 1000000, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        bodyOf(new CodedHttpException(409, 'version_in_progress', { details: { version } })),
        String(version),
      ).toStrictEqual({ error: 'version_in_progress', requestId: 'req-10' });
    }
    for (const version of [1, 999999]) {
      expect(
        bodyOf(new CodedHttpException(409, 'version_in_progress', { details: { version } })),
      ).toStrictEqual({ error: 'version_in_progress', version, requestId: 'req-10' });
    }
    // The other detail key of the same code is not written.
    expect(
      bodyOf(
        new CodedHttpException(409, 'invalid_state', {
          details: { state: 'published', version: 2 },
        }),
      ),
    ).toStrictEqual({ error: 'invalid_state', state: 'published', requestId: 'req-10' });
    expect(logs.lines).toEqual([]);
  });

  it('R1-28 support: the new error codes', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const sentOf = (exception: CodedHttpException): SentAnswer => {
      const { host, sent } = hostOf('req-28');
      filter.catch(exception, host);
      return sent;
    };
    expect(
      sentOf(new CodedHttpException(422, 'export_too_large', { details: { limit: 100000 } })),
    ).toStrictEqual({
      status: 422,
      headers: {},
      body: { error: 'export_too_large', limit: 100000, requestId: 'req-28' },
    });
    for (const limit of [0, 1.5, 1000001, -1, Number.NaN]) {
      expect(
        sentOf(new CodedHttpException(422, 'export_too_large', { details: { limit } })).body,
        String(limit),
      ).toStrictEqual({ error: 'export_too_large', requestId: 'req-28' });
    }
    // The limit of another code is not written.
    expect(
      sentOf(new CodedHttpException(422, 'invalid_role', { details: { limit: 5 } })).body,
    ).toStrictEqual({ error: 'invalid_role', requestId: 'req-28' });
    expect(sentOf(new CodedHttpException(503, 'audit_database_unavailable'))).toStrictEqual({
      status: 503,
      headers: {},
      body: { error: 'audit_database_unavailable', requestId: 'req-28' },
    });
    expect(sentOf(new CodedHttpException(404, 'audit_event_not_found'))).toStrictEqual({
      status: 404,
      headers: {},
      body: { error: 'audit_event_not_found', requestId: 'req-28' },
    });
    // R1-28 review fix 2: a second export of the same database while 1 runs.
    expect(
      sentOf(new CodedHttpException(429, 'audit_export_in_progress', { retryAfterSeconds: 5 })),
    ).toStrictEqual({
      status: 429,
      headers: { 'Retry-After': '5' },
      body: { error: 'audit_export_in_progress', requestId: 'req-28' },
    });
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-107-05 (codes) each code of the master data keeps its status, with no extra key', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const codes: [number, HttpErrorCode][] = [
      [404, 'master_not_found'],
      [409, 'master_duplicate'],
      [409, 'master_changed'],
      [409, 'master_in_use'],
      [409, 'master_wb_required'],
      [422, 'master_code_invalid'],
      [422, 'master_name_invalid'],
      [422, 'master_parent_unknown'],
      [422, 'master_commissionerate_unknown'],
      [422, 'master_commissionerate_inactive'],
      [503, 'masters_busy'],
    ];
    for (const [status, code] of codes) {
      const { host, sent } = hostOf('req-107');
      // The keys of other codes: the answer of a master code has none of them (no counts).
      filter.catch(
        new CodedHttpException(status, code, {
          details: { state: 'published', version: 2, limit: 5, maxEdits: 3 },
          fields: [{ path: 'code', code: 'x' }],
          missingSections: ['personal'],
          lists: { items: ['a'] },
        }),
        host,
      );
      expect(sent, code).toStrictEqual({
        status,
        headers: {},
        body: { error: code, requestId: 'req-107' },
      });
    }
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-108-15 (filter) draftId only for config_draft_exists, and only a UUID', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const draftId = '3f0c1a52-7b1e-4c55-9d0a-6a1b2c3d4e5f';
    const sentOf = (status: number, code: HttpErrorCode, id: string) => {
      const { host, sent } = hostOf('req-108');
      filter.catch(new CodedHttpException(status, code, { details: { draftId: id } }), host);
      return sent;
    };
    expect(sentOf(409, 'config_draft_exists', draftId)).toStrictEqual({
      status: 409,
      headers: {},
      body: { error: 'config_draft_exists', draftId, requestId: 'req-108' },
    });
    for (const bad of ['', 'kp_cons_2027', draftId.toUpperCase(), `${draftId}\n`, `x${draftId}`]) {
      expect(sentOf(409, 'config_draft_exists', bad).body, bad).toStrictEqual({
        error: 'config_draft_exists',
        requestId: 'req-108',
      });
    }
    const others: [number, HttpErrorCode][] = [
      [404, 'config_draft_not_found'],
      [409, 'config_draft_changed'],
      [409, 'config_draft_closed'],
      [409, 'config_draft_open_limit'],
      [409, 'drive_exists'],
      [422, 'config_draft_code_invalid'],
      [422, 'config_draft_invalid'],
      [422, 'config_draft_too_large'],
      [429, 'config_draft_day_limit'],
    ];
    for (const [status, code] of others) {
      expect(sentOf(status, code, draftId), code).toStrictEqual({
        status,
        headers: {},
        body: { error: code, requestId: 'req-108' },
      });
    }
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-108-90 (filter) config_draft_day_limit gives 429 with Retry-After', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const { host, sent } = hostOf('req-108');
    filter.catch(
      new CodedHttpException(429, 'config_draft_day_limit', { retryAfterSeconds: 3600 }),
      host,
    );
    expect(sent).toStrictEqual({
      status: 429,
      headers: { 'Retry-After': '3600' },
      body: { error: 'config_draft_day_limit', requestId: 'req-108' },
    });
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-108-72 (codes) the codes of the send of a draft have no detail key', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const codes: [number, HttpErrorCode, number?][] = [
      [403, 'approver_changed_draft'],
      [403, 'approver_took_part'],
      [409, 'config_draft_send_closed'],
      [409, 'config_draft_version_free'],
      [422, 'config_draft_not_passed'],
      [422, 'config_draft_not_acceptable'],
      [422, 'config_draft_result_unknown'],
      [429, 'config_draft_send_limit', 3600],
    ];
    for (const [status, code, retryAfterSeconds] of codes) {
      const { host, sent } = hostOf('req-108');
      // The keys of other codes: the answer has none of them.
      filter.catch(
        new CodedHttpException(status, code, {
          ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
          details: {
            state: 'sent',
            version: 2,
            limit: 20,
            draftId: '3f0c1a52-7b1e-4c55-9d0a-6a1b2c3d4e5f',
          },
          fields: [{ path: 'candidateIds', code: 'x' }],
          lists: { items: ['a'] },
        }),
        host,
      );
      expect(sent, code).toStrictEqual({
        status,
        headers: retryAfterSeconds === undefined ? {} : { 'Retry-After': '3600' },
        body: { error: code, requestId: 'req-108' },
      });
    }
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-29-24 (filter) a coded 503 keeps its code', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const coded = hostOf('req-24');
    filter.catch(new CodedHttpException(503, 'recheck_unavailable'), coded.host);
    expect(coded.sent).toEqual({
      status: 503,
      headers: {},
      body: { error: 'recheck_unavailable', requestId: 'req-24' },
    });
    expect(logs.lines).toEqual([]);

    const port = hostOf('req-25');
    filter.catch(new Error('port down'), port.host);
    expect(port.sent).toEqual({
      status: 500,
      headers: {},
      body: { error: 'internal_error', requestId: 'req-25' },
    });
    expect(logs.records().filter((line) => line.msg === 'unhandled error')).toHaveLength(1);

    // Another code with status 500 and a 503 with another code give internal_error.
    const forbidden = hostOf('req-26');
    filter.catch(new CodedHttpException(500, 'forbidden' as HttpErrorCode), forbidden.host);
    expect(forbidden.sent.status).toBe(500);
    expect(forbidden.sent.body).toStrictEqual({ error: 'internal_error', requestId: 'req-26' });
  });
  it('TC-R1-15-59 (filter) file_invalid has code and params', () => {
    const logs = new LogCapture();
    const filter = new SafeErrorFilter(createLogger({ logLevel: 'info', base: {} }, logs));
    const a = hostOf('req-30');
    filter.catch(
      new CodedHttpException(422, 'file_invalid', {
        file: {
          code: 'too_small',
          params: { minBytes: 10240, sizeBytes: 9000, secret: 'x', allowed: ['pdf', 'jpeg'] },
        },
      }),
      a.host,
    );
    expect(a.sent.status).toBe(422);
    expect(a.sent.body).toStrictEqual({
      error: 'file_invalid',
      code: 'too_small',
      params: { minBytes: 10240, sizeBytes: 9000, allowed: ['pdf', 'jpeg'] },
      requestId: 'req-30',
    });
    // A code that does not match the form is not written.
    const b = hostOf('req-31');
    filter.catch(
      new CodedHttpException(422, 'file_invalid', { file: { code: 'Bad Code!', params: {} } }),
      b.host,
    );
    expect(b.sent.body).toStrictEqual({ error: 'file_invalid', requestId: 'req-31' });
    // Another code has no code and params.
    const c = hostOf('req-32');
    filter.catch(
      new CodedHttpException(409, 'upload_expired', { file: { code: 'x', params: {} } }),
      c.host,
    );
    expect(c.sent.body).toStrictEqual({ error: 'upload_expired', requestId: 'req-32' });
    const d = hostOf('req-33');
    filter.catch(
      new CodedHttpException(429, 'too_many_uploads', { retryAfterSeconds: 20 }),
      d.host,
    );
    expect(d.sent).toStrictEqual({
      status: 429,
      headers: { 'Retry-After': '20' },
      body: { error: 'too_many_uploads', requestId: 'req-33' },
    });
    const e = hostOf('req-34');
    filter.catch(
      new CodedHttpException(503, 'storage_unavailable', { retryAfterSeconds: 30 }),
      e.host,
    );
    expect(e.sent).toStrictEqual({
      status: 503,
      headers: { 'Retry-After': '30' },
      body: { error: 'storage_unavailable', requestId: 'req-34' },
    });
    expect(logs.lines).toEqual([]);
  });

  it('TC-R1-15-59 (filter) file_invalid params keep only safe values', () => {
    const filter = new SafeErrorFilter(
      createLogger({ logLevel: 'info', base: {} }, new LogCapture()),
    );
    const a = hostOf('req-40');
    const params = {
      minBytes: Number.NaN,
      maxBytes: Number.POSITIVE_INFINITY,
      sizeBytes: -1,
      expectedBytes: 1.5,
      widthPx: 2 ** 31 + 1,
      heightPx: 138,
      expected: '<script>alert(1)</script>'.repeat(5),
      allowed: Array.from({ length: 11 }, () => 'pdf'),
    };
    filter.catch(
      new CodedHttpException(422, 'file_invalid', { file: { code: 'too_large', params } }),
      a.host,
    );
    expect(a.sent.body).toStrictEqual({
      error: 'file_invalid',
      code: 'too_large',
      params: { heightPx: 138 },
      requestId: 'req-40',
    });
    const b = hostOf('req-41');
    const good = { expected: 'image/jpeg', allowed: ['pdf', 'image/png'] };
    filter.catch(
      new CodedHttpException(422, 'file_invalid', { file: { code: 'x', params: good } }),
      b.host,
    );
    expect(b.sent.body).toStrictEqual({
      error: 'file_invalid',
      code: 'x',
      params: good,
      requestId: 'req-41',
    });
    const c = hostOf('req-42');
    filter.catch(
      new CodedHttpException(422, 'file_invalid', {
        file: { code: 'x', params: { allowed: ['ok', 'Bad Value!'] } },
      }),
      c.host,
    );
    expect(c.sent.body).toStrictEqual({
      error: 'file_invalid',
      code: 'x',
      params: {},
      requestId: 'req-42',
    });
  });
});
