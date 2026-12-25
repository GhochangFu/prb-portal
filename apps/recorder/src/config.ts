// The settings of the recorder: the login prb_recorder and the reserved drive codes
// (@prb/drive-config), the log level and the telemetry. A bad setting gives 1 ConfigError that
// names the variables of all, never a value (design §16).
import { ConfigError, namesOf } from '@prb/config';
import { loadRecorderSettings, type RecorderSettings } from '@prb/drive-config/recorder';
import type { LogLevel } from '@prb/http/logger';
import { loadTelemetryConfig, type TelemetryConfig } from '@prb/telemetry';

export interface RecorderConfig extends RecorderSettings {
  logLevel: LogLevel;
  // OTEL_EXPORTER_OTLP_ENDPOINT, TELEMETRY_EXPORTER, OTEL_METRIC_EXPORT_INTERVAL (R1-40).
  telemetry: TelemetryConfig;
}

const LOG_LEVELS: readonly LogLevel[] = ['fatal', 'error', 'warn', 'info', 'debug'];

function loadLogLevel(env: NodeJS.ProcessEnv): LogLevel {
  const level = LOG_LEVELS.find((name) => name === env.LOG_LEVEL);
  if (level === undefined) throw new ConfigError(['LOG_LEVEL']);
  return level;
}

export function loadRecorderConfig(env: NodeJS.ProcessEnv): RecorderConfig {
  const variables = [
    ...namesOf(() => loadRecorderSettings(env)),
    ...namesOf(() => loadLogLevel(env)),
    ...namesOf(() => loadTelemetryConfig(env)),
  ];
  if (variables.length > 0) throw new ConfigError(variables);
  return {
    ...loadRecorderSettings(env),
    logLevel: loadLogLevel(env),
    telemetry: loadTelemetryConfig(env),
  };
}
