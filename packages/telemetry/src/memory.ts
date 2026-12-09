// The memory exporter of the tests: the ended spans and the metric points of each handle that
// uses the memory. 1 memory can serve many handles (1 test process with 4 services).
import {
  AggregationTemporality,
  DataPointType,
  MetricReader,
  type MetricData,
} from '@opentelemetry/sdk-metrics';
import type { ReadableSpan, SpanProcessor } from '@opentelemetry/sdk-trace';

export interface MemoryPoint {
  service: string; // service.name of the resource
  metric: string; // for example http.server.request.duration
  attributes: Record<string, unknown>;
  count: number;
  sum: number;
}

export interface TelemetryMemory {
  readonly spans: ReadableSpan[]; // the ended spans of each handle that uses this memory
  points(): Promise<MemoryPoint[]>; // forceFlush of each handle, then all data points
  clear(): void;
}

// A metric reader that only collects when the memory asks. Delta temporality: each collect gives
// the values since the last collect, and the memory adds them up.
export class MemoryMetricReader extends MetricReader {
  constructor() {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.DELTA });
  }

  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }

  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
}

interface MemorySource {
  service: string;
  reader: MemoryMetricReader;
  flush(): Promise<void>;
}

interface MemoryState {
  sources: MemorySource[];
  points: Map<string, MemoryPoint>;
  discard: Promise<void>;
}

const STATE = new WeakMap<TelemetryMemory, MemoryState>();

function pointsOf(service: string, metric: MetricData): MemoryPoint[] {
  return metric.dataPoints.map((point) => {
    const value = point.value as unknown;
    const histogram = metric.dataPointType === DataPointType.HISTOGRAM;
    const h = value as { count: number; sum?: number };
    return {
      service,
      metric: metric.descriptor.name,
      attributes: { ...point.attributes },
      count: histogram ? h.count : 1,
      sum: histogram ? (h.sum ?? 0) : Number(value),
    };
  });
}

async function collect(source: MemorySource): Promise<MemoryPoint[]> {
  await source.flush();
  const { resourceMetrics } = await source.reader.collect();
  return resourceMetrics.scopeMetrics.flatMap((scope) =>
    scope.metrics.flatMap((metric) => pointsOf(source.service, metric)),
  );
}

function keyOf(point: MemoryPoint): string {
  const attributes = Object.entries(point.attributes).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([point.service, point.metric, attributes]);
}

export function createTelemetryMemory(): TelemetryMemory {
  const spans: ReadableSpan[] = [];
  const state: MemoryState = { sources: [], points: new Map(), discard: Promise.resolve() };
  const collectAll = async (): Promise<MemoryPoint[]> =>
    (await Promise.all(state.sources.map(collect))).flat();
  const memory: TelemetryMemory = {
    spans,
    async points() {
      await state.discard;
      for (const point of await collectAll()) {
        const key = keyOf(point);
        const known = state.points.get(key);
        if (known === undefined) state.points.set(key, { ...point });
        else {
          known.count += point.count;
          known.sum += point.sum;
        }
      }
      return [...state.points.values()].filter((point) => point.count > 0);
    },
    clear() {
      spans.length = 0;
      state.points.clear();
      // The values recorded before clear() are collected now and dropped.
      const previous = state.discard;
      state.discard = previous.then(collectAll).then(
        () => undefined,
        () => undefined,
      );
    },
  };
  STATE.set(memory, state);
  return memory;
}

// The span processor and the metric reader of 1 handle that uses the memory.
export function attachMemory(
  memory: TelemetryMemory,
  service: string,
  flush: () => Promise<void>,
): { processor: SpanProcessor; reader: MemoryMetricReader } {
  const state = STATE.get(memory);
  if (state === undefined) throw new TypeError('not a memory of createTelemetryMemory()');
  const reader = new MemoryMetricReader();
  state.sources.push({ service, reader, flush });
  const processor: SpanProcessor = {
    onStart(): void {
      // Only ended spans are kept.
    },
    onEnd(span: ReadableSpan): void {
      memory.spans.push(span);
    },
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
  return { processor, reader };
}
