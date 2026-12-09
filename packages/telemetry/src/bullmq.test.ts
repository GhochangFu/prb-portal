// The tests call the adapter as trace() of bullmq/dist/esm/utils/index.js does: no Redis.
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  trace,
  type Context,
} from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { beforeEach, describe, expect, it } from 'vitest';
import { startTelemetry, type BullmqTelemetry, type TelemetryMemory } from './index.js';

const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;
const M = startTelemetry(OFF, { serviceName: 'prb-worker', exporter: 'memory' });
const memory = M.memory as TelemetryMemory;
const adapter = M.bullmq() as BullmqTelemetry;

beforeEach(() => {
  memory.clear();
});

function text(span: ReadableSpan): string {
  return JSON.stringify([span.name, span.attributes, span.events, span.links, span.status]);
}

const ATTRIBUTES = {
  'bullmq.queue.name': 'notification',
  'bullmq.queue.operation': 'process',
  'bullmq.job.name': 'send',
  'bullmq.job.id': 'j1',
  'bullmq.job.result': '{"x":"482913"}',
  'bullmq.worker.id': 'w',
  'bullmq.job.attempts.made': 1,
};

describe('the BullMQ adapter', () => {
  it('TC-R1-40-91 (kinds) only PRODUCER and CONSUMER spans are recorded', () => {
    for (const kind of [0, 1, 2]) adapter.tracer.startSpan('getNextJob q', { kind }).end();
    expect(memory.spans).toEqual([]);
    adapter.tracer.startSpan('add q.x', { kind: 3 }).end();
    adapter.tracer.startSpan('process q', { kind: 4 }).end();
    expect(memory.spans.map((s) => s.kind)).toEqual([SpanKind.PRODUCER, SpanKind.CONSUMER]);
  });

  it('TC-R1-40-91 (attributes) the span keeps only the attributes of the fixed list', () => {
    const span = adapter.tracer.startSpan('process notification', { kind: 4 });
    span.setAttributes(ATTRIBUTES);
    span.setAttribute('bullmq.worker.options', '{"block":true}');
    span.setAttribute('bullmq.job.name', 'send');
    span.addEvent('job failed', { 'bullmq.job.failed.reason': 'secret-text-7' });
    span.end();
    const [ended] = memory.spans;
    expect(ended?.attributes).toEqual({
      'messaging.system': 'bullmq',
      'messaging.destination.name': 'notification',
      'messaging.operation.name': 'process',
      'prb.job.name': 'send',
      'bullmq.job.id': 'j1',
      'bullmq.job.attempts.made': 1,
    });
    expect(ended?.events).toEqual([]);
    expect(ended?.name).toBe('process notification');
    expect(text(ended as ReadableSpan)).not.toContain('482913');
    expect(text(ended as ReadableSpan)).not.toContain('secret-text-7');
  });

  it('TC-R1-40-91 (name) the PRODUCER span name has the queue and not the job name', () => {
    const span = adapter.tracer.startSpan('add notification.x-9876543210', { kind: 3 });
    span.setAttributes({
      'bullmq.queue.name': 'notification',
      'bullmq.queue.operation': 'add',
      'bullmq.job.name': 'x-9876543210',
    });
    span.end();
    const adapterOther = M.bullmq({ jobNames: ['send'] }) as BullmqTelemetry;
    const other = adapterOther.tracer.startSpan('add notification.x-9876543210', { kind: 3 });
    other.setAttributes({ 'bullmq.queue.name': 'notification', 'bullmq.job.name': 'x-9876543210' });
    other.end();
    expect(memory.spans.map((s) => s.name)).toEqual(['add notification', 'add notification']);
    expect(memory.spans[1]?.attributes['prb.job.name']).toBe('other');
  });

  it('TC-R1-40-91 (status) recordException gives ERROR and only the error name', () => {
    const failed = adapter.tracer.startSpan('process notification', { kind: 4 });
    failed.recordException(Object.assign(new Error('pw-in-message'), { name: 'NotifyError' }));
    failed.recordException('pw-in-message 2');
    failed.end();
    const ok = adapter.tracer.startSpan('process notification', { kind: 4 });
    ok.end();
    const [f, o] = memory.spans;
    expect(f?.status).toEqual({ code: 2 });
    expect(f?.events.map((e) => [e.name, e.attributes])).toEqual([
      ['exception', { 'exception.type': 'NotifyError' }],
    ]);
    expect(text(f as ReadableSpan)).not.toContain('pw-in-message');
    expect(o?.status.code).toBe(1);
    const stringError = adapter.tracer.startSpan('process q', { kind: 4 });
    stringError.recordException('pw-in-message 3');
    stringError.end();
    expect(memory.spans[2]?.events[0]?.attributes).toEqual({ 'exception.type': 'Error' });
  });

  it('TC-R1-40-91 (metadata) the context text is the traceparent, and a bad text gives a root context', () => {
    const cm = adapter.contextManager;
    const producer = adapter.tracer.startSpan('add q.x', { kind: 3 });
    const ctx = producer.setSpanOnContext(cm.active()) as Context;
    const q = trace.getSpan(ctx)?.spanContext();
    expect(cm.getMetadata(ctx)).toBe(`00-${q?.traceId}-${q?.spanId}-01`);
    producer.end();
    expect(cm.getMetadata(ROOT_CONTEXT)).toBe('');
    const internal = adapter.tracer.startSpan('getNextJob q', { kind: 0 });
    const internalCtx = internal.setSpanOnContext(ctx) as Context;
    // The INTERNAL span keeps the active span (for the log lines) and gives no context text.
    expect(trace.getSpan(internalCtx)?.spanContext().spanId).toBe(q?.spanId);
    expect(cm.getMetadata(internalCtx)).toBe('');
    // A PRODUCER span inside the INTERNAL context gives a context text again.
    const inner = adapter.tracer.startSpan('add q.y', { kind: 3 }, internalCtx);
    expect(cm.getMetadata(inner.setSpanOnContext(internalCtx) as Context)).not.toBe('');
    inner.end();

    const baggage = propagation.setBaggage(
      ROOT_CONTEXT,
      propagation.createBaggage({ mobile: { value: '9876543210' } }),
    );
    for (const m of [
      'not-a-traceparent',
      '00-00000000000000000000000000000000-0000000000000000-01',
      'a'.repeat(10000),
      `{"traceparent":"00-${q?.traceId}-${q?.spanId}-01"}`,
    ]) {
      const parsed = cm.fromMetadata(baggage, m) as Context;
      expect(trace.getSpan(parsed)).toBeUndefined();
      expect(propagation.getBaggage(parsed)).toBeUndefined();
    }
    const good = cm.fromMetadata(baggage, `00-${q?.traceId}-${q?.spanId}-01`) as Context;
    expect(trace.getSpan(good)?.spanContext()).toEqual({
      traceId: q?.traceId,
      spanId: q?.spanId,
      traceFlags: 1,
      isRemote: true,
    });
    expect(propagation.getBaggage(good)).toBeUndefined();
    expect(cm.root?.()).toBe(ROOT_CONTEXT);
    expect(cm.with(good, () => trace.getActiveSpan()?.spanContext().spanId)).toBe(q?.spanId);
  });

  it('TC-R1-40-91 (consumer root) a CONSUMER span with no parent context is a root span', () => {
    M.tracer.startActiveSpan('outer', (outer) => {
      adapter.tracer.startSpan('process q', { kind: 4 }).end();
      const producer = adapter.tracer.startSpan('add q.x', { kind: 3 });
      producer.end();
      outer.end();
      const consumer = memory.spans.find((s) => s.kind === SpanKind.CONSUMER);
      expect(consumer?.parentSpanContext).toBeUndefined();
      expect(consumer?.spanContext().traceId).not.toBe(outer.spanContext().traceId);
      const p = memory.spans.find((s) => s.kind === SpanKind.PRODUCER);
      expect(p?.parentSpanContext?.spanId).toBe(outer.spanContext().spanId);
    });
    // With a parent context: the CONSUMER span is a child of the remote span.
    const parent = adapter.contextManager.fromMetadata(
      context.active(),
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    );
    adapter.tracer.startSpan('process q', { kind: 4 }, parent).end();
    const child = memory.spans.at(-1);
    expect(child?.parentSpanContext?.spanId).toBe('00f067aa0ba902b7');
    expect(child?.spanContext().traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
  });

  it('TC-R1-40-91 (metric) the end of a CONSUMER span records prb.worker.job.duration', async () => {
    const run = (a: BullmqTelemetry, name: string, fail: boolean) => {
      const span = a.tracer.startSpan('process q', { kind: 4 });
      span.setAttributes({ 'bullmq.queue.name': 'notification', 'bullmq.job.name': name });
      if (fail) span.recordException(new Error('x'));
      span.end();
    };
    run(adapter, 'send', false);
    run(adapter, 'send', true);
    run(M.bullmq({ jobNames: ['send'] }) as BullmqTelemetry, 'x-9876543210', false);
    // A PRODUCER span records no job metric.
    adapter.tracer.startSpan('add q.x', { kind: 3 }).end();
    const points = (await memory.points()).filter((p) => p.metric === 'prb.worker.job.duration');
    expect(points.map((p) => [p.attributes, p.count])).toEqual(
      expect.arrayContaining([
        [{ 'prb.queue': 'notification', 'prb.job.name': 'send', 'prb.job.result': 'completed' }, 1],
        [{ 'prb.queue': 'notification', 'prb.job.name': 'send', 'prb.job.result': 'failed' }, 1],
        [
          { 'prb.queue': 'notification', 'prb.job.name': 'other', 'prb.job.result': 'completed' },
          1,
        ],
      ]),
    );
    expect(points).toHaveLength(3);
    for (const p of points) {
      expect(Object.keys(p.attributes).sort()).toEqual([
        'prb.job.name',
        'prb.job.result',
        'prb.queue',
      ]);
      expect(p.sum).toBeGreaterThanOrEqual(0);
    }
  });

  it('TC-R1-40-91 (off) a handle that is not enabled gives undefined', () => {
    const off = startTelemetry(OFF, { serviceName: 'prb-worker' });
    expect(off.bullmq()).toBeUndefined();
    expect(off.bullmq({ jobNames: ['send'] })).toBeUndefined();
  });
});
