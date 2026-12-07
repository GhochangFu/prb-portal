// The shared HTTP parts of the API and of the OTP service (lead change L7): the logger with the
// redaction, the NestJS logger bridge, the HTTP logger and the error filter (design 16).
import 'reflect-metadata';
import { createServer, type Server } from 'node:http';
import { Writable } from 'node:stream';
import type { ArgumentsHost } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CodedHttpException,
  createHttpLogger,
  createLogger,
  LOGGER,
  PinoNestLogger,
  SafeErrorFilter,
} from '../src/index.js';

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
});
