// The worker logger: the trace fields of the active span and the same redaction as the logger of
// @prb/http (R1-40, 1 rule for all loggers).
import { createLogger } from '@prb/http/logger';
import { startTelemetry } from '@prb/telemetry';
import { describe, expect, it } from 'vitest';
import type { WorkerConfig } from '../src/config.js';
import { createWorkerLogger } from '../src/logger.js';
import { LogCapture, type LogLine } from './log-capture.js';

const M = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-worker', exporter: 'memory' },
);

const CONFIG = { logLevel: 'info' } as WorkerConfig;
const TRACE_KEYS = ['trace_id', 'span_id', 'trace_flags'];

function workerLogger() {
  const capture = new LogCapture();
  return { capture, logger: createWorkerLogger(CONFIG, capture) };
}

// The object O of TC-R1-40-28.
function objectO(): Record<string, unknown> {
  return {
    event: 'e',
    job: 'summary-copy',
    code: 'copy_failed',
    password: 'pw-1',
    newPassword: 'pw-2',
    aadhaarNumber: '234123412346',
    otp: '482913',
    mobileOtp: '482913',
    slotPeriod: 'p1',
    nested: {
      centralDatabaseUrl: 'postgres://u:db-pw-6612@h/db',
      apiKey: 'k-1',
      list: [{ secret: 's-1' }],
    },
    authorization: 'Bearer t-1',
    cookie: 'c=1',
  };
}

const TOTP_OBJECT = {
  recoveryCode: 'ABCD-EFGH-JKLM',
  recoveryCodes: ['ABCD-EFGH-JKLM', 'NPQR-STUV-WXYZ'],
  totpCode: '305721',
  totpSecret: 'JBSWY3DPEHPK3PXP',
  otpauthUri: 'otpauth://totp/PRB:a?secret=JBSWY3DPEHPK3PXP',
  totp: '305721',
  code: 'second_factor_invalid',
};

describe('createWorkerLogger', () => {
  it('TC-R1-40-21 the worker logger has the trace fields in a span and none outside', () => {
    const { capture, logger } = workerLogger();
    logger.info({ event: 'x' }, 'm');
    const S = M.tracer.startActiveSpan('t', (span) => {
      logger.info({ event: 'x' }, 'm');
      span.end();
      return span.spanContext();
    });
    logger.info({ event: 'x' }, 'm');
    const [before, inside, after] = capture.parsed() as [LogLine, LogLine, LogLine];
    expect(capture.lines).toHaveLength(3);
    expect(inside).toMatchObject({
      trace_id: S.traceId,
      span_id: S.spanId,
      trace_flags: '01',
      event: 'x',
      msg: 'm',
      service: 'worker',
    });
    expect(inside.trace_id).toMatch(/^[0-9a-f]{32}$/);
    for (const line of [before, after]) {
      expect(Object.keys(line)).toEqual(
        expect.arrayContaining(['level', 'time', 'msg', 'service']),
      );
      expect(line.service).toBe('worker');
      for (const key of TRACE_KEYS) expect(line).not.toHaveProperty(key);
    }
  });

  it('TC-R1-40-26 (worker logger) Bengali text stays byte for byte', () => {
    const { capture, logger } = workerLogger();
    const reason = 'ভুল আবেদন — দ্বিতীয় কপি মুছে ফেলা হলো';
    M.tracer.startActiveSpan('t', (span) => {
      logger.info({ event: 'note', reason }, 'নোট');
      span.end();
    });
    const [line] = capture.parsed();
    expect(Buffer.from(String(line?.reason), 'utf8').equals(Buffer.from(reason, 'utf8'))).toBe(
      true,
    );
    expect(line?.msg).toBe('নোট');
    expect(line?.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(line?.span_id).toMatch(/^[0-9a-f]{16}$/);
  });

  it('TC-R1-40-28 the worker logger redacts the sensitive keys', () => {
    const { capture, logger } = workerLogger();
    logger.error(objectO(), 'm');
    const [line] = capture.parsed() as [LogLine];
    const nested = line.nested as Record<string, unknown>;
    const list = nested.list as Record<string, unknown>[];
    for (const value of [
      line.password,
      line.newPassword,
      line.aadhaarNumber,
      line.otp,
      line.mobileOtp,
      nested.centralDatabaseUrl,
      nested.apiKey,
      list[0]?.secret,
      line.authorization,
      line.cookie,
    ]) {
      expect(value).toBe('[Redacted]');
    }
    expect(line).toMatchObject({
      event: 'e',
      job: 'summary-copy',
      code: 'copy_failed',
      slotPeriod: 'p1',
    });
    for (const value of [
      'pw-1',
      'pw-2',
      '234123412346',
      '482913',
      'db-pw-6612',
      'k-1',
      's-1',
      't-1',
    ]) {
      expect(capture.lines[0]).not.toContain(value);
    }
  });

  it('TC-R1-40-29 the 2 loggers write the same line for the same object', () => {
    let deep: Record<string, unknown> = { password: 'pw-4' };
    for (let i = 0; i < 10; i += 1) deep = { a: deep };
    const object = {
      ...objectO(),
      err: Object.assign(new Error('e'), { password: 'pw-3' }),
      deep,
    };
    const http = new LogCapture();
    createLogger({ logLevel: 'info', base: { group: 'candidate' } }, http).info(object);
    const worker = new LogCapture();
    createWorkerLogger(CONFIG, worker).info(object);
    const strip = (line: LogLine): LogLine =>
      Object.fromEntries(
        Object.entries(line).filter(
          ([key]) => !['time', 'pid', 'hostname', 'service', 'group'].includes(key),
        ),
      );
    const [h] = http.parsed() as [LogLine];
    const [w] = worker.parsed() as [LogLine];
    expect(strip(w)).toEqual(strip(h));
    for (const text of [http.text, worker.text]) {
      expect(text).not.toContain('pw-3');
      expect(text).not.toContain('pw-4');
    }
  });

  it('TC-R1-40-30 (worker logger) the keys of the recovery codes and the TOTP codes are redacted', () => {
    const { capture, logger } = workerLogger();
    logger.info(TOTP_OBJECT);
    const [line] = capture.parsed() as [LogLine];
    for (const key of [
      'recoveryCode',
      'recoveryCodes',
      'totpCode',
      'totpSecret',
      'otpauthUri',
      'totp',
    ]) {
      expect(line[key], key).toBe('[Redacted]');
    }
    expect(line.code).toBe('second_factor_invalid');
    for (const value of ['ABCD-EFGH-JKLM', 'NPQR-STUV-WXYZ', '305721', 'JBSWY3DPEHPK3PXP']) {
      expect(capture.text).not.toContain(value);
    }
  });
});
