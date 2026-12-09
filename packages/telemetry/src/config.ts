// The telemetry settings (R1-40). A bad setting stops the start with 1 ConfigError that names the
// variables and never shows a value, because an endpoint can hold a password (design §16).
import { ConfigError } from '@prb/config';

export type TelemetryExporter = 'otlp' | 'console' | 'none';

export interface TelemetryConfig {
  exporter: TelemetryExporter;
  endpoint: string | null; // OTEL_EXPORTER_OTLP_ENDPOINT; null when the exporter is not otlp
  metricIntervalMs: number; // OTEL_METRIC_EXPORT_INTERVAL, 1000 to 300000, default 60000
  warnDisabled: boolean; // true: startTelemetry writes 1 warn line telemetry_disabled
}

const DEFAULT_INTERVAL_MS = 60000;

// undefined: no endpoint. null: a bad endpoint.
function parseEndpoint(value: string | undefined): string | undefined | null {
  if (value === undefined || value === '') return undefined;
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.hostname === '' || url.username !== '' || url.password !== '') return null;
  return value;
}

function parseInterval(value: string | undefined): number | null {
  if (value === undefined || value === '') return DEFAULT_INTERVAL_MS;
  if (!/^[0-9]{4,6}$/.test(value)) return null;
  const ms = Number(value);
  return ms >= 1000 && ms <= 300000 ? ms : null;
}

export function loadTelemetryConfig(env: NodeJS.ProcessEnv): TelemetryConfig {
  const bad: string[] = [];

  const endpoint = parseEndpoint(env.OTEL_EXPORTER_OTLP_ENDPOINT);
  if (endpoint === null) bad.push('OTEL_EXPORTER_OTLP_ENDPOINT');

  const consoleAllowed = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  const raw = env.TELEMETRY_EXPORTER;
  let exporter: TelemetryExporter | null;
  if (raw === undefined || raw === '') {
    exporter = typeof endpoint === 'string' ? 'otlp' : 'none';
  } else if (raw === 'otlp' || raw === 'none' || (raw === 'console' && consoleAllowed)) {
    exporter = raw;
  } else {
    exporter = null;
    bad.push('TELEMETRY_EXPORTER');
  }

  const metricIntervalMs = parseInterval(env.OTEL_METRIC_EXPORT_INTERVAL);
  if (metricIntervalMs === null) bad.push('OTEL_METRIC_EXPORT_INTERVAL');

  if (bad.length > 0 || exporter === null || metricIntervalMs === null || endpoint === null) {
    throw new ConfigError(bad);
  }

  if (exporter === 'otlp' && endpoint === undefined) {
    // otlp with no endpoint: telemetry off, and 1 warn line at the start.
    return { exporter: 'none', endpoint: null, metricIntervalMs, warnDisabled: true };
  }
  // Production with no telemetry setting at all: telemetry off, and 1 warn line (planner).
  const warnDisabled =
    exporter === 'none' && env.NODE_ENV === 'production' && (raw === undefined || raw === '');
  return {
    exporter,
    endpoint: exporter === 'otlp' ? (endpoint ?? null) : null,
    metricIntervalMs,
    warnDisabled,
  };
}
