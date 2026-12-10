// The handle of a trace is a value of the OpenTelemetry context (planner decision P1), so a
// client span or a child span belongs to the service that made the server span or the job span.
import { context, createContextKey, trace, type Context } from '@opentelemetry/api';
import type { Telemetry } from './telemetry.js';

const TELEMETRY_KEY = createContextKey('prb.telemetry');

export function withTelemetry(ctx: Context, telemetry: Telemetry): Context {
  return ctx.setValue(TELEMETRY_KEY, telemetry);
}

export function activeTelemetry(): Telemetry | undefined {
  return context.active().getValue(TELEMETRY_KEY) as Telemetry | undefined;
}

// The trace fields of a log line: {} outside a span and with an invalid span context.
export function traceLogFields(): { trace_id?: string; span_id?: string; trace_flags?: string } {
  const span = trace.getActiveSpan();
  if (span === undefined) return {};
  const spanContext = span.spanContext();
  if (!trace.isSpanContextValid(spanContext)) return {};
  return {
    trace_id: spanContext.traceId,
    span_id: spanContext.spanId,
    trace_flags: (spanContext.traceFlags & 0xff).toString(16).padStart(2, '0'),
  };
}
