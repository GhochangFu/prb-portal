// The BullMQ telemetry adapter (planner decisions P3 and P4). It has the shape of the interface
// Telemetry of bullmq/dist/esm/interfaces/telemetry.d.ts, with no import of bullmq.
// - Only PRODUCER and CONSUMER spans are recorded; the INTERNAL spans of BullMQ (getNextJob,
//   complete, ...) are not.
// - The span attributes come from a fixed list. BullMQ also sets bullmq.job.result (the JSON of
//   the job result) and the event attribute bullmq.job.failed.reason (the error message): both
//   are dropped. A failed job gives the status ERROR and 1 event exception with only the error
//   name (open point O7).
// - The context text of a job is the plain traceparent text. A bad text gives a root context. No
//   baggage goes in or out (TC-R1-40-35, TC-R1-40-40).
// - The end of a CONSUMER span records the job metric prb.worker.job.duration.
import {
  context,
  createContextKey,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Histogram,
  type Span,
} from '@opentelemetry/api';
import { withTelemetry } from './context.js';
import type { Telemetry } from './telemetry.js';
import { formatTraceparent, parseTraceparent } from './traceparent.js';

export interface BullmqSpan {
  setSpanOnContext(ctx: Context): Context;
  setAttribute(key: string, value: unknown): void;
  setAttributes(attributes: Record<string, unknown>): void;
  addEvent(name: string, attributes?: Record<string, unknown>): void;
  recordException(exception: unknown, time?: unknown): void;
  end(): void;
}

// Structural copy of the Telemetry interface of BullMQ 6.7.10.
export interface BullmqTelemetry {
  tracer: {
    startSpan(name: string, options?: { kind: number }, context?: Context): BullmqSpan;
  };
  contextManager: {
    with<A extends (...args: never[]) => unknown>(context: Context, fn: A): ReturnType<A>;
    active(): Context;
    root(): Context;
    getMetadata(context: Context): string;
    fromMetadata(activeContext: Context, metadata: string): Context;
  };
}

export interface BullmqOptions {
  // The job names of the worker. Another job name is `other` in the span and in the metric.
  jobNames?: readonly string[];
}

// Set by an INTERNAL span: its context gives no context text.
const NO_PROPAGATION_KEY = createContextKey('prb.bullmq.no-propagation');

const NOOP_SPAN: BullmqSpan = {
  setSpanOnContext: (ctx) => ctx.setValue(NO_PROPAGATION_KEY, true),
  setAttribute: ignore,
  setAttributes: ignore,
  addEvent: ignore,
  recordException: ignore,
  end: ignore,
};

function ignore(): void {
  // An INTERNAL span of BullMQ is not recorded.
}

function errorName(exception: unknown): string {
  if (typeof exception === 'object' && exception !== null && 'name' in exception) {
    const name = exception.name;
    if (typeof name === 'string' && name !== '') return name;
  }
  return 'Error';
}

class JobSpan implements BullmqSpan {
  private failed = false;
  private queue: string | undefined;
  private operation: string;
  private jobName: string | undefined;
  private readonly started = performance.now();

  constructor(
    private readonly span: Span,
    private readonly kind: SpanKind,
    name: string,
    private readonly telemetry: Telemetry,
    private readonly duration: Histogram,
    private readonly jobNames: ReadonlySet<string> | undefined,
  ) {
    // The name of BullMQ can hold the job name ("add <queue>.<job>"): the span name is
    // "<operation> <queue>".
    this.operation = name.split(' ')[0] ?? '';
  }

  setSpanOnContext(ctx: Context): Context {
    return withTelemetry(trace.setSpan(ctx, this.span), this.telemetry).deleteValue(
      NO_PROPAGATION_KEY,
    );
  }

  setAttribute(key: string, value: unknown): void {
    this.setAttributes({ [key]: value });
  }

  setAttributes(attributes: Record<string, unknown>): void {
    const kept: Attributes = {};
    for (const [key, value] of Object.entries(attributes)) {
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      switch (key) {
        case 'bullmq.queue.name':
          this.queue = String(value);
          kept['messaging.destination.name'] = this.queue;
          break;
        case 'bullmq.queue.operation':
          this.operation = String(value);
          kept['messaging.operation.name'] = this.operation;
          break;
        case 'bullmq.job.name':
          this.jobName = this.knownJobName(String(value));
          kept['prb.job.name'] = this.jobName;
          break;
        case 'bullmq.job.id':
        case 'bullmq.job.attempts.made':
          kept[key] = value;
          break;
        default:
        // Each other key is dropped (planner decision P4).
      }
    }
    this.span.setAttributes(kept);
    if (this.queue !== undefined) this.span.updateName(`${this.operation} ${this.queue}`);
  }

  addEvent(): void {
    // No event of BullMQ: its events hold the job result and the error message.
  }

  recordException(exception: unknown): void {
    if (this.failed) return;
    this.failed = true;
    this.span.setStatus({ code: SpanStatusCode.ERROR });
    this.span.addEvent('exception', { 'exception.type': errorName(exception) });
  }

  end(): void {
    if (this.kind === SpanKind.CONSUMER) {
      if (!this.failed) this.span.setStatus({ code: SpanStatusCode.OK });
      this.duration.record((performance.now() - this.started) / 1000, {
        'prb.queue': this.queue ?? 'other',
        'prb.job.name': this.jobName ?? 'other',
        'prb.job.result': this.failed ? 'failed' : 'completed',
      });
    }
    this.span.end();
  }

  private knownJobName(name: string): string {
    if (this.jobNames === undefined || this.jobNames.has(name)) return name;
    return 'other';
  }
}

export function createBullmqTelemetry(
  telemetry: Telemetry,
  options: BullmqOptions = {},
): BullmqTelemetry {
  const duration = telemetry.meter.createHistogram('prb.worker.job.duration', { unit: 's' });
  const jobNames = options.jobNames === undefined ? undefined : new Set(options.jobNames);
  return {
    tracer: {
      startSpan(name, spanOptions, parent) {
        const kind = spanOptions?.kind;
        if (kind !== SpanKind.PRODUCER && kind !== SpanKind.CONSUMER) return NOOP_SPAN;
        const attributes = { 'messaging.system': 'bullmq' };
        const operation = name.split(' ')[0] ?? '';
        // A CONSUMER span with no parent context is a root span: the job has no trace context.
        const span =
          kind === SpanKind.CONSUMER && parent === undefined
            ? telemetry.tracer.startSpan(operation, { kind, attributes, root: true })
            : telemetry.tracer.startSpan(
                operation,
                { kind, attributes },
                parent ?? context.active(),
              );
        return new JobSpan(span, kind, name, telemetry, duration, jobNames);
      },
    },
    contextManager: {
      with<A extends (...args: never[]) => unknown>(ctx: Context, fn: A): ReturnType<A> {
        return context.with(ctx, fn as unknown as () => ReturnType<A>);
      },
      active: () => context.active(),
      root: () => ROOT_CONTEXT,
      getMetadata(ctx) {
        if (ctx.getValue(NO_PROPAGATION_KEY) === true) return '';
        const spanContext = trace.getSpanContext(ctx);
        if (spanContext === undefined || !trace.isSpanContextValid(spanContext)) return '';
        return formatTraceparent(spanContext);
      },
      fromMetadata(_active, metadata) {
        // ROOT_CONTEXT: no baggage of the worker or of the writer goes in. Never JSON.parse.
        const parsed = parseTraceparent(metadata);
        return parsed === undefined ? ROOT_CONTEXT : trace.setSpanContext(ROOT_CONTEXT, parsed);
      },
    },
  };
}
