// @prb/telemetry: the OpenTelemetry settings, the handle of each service, the trace carrier and
// the log fields (R1-40, design §17.1).
//
// The real export names of the installed packages (read in their .d.ts files, R1-40 plan, "Facts
// that the planner did not check"):
// - @opentelemetry/sdk-trace 3.1.1: TracerProvider (not BasicTracerProvider of 2.x; options
//   resource, spanProcessors, sampler), BatchSpanProcessor and SimpleSpanProcessor (constructor
//   with 1 options object { exporter }, not the exporter), InMemorySpanExporter, AlwaysOnSampler,
//   the types ReadableSpan (parentSpanContext, not parentSpanId) and SpanExporter.
// - @opentelemetry/sdk-metrics 3.1.1: MeterProvider (options resource, readers),
//   PeriodicExportingMetricReader ({ exporter, exportIntervalMillis }), InMemoryMetricExporter,
//   MetricReader (abstract, collect()).
// - @opentelemetry/resources 3.1.1: resourceFromAttributes.
// - @opentelemetry/context-async-hooks 3.1.1: AsyncLocalStorageContextManager.
// - @opentelemetry/exporter-trace-otlp-http and exporter-metrics-otlp-http 0.301.2: OTLPTraceExporter
//   and OTLPMetricExporter, options url and timeoutMillis; Content-Type application/json. They
//   also read OTEL_EXPORTER_OTLP_HEADERS, _TIMEOUT, _COMPRESSION and the certificate variables
//   themselves (open question 2); an explicit url replaces OTEL_EXPORTER_OTLP_ENDPOINT.
export type { BullmqOptions, BullmqSpan, BullmqTelemetry } from './bullmq.js';
export { kyselyTraceLog, traceRedis } from './clients.js';
export type { KyselyLogEvent, RedisCommandLike } from './clients.js';
export { loadTelemetryConfig } from './config.js';
export type { TelemetryConfig, TelemetryExporter } from './config.js';
export { activeTelemetry, traceLogFields, withTelemetry } from './context.js';
export { injectTraceCarrier, withSpan, withTraceCarrier } from './carrier.js';
export { createTelemetryMemory } from './memory.js';
export type { MemoryPoint, TelemetryMemory } from './memory.js';
export { stopOnSignals } from './stop.js';
export type { Closable, StopDeps } from './stop.js';
export { startTelemetry } from './telemetry.js';
export type { StartTelemetryOptions, Telemetry, TelemetryLogger } from './telemetry.js';
