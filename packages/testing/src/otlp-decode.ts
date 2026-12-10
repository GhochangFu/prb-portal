// The spans and the metric points of the OTLP JSON bodies that the fake OTLP receiver keeps
// (R1-40). Only the fields that the telemetry tests read.
import type { OtlpRequest } from './otlp-receiver.js';

export interface OtlpSpan {
  service: string; // the resource attribute service.name
  traceId: string;
  spanId: string;
  parentSpanId: string; // '' for a root span
  name: string;
  kind: number; // OTLP: 2 SERVER, 3 CLIENT, 4 PRODUCER, 5 CONSUMER
  attributes: Record<string, unknown>;
}

export interface OtlpPoint {
  service: string;
  metric: string;
  attributes: Record<string, unknown>;
}

interface KeyValue {
  key: string;
  value?: Record<string, unknown>;
}

function valueOf(value: Record<string, unknown> | undefined): unknown {
  if (value === undefined) return undefined;
  for (const key of ['stringValue', 'boolValue', 'doubleValue']) {
    if (key in value) return value[key];
  }
  if ('intValue' in value) return Number(value.intValue);
  return value;
}

function attributesOf(list: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const kv of (Array.isArray(list) ? list : []) as KeyValue[]) out[kv.key] = valueOf(kv.value);
  return out;
}

function serviceOf(resource: unknown): string {
  const attributes = attributesOf((resource as { attributes?: unknown } | undefined)?.attributes);
  const name = attributes['service.name'];
  return typeof name === 'string' ? name : '';
}

type Body = Record<string, unknown[] | undefined>;

export function otlpSpans(requests: readonly OtlpRequest[]): OtlpSpan[] {
  const out: OtlpSpan[] = [];
  for (const request of requests) {
    if (request.path !== '/v1/traces') continue;
    for (const rs of (request.body as Body).resourceSpans ?? []) {
      const r = rs as { resource?: unknown; scopeSpans?: { spans?: Record<string, unknown>[] }[] };
      const service = serviceOf(r.resource);
      for (const scope of r.scopeSpans ?? []) {
        for (const span of scope.spans ?? []) {
          out.push({
            service,
            traceId: String(span.traceId),
            spanId: String(span.spanId),
            parentSpanId: typeof span.parentSpanId === 'string' ? span.parentSpanId : '',
            name: String(span.name),
            kind: Number(span.kind),
            attributes: attributesOf(span.attributes),
          });
        }
      }
    }
  }
  return out;
}

export function otlpPoints(requests: readonly OtlpRequest[]): OtlpPoint[] {
  const out: OtlpPoint[] = [];
  for (const request of requests) {
    if (request.path !== '/v1/metrics') continue;
    for (const rm of (request.body as Body).resourceMetrics ?? []) {
      const r = rm as {
        resource?: unknown;
        scopeMetrics?: { metrics?: Record<string, unknown>[] }[];
      };
      const service = serviceOf(r.resource);
      for (const scope of r.scopeMetrics ?? []) {
        for (const metric of scope.metrics ?? []) {
          for (const kind of ['histogram', 'sum', 'gauge']) {
            const data = metric[kind] as { dataPoints?: { attributes?: unknown }[] } | undefined;
            for (const point of data?.dataPoints ?? []) {
              out.push({
                service,
                metric: String(metric.name),
                attributes: attributesOf(point.attributes),
              });
            }
          }
        }
      }
    }
  }
  return out;
}
