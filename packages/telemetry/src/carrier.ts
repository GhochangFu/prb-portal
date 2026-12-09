// The trace carrier: the plain traceparent text of the active span, for a place that a job reads
// later (for example an outbox row). The content of a carrier is data, not a trusted input
// (legacy problem 1): a bad carrier gives a new root span, and no baggage goes in or out.
import {
  context,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Span,
} from '@opentelemetry/api';
import { activeTelemetry, withTelemetry } from './context.js';
import { firstTelemetry, type Telemetry } from './telemetry.js';
import { formatTraceparent, parseTraceparent } from './traceparent.js';

// { traceparent } of the active span, or {}. Never tracestate, never baggage.
export function injectTraceCarrier(): { traceparent?: string } {
  const spanContext = trace.getActiveSpan()?.spanContext();
  if (spanContext === undefined || !trace.isSpanContextValid(spanContext)) return {};
  return { traceparent: formatTraceparent(spanContext) };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

// Runs fn in the span, with the span and the handle in the context. The status is ERROR (with no
// message, open point O7) when fn throws; the span ends in each case.
async function runInSpan<T>(
  span: Span,
  parent: Context,
  telemetry: Telemetry,
  fn: () => T | Promise<T>,
): Promise<T> {
  try {
    return await context.with(withTelemetry(trace.setSpan(parent, span), telemetry), fn);
  } catch (error) {
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw error;
  } finally {
    span.end();
  }
}

// Runs fn in a new span `name`. A valid carrier gives the parent. A bad carrier gives a root span.
// The handle: the 4th parameter, else the handle of the active context, else the first handle
// that the process started. With no handle: fn runs with no span.
export async function withTraceCarrier<T>(
  carrier: unknown,
  name: string,
  fn: () => T | Promise<T>,
  telemetry?: Telemetry,
): Promise<T> {
  const handle = telemetry ?? activeTelemetry() ?? firstTelemetry();
  if (handle === undefined) return fn();
  const parentSpan = isPlainObject(carrier) ? parseTraceparent(carrier.traceparent) : undefined;
  // ROOT_CONTEXT: no baggage of the caller goes into the new span.
  const parent =
    parentSpan === undefined ? ROOT_CONTEXT : trace.setSpanContext(ROOT_CONTEXT, parentSpan);
  const span = handle.tracer.startSpan(name, { root: parentSpan === undefined }, parent);
  return runInSpan(span, parent, handle, fn);
}

// A child span of the active span, with the handle of the active context. No handle: fn(undefined).
export async function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span | undefined) => Promise<T>,
): Promise<T> {
  const handle = activeTelemetry();
  if (handle === undefined) return fn(undefined);
  const parent = context.active();
  const span = handle.tracer.startSpan(name, { attributes }, parent);
  return runInSpan(span, parent, handle, () => fn(span));
}
