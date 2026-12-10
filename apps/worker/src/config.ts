// The settings of the worker: the settings of all services (@prb/config), the settings of the
// audit jobs (@prb/audit), the settings of the summary jobs (@prb/summary) and the settings of the
// notifications (@prb/notify). A bad setting gives 1 ConfigError that names the variables of all
// 4, never a value. When SMS_ADAPTER and EMAIL_ADAPTER are both not set, the notification worker
// is off: `notify` is null and no other notify setting is read. Thus the audit and summary jobs
// also run where no real adapter exists yet (open point O7).
import { ConfigError, loadConfig, type AppConfig } from '@prb/config';
import { loadAuditJobsConfig, type AuditJobsConfig } from '@prb/audit';
import { loadNotifyConfig, type NotifyConfig } from '@prb/notify';
import { loadSummaryJobsConfig, type SummaryJobsConfig } from '@prb/summary';
import { loadTelemetryConfig, type TelemetryConfig } from '@prb/telemetry';

export type WorkerConfig = AppConfig & {
  audit: AuditJobsConfig;
  summary: SummaryJobsConfig;
  // Null: the notification worker is off (no adapter setting).
  notify: NotifyConfig | null;
  // OTEL_EXPORTER_OTLP_ENDPOINT, TELEMETRY_EXPORTER, OTEL_METRIC_EXPORT_INTERVAL (R1-40).
  telemetry: TelemetryConfig;
};

function variablesOf(load: () => unknown): string[] {
  try {
    load();
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.variables;
    throw error;
  }
}

// Not set, or set to the empty text.
function isUnset(value: string | undefined): boolean {
  return value === undefined || value === '';
}

// Null when both adapter settings are not set. When only 1 is set, loadNotifyConfig names the
// other. A set fake or memory adapter stays refused outside development and test.
function loadNotify(env: NodeJS.ProcessEnv): NotifyConfig | null {
  if (isUnset(env.SMS_ADAPTER) && isUnset(env.EMAIL_ADAPTER)) return null;
  return loadNotifyConfig(env);
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv): WorkerConfig {
  const variables = [
    ...variablesOf(() => loadConfig(env)),
    ...variablesOf(() => loadAuditJobsConfig(env)),
    ...variablesOf(() => loadSummaryJobsConfig(env)),
    ...variablesOf(() => loadNotify(env)),
    ...variablesOf(() => loadTelemetryConfig(env)),
  ];
  if (variables.length > 0) throw new ConfigError(variables);
  return {
    ...loadConfig(env),
    audit: loadAuditJobsConfig(env),
    summary: loadSummaryJobsConfig(env),
    notify: loadNotify(env),
    telemetry: loadTelemetryConfig(env),
  };
}
