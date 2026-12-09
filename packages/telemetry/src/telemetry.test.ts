import { Writable } from 'node:stream';
import { trace } from '@opentelemetry/api';
import { startOtlpReceiver } from '@prb/testing';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import {
  createTelemetryMemory,
  startTelemetry,
  traceLogFields,
  type TelemetryConfig,
} from './index.js';

const OFF: TelemetryConfig = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
};

function capture(): { lines: string[]; stream: Writable } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      callback();
    },
  });
  return { lines, stream };
}

describe('startTelemetry', () => {
  it('TC-R1-40-04 (start) a disabled telemetry writes 1 warn line and no URL', async () => {
    const { lines, stream } = capture();
    const logger = pino({ level: 'debug' }, stream);
    const telemetry = startTelemetry(
      { ...OFF, warnDisabled: true },
      { serviceName: 'prb-otp', logger },
    );
    expect(telemetry.enabled).toBe(false);
    expect(telemetry.memory).toBeNull();
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(line.level).toBe(40);
    expect(line.event).toBe('telemetry_disabled');
    expect(lines[0]).not.toContain('http');
    const span = telemetry.tracer.startSpan('x');
    expect(trace.isSpanContextValid(span.spanContext())).toBe(false);
    span.end();
    await telemetry.forceFlush();
    await expect(telemetry.shutdown()).resolves.toBeUndefined();
  });

  it('TC-R1-40-04 (start, no warn) the exporter none with warnDisabled false writes no line', async () => {
    const { lines, stream } = capture();
    const telemetry = startTelemetry(OFF, {
      serviceName: 'prb-otp',
      logger: pino({}, stream),
    });
    expect(lines).toEqual([]);
    await telemetry.shutdown();
  });

  it('TC-R1-40-94 (export) the exporter otlp sends to <endpoint>/v1/traces and /v1/metrics', async () => {
    const receiver = await startOtlpReceiver();
    try {
      const telemetry = startTelemetry(
        {
          exporter: 'otlp',
          endpoint: `${receiver.url}/`,
          metricIntervalMs: 1000,
          warnDisabled: false,
        },
        { serviceName: 'prb-api-admin' },
      );
      expect(telemetry.enabled).toBe(true);
      telemetry.tracer.startSpan('one').end();
      telemetry.meter.createHistogram('prb.test.duration', { unit: 's' }).record(0.5);
      await telemetry.shutdown();
      const traces = receiver.requests.filter((r) => r.path === '/v1/traces');
      const metrics = receiver.requests.filter((r) => r.path === '/v1/metrics');
      expect(traces).toHaveLength(1);
      expect(metrics.length).toBeGreaterThanOrEqual(1);
      expect(
        receiver.requests.every((r) => r.path === '/v1/traces' || r.path === '/v1/metrics'),
      ).toBe(true);
      const body = JSON.stringify(traces[0]?.body);
      expect(body).toContain('"key":"service.name","value":{"stringValue":"prb-api-admin"}');
      expect(JSON.stringify(metrics.map((m) => m.body))).toContain('prb.test.duration');
    } finally {
      await receiver.stop();
    }
  });

  it('TC-R1-40-94 (2 handles) 2 handles with 1 memory keep their own service.name', async () => {
    const memory = createTelemetryMemory();
    const otp = startTelemetry(OFF, { serviceName: 'prb-otp', exporter: 'memory', memory });
    const worker = startTelemetry(OFF, { serviceName: 'prb-worker', exporter: 'memory', memory });
    expect(otp.memory).toBe(memory);
    otp.tracer.startSpan('a').end();
    worker.tracer.startSpan('b').end();
    otp.meter.createHistogram('h', { unit: 's' }).record(1, { k: 'v' });
    worker.meter.createHistogram('h', { unit: 's' }).record(2);
    worker.meter.createHistogram('h', { unit: 's' }).record(4);
    const byName = Object.fromEntries(
      memory.spans.map((s) => [s.name, s.resource.attributes['service.name']]),
    );
    expect(byName).toEqual({ a: 'prb-otp', b: 'prb-worker' });
    const points = await memory.points();
    expect(points).toEqual(
      expect.arrayContaining([
        { service: 'prb-otp', metric: 'h', attributes: { k: 'v' }, count: 1, sum: 1 },
        { service: 'prb-worker', metric: 'h', attributes: {}, count: 2, sum: 6 },
      ]),
    );
    memory.clear();
    expect(memory.spans).toEqual([]);
    await otp.shutdown();
    await worker.shutdown();
  });

  it('TC-R1-40-94 (down) shutdown with no collector ends in 6 s or less and does not reject', async () => {
    const telemetry = startTelemetry(
      {
        exporter: 'otlp',
        endpoint: 'http://127.0.0.1:1',
        metricIntervalMs: 1000,
        warnDisabled: false,
      },
      { serviceName: 'prb-otp' },
    );
    telemetry.tracer.startSpan('one').end();
    telemetry.meter.createHistogram('prb.test.duration').record(1);
    const started = performance.now();
    await expect(telemetry.shutdown()).resolves.toBeUndefined();
    expect(performance.now() - started).toBeLessThanOrEqual(6000);
  }, 10_000);

  it('TC-R1-40-19 (fields) traceLogFields gives the 3 fields in a span and {} outside', () => {
    const telemetry = startTelemetry(OFF, { serviceName: 'prb-otp', exporter: 'memory' });
    expect(traceLogFields()).toEqual({});
    telemetry.tracer.startActiveSpan('s', (span) => {
      const { traceId, spanId } = span.spanContext();
      expect(traceLogFields()).toEqual({ trace_id: traceId, span_id: spanId, trace_flags: '01' });
      span.end();
    });
    expect(traceLogFields()).toEqual({});
  });
});

describe('the console exporter', () => {
  it('TC-R1-40-17 (unit) the console exporter writes 1 JSON line for each span to the standard error', async () => {
    const written: string[] = [];
    const stdout: string[] = [];
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      written.push(String(chunk));
      return true;
    });
    const outSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      stdout.push(String(chunk));
      return true;
    });
    try {
      const telemetry = startTelemetry(
        { exporter: 'console', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
        { serviceName: 'prb-otp' },
      );
      const span = telemetry.tracer.startSpan('GET /health', {
        attributes: { 'http.route': '/health' },
      });
      span.end();
      await telemetry.shutdown();
      const lines = written.join('').split('\n').filter(Boolean);
      expect(lines).toHaveLength(1);
      const line = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
      expect(line).toMatchObject({
        name: 'GET /health',
        traceId: span.spanContext().traceId,
        spanId: span.spanContext().spanId,
        attributes: { 'http.route': '/health' },
        resource: { 'service.name': 'prb-otp' },
      });
      expect(stdout).toEqual([]);
    } finally {
      errSpy.mockRestore();
      outSpy.mockRestore();
    }
  });
});
