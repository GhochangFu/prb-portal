// The telemetry handle of 1 service (planner decision P1). There is no global tracer provider,
// no global meter provider and no global propagator: each service has its own resource
// (service.name), so 4 services can run in 1 test process. Only the context manager
// (AsyncLocalStorage) is global. No auto-instrumentation: all spans are explicit.
import { context, metrics, trace, type Meter, type Tracer } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
  type IMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  SimpleSpanProcessor,
  TracerProvider,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace';
import { createBullmqTelemetry, type BullmqOptions, type BullmqTelemetry } from './bullmq.js';
import type { TelemetryConfig } from './config.js';
import { StderrSpanExporter } from './stderr-exporter.js';
import { attachMemory, createTelemetryMemory, type TelemetryMemory } from './memory.js';

const SHUTDOWN_LIMIT_MS = 5000;
const EXPORT_TIMEOUT_MS = 5000;

export interface TelemetryLogger {
  warn(fields: object, message: string): void;
}

export interface StartTelemetryOptions {
  serviceName: 'prb-api-candidate' | 'prb-api-admin' | 'prb-otp' | 'prb-worker' | 'prb-recorder';
  logger?: TelemetryLogger;
  exporter?: 'memory'; // test option: it replaces config.exporter
  memory?: TelemetryMemory; // test option: 1 memory for many handles; default a new memory
}

export interface Telemetry {
  readonly enabled: boolean; // false with the exporter none
  readonly serviceName: string;
  readonly tracer: Tracer; // a no-op tracer when not enabled
  readonly meter: Meter; // a no-op meter when not enabled
  readonly memory: TelemetryMemory | null;
  // The value for the option `telemetry` of a BullMQ Queue or Worker. undefined when not enabled.
  bullmq(options?: BullmqOptions): BullmqTelemetry | undefined;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>; // 5 s at most; never rejects
}

// The handles that run now, in the order of their start. The first one sets the global context
// manager; the shutdown of the last one removes it.
const running: Telemetry[] = [];

export function firstTelemetry(): Telemetry | undefined {
  return running[0];
}

function join(endpoint: string, path: string): string {
  return `${endpoint.replace(/\/+$/, '')}/${path}`;
}

async function settle(work: Promise<unknown>, limitMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, limitMs);
    timer.unref();
  });
  try {
    await Promise.race([work.then(ignore, ignore), limit]);
  } finally {
    clearTimeout(timer);
  }
}

function ignore(): void {
  // A collector that is down or slow does not stop the service.
}

function register(handle: Telemetry): void {
  if (running.length === 0) {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  }
  running.push(handle);
}

function unregister(handle: Telemetry): void {
  const index = running.indexOf(handle);
  if (index === -1) return;
  running.splice(index, 1);
  if (running.length === 0) context.disable();
}

export function startTelemetry(config: TelemetryConfig, options: StartTelemetryOptions): Telemetry {
  const exporter = options.exporter ?? config.exporter;
  if (exporter === 'none') {
    if (config.warnDisabled) {
      options.logger?.warn({ event: 'telemetry_disabled' }, 'telemetry disabled: no OTLP endpoint');
    }
    const handle: Telemetry = {
      enabled: false,
      serviceName: options.serviceName,
      // No global provider is set: these are the no-op objects of the API.
      tracer: trace.getTracer('prb'),
      meter: metrics.getMeter('prb'),
      memory: null,
      bullmq: () => undefined,
      forceFlush: () => Promise.resolve(),
      shutdown: () => Promise.resolve(),
    };
    return handle;
  }

  const resource = resourceFromAttributes({ 'service.name': options.serviceName });
  let processor: SpanProcessor;
  const readers: IMetricReader[] = [];
  let memory: TelemetryMemory | null = null;
  // The providers are made below; the memory calls flush only after the start.
  let flush: () => Promise<void> = () => Promise.resolve();

  if (exporter === 'otlp') {
    const endpoint = config.endpoint ?? '';
    processor = new BatchSpanProcessor({
      exporter: new OTLPTraceExporter({
        url: join(endpoint, 'v1/traces'),
        timeoutMillis: EXPORT_TIMEOUT_MS,
      }),
    });
    readers.push(
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          url: join(endpoint, 'v1/metrics'),
          timeoutMillis: EXPORT_TIMEOUT_MS,
        }),
        exportIntervalMillis: config.metricIntervalMs,
        exportTimeoutMillis: Math.min(EXPORT_TIMEOUT_MS, config.metricIntervalMs),
      }),
    );
  } else if (exporter === 'console') {
    processor = new SimpleSpanProcessor({ exporter: new StderrSpanExporter() });
  } else {
    memory = options.memory ?? createTelemetryMemory();
    const attached = attachMemory(memory, options.serviceName, () => flush());
    processor = attached.processor;
    readers.push(attached.reader);
  }

  const tracerProvider = new TracerProvider({
    resource,
    sampler: new AlwaysOnSampler(),
    spanProcessors: [processor],
  });
  const meterProvider = new MeterProvider({ resource, readers });
  flush = async () => {
    await tracerProvider.forceFlush();
  };

  let stopped: Promise<void> | undefined;
  const handle: Telemetry = {
    enabled: true,
    serviceName: options.serviceName,
    tracer: tracerProvider.getTracer('prb'),
    meter: meterProvider.getMeter('prb'),
    memory,
    bullmq: (bullmqOptions) => createBullmqTelemetry(handle, bullmqOptions),
    async forceFlush() {
      await settle(
        Promise.all([tracerProvider.forceFlush(), meterProvider.forceFlush()]),
        SHUTDOWN_LIMIT_MS,
      );
    },
    shutdown() {
      stopped ??= settle(
        Promise.all([tracerProvider.shutdown(), meterProvider.shutdown()]),
        SHUTDOWN_LIMIT_MS,
      ).finally(() => {
        unregister(handle);
      });
      return stopped;
    },
  };
  register(handle);
  return handle;
}
