// The logger of @prb/http with the trace fields of the active span (R1-40, design §17.1), and
// the keys of the recovery codes and of the TOTP codes.
import { Writable } from 'node:stream';
import { startTelemetry } from '@prb/telemetry';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/logger.js';

const M = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-otp', exporter: 'memory' },
);

class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }

  parsed(): Record<string, unknown>[] {
    return this.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

function otpLogger() {
  const capture = new LogCapture();
  return { capture, logger: createLogger({ logLevel: 'info', base: { service: 'otp' } }, capture) };
}

const TRACE_KEYS = ['trace_id', 'span_id', 'trace_flags'];

describe('createLogger with telemetry', () => {
  it('TC-R1-40-19 a line in an active span has trace_id, span_id and trace_flags', () => {
    const { capture, logger } = otpLogger();
    const S = M.tracer.startActiveSpan('t', (span) => {
      logger.info({ event: 'x' }, 'm');
      span.end();
      return span.spanContext();
    });
    const [line] = capture.parsed();
    expect(capture.lines).toHaveLength(1);
    expect(line?.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(line?.trace_id).toBe(S.traceId);
    expect(line?.span_id).toMatch(/^[0-9a-f]{16}$/);
    expect(line?.span_id).toBe(S.spanId);
    expect(line?.trace_flags).toBe('01');
    expect(line).toMatchObject({ event: 'x', msg: 'm', service: 'otp' });
  });

  it('TC-R1-40-20 a line outside a span has no trace field and is valid JSON', () => {
    const { capture, logger } = otpLogger();
    logger.info({ event: 'x' }, 'm');
    M.tracer.startActiveSpan('t', (span) => {
      span.end();
    });
    logger.info({ event: 'x' }, 'm');
    const lines = capture.parsed();
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(Object.keys(line)).toEqual(
        expect.arrayContaining(['level', 'time', 'msg', 'service']),
      );
      for (const key of TRACE_KEYS) expect(line).not.toHaveProperty(key);
    }
  });

  it('TC-R1-40-26 (http logger) Bengali text stays byte for byte', () => {
    const { capture, logger } = otpLogger();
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

  it('TC-R1-40-30 (http logger) the keys of the recovery codes and the TOTP codes are redacted', () => {
    const { capture, logger } = otpLogger();
    logger.info({
      recoveryCode: 'ABCD-EFGH-JKLM',
      recoveryCodes: ['ABCD-EFGH-JKLM', 'NPQR-STUV-WXYZ'],
      totpCode: '305721',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/PRB:a?secret=JBSWY3DPEHPK3PXP',
      totp: '305721',
      code: 'second_factor_invalid',
    });
    const [line] = capture.parsed();
    for (const key of [
      'recoveryCode',
      'recoveryCodes',
      'totpCode',
      'totpSecret',
      'otpauthUri',
      'totp',
    ]) {
      expect(line?.[key], key).toBe('[Redacted]');
    }
    expect(line?.code).toBe('second_factor_invalid');
    for (const value of ['ABCD-EFGH-JKLM', 'NPQR-STUV-WXYZ', '305721', 'JBSWY3DPEHPK3PXP']) {
      expect(capture.lines[0]).not.toContain(value);
    }
  });
});
