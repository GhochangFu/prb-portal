import { context, propagation, trace, type Span } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeTelemetry,
  injectTraceCarrier,
  startTelemetry,
  withSpan,
  withTraceCarrier,
  type TelemetryMemory,
} from './index.js';

const M = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-worker', exporter: 'memory' },
);
const memory = M.memory as TelemetryMemory;

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const PARENT = '00f067aa0ba902b7';

beforeEach(() => {
  memory.clear();
});

function inSpan<T>(fn: (span: Span) => T): T {
  return M.tracer.startActiveSpan('S', (span) => {
    try {
      return fn(span);
    } finally {
      span.end();
    }
  });
}

function spanText(span: ReadableSpan): string {
  return JSON.stringify([span.attributes, span.events, span.links, span.resource.attributes]);
}

describe('the trace carrier', () => {
  it('TC-R1-40-41 the carrier of an active span is its traceparent', () => {
    inSpan((span) => {
      const { traceId, spanId } = span.spanContext();
      const carrier = injectTraceCarrier();
      expect(carrier).toEqual({ traceparent: `00-${traceId}-${spanId}-01` });
      expect(Object.keys(carrier)).toEqual(['traceparent']);
      expect(Buffer.byteLength(JSON.stringify(carrier))).toBeLessThanOrEqual(200);
    });
  });

  it('TC-R1-40-42 no active span gives an empty carrier', () => {
    expect(injectTraceCarrier()).toEqual({});
  });

  it('TC-R1-40-43 a carrier continues the trace', async () => {
    const { carrier, traceId, spanId } = inSpan((span) => ({
      carrier: injectTraceCarrier(),
      ...span.spanContext(),
    }));
    let active: Span | undefined;
    const result = await withTraceCarrier(
      JSON.parse(JSON.stringify(carrier)),
      'summary.copy.batch',
      () => {
        active = trace.getActiveSpan();
        expect(activeTelemetry()).toBe(M);
        return 42;
      },
    );
    expect(result).toBe(42);
    expect(active?.spanContext().traceId).toBe(traceId);
    const ended = memory.spans.find((s) => s.name === 'summary.copy.batch');
    expect(ended).toBeDefined();
    expect(ended?.spanContext().spanId).toBe(active?.spanContext().spanId);
    expect(ended?.spanContext().traceId).toBe(traceId);
    expect(ended?.parentSpanContext?.spanId).toBe(spanId);
    expect(ended?.ended).toBe(true);
  });

  it('TC-R1-40-44 an error of fn goes to the caller and the span has the status ERROR', async () => {
    const carrier = inSpan(() => injectTraceCarrier());
    const E1 = new Error('copy_failed');
    await expect(
      withTraceCarrier(carrier, 'summary.copy.batch', () => {
        throw E1;
      }),
    ).rejects.toBe(E1);
    const ended = memory.spans.find((s) => s.name === 'summary.copy.batch');
    expect(ended?.status.code).toBe(2);
    expect(ended?.status.message).toBeUndefined();
    expect(ended?.ended).toBe(true);
    expect(JSON.stringify(ended?.events)).not.toContain('copy_failed');
  });

  it('TC-R1-40-45 a bad carrier gives a new root span and never baggage', async () => {
    const bad: unknown[] = [
      null,
      undefined,
      {},
      `00-${TRACE}-${PARENT}-01`,
      { traceparent: 42 },
      { traceparent: 'xyz' },
      { traceparent: `00-00000000000000000000000000000000-${PARENT}-01` },
      { traceparent: `00-${TRACE}-0000000000000000-01` },
      { traceparent: `ff-${TRACE}-${PARENT}-01` },
      { traceparent: 'a'.repeat(1000) },
    ];
    const last = {
      traceparent: `00-${TRACE}-${PARENT}-01`,
      baggage: 'name=রহিম শেখ,mobile=9876543210',
    };
    // The caller has baggage and an active span: neither goes into the new span.
    const callerBaggage = propagation.createBaggage({ mobile: { value: '9876543210' } });
    const callerContext = propagation.setBaggage(context.active(), callerBaggage);
    const baggageInFn: unknown[] = [];
    await context.with(callerContext, () =>
      inSpan(async () => {
        for (const carrier of [...bad, last]) {
          await withTraceCarrier(carrier, 'x', () => {
            baggageInFn.push(propagation.getActiveBaggage());
          });
        }
      }),
    );
    const spans = memory.spans.filter((s) => s.name === 'x');
    expect(spans).toHaveLength(11);
    for (const span of spans.slice(0, 10)) {
      expect(span.parentSpanContext).toBeUndefined();
      expect(span.spanContext().traceId).not.toBe(TRACE);
      expect(trace.isSpanContextValid(span.spanContext())).toBe(true);
    }
    const lastSpan = spans[10];
    expect(lastSpan?.spanContext().traceId).toBe(TRACE);
    expect(lastSpan?.parentSpanContext?.spanId).toBe(PARENT);
    expect(baggageInFn).toEqual(new Array(11).fill(undefined));
    for (const span of spans) {
      expect(spanText(span)).not.toContain('রহিম শেখ');
      expect(spanText(span)).not.toContain('9876543210');
    }
  });

  it('TC-R1-40-43 (handle) withTraceCarrier uses the given handle, else the handle of the context', async () => {
    const other = startTelemetry(
      { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
      { serviceName: 'prb-otp', exporter: 'memory', memory },
    );
    await withTraceCarrier({}, 'given', () => undefined, other);
    await withTraceCarrier(
      {},
      'outer',
      () => withTraceCarrier({}, 'inner', () => undefined),
      other,
    );
    const service = (name: string) =>
      memory.spans.find((s) => s.name === name)?.resource.attributes['service.name'];
    expect(service('given')).toBe('prb-otp');
    expect(service('inner')).toBe('prb-otp');
    await other.shutdown();
  });

  it('TC-R1-40-44 (withSpan) a child span of the active span with the handle of the context', async () => {
    // No handle in the context: fn runs with no span.
    await expect(withSpan('none', {}, (span) => Promise.resolve(span))).resolves.toBeUndefined();
    const E2 = new Error('drive_failed');
    await withTraceCarrier({}, 'job', async () => {
      const parent = trace.getActiveSpan()?.spanContext();
      await withSpan('child', { 'prb.drive': 'drive_a' }, async (span) => {
        expect(span).toBeDefined();
        span?.setAttribute('prb.summary.processed', 3);
        return Promise.resolve();
      });
      await expect(withSpan('fails', {}, () => Promise.reject(E2))).rejects.toBe(E2);
      const child = memory.spans.find((s) => s.name === 'child');
      expect(child?.parentSpanContext?.spanId).toBe(parent?.spanId);
      expect(child?.attributes).toEqual({ 'prb.drive': 'drive_a', 'prb.summary.processed': 3 });
    });
    const failed = memory.spans.find((s) => s.name === 'fails');
    expect(failed?.status.code).toBe(2);
    expect(failed?.ended).toBe(true);
  });
});
