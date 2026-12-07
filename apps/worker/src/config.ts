// The settings of the worker: the settings of all services (@prb/config), the settings of the
// audit jobs (@prb/audit) and the settings of the summary jobs (@prb/summary). A bad setting gives
// 1 ConfigError that names the variables of all 3, never a value.
import { ConfigError, loadConfig, type AppConfig } from '@prb/config';
import { loadAuditJobsConfig, type AuditJobsConfig } from '@prb/audit';
import { loadSummaryJobsConfig, type SummaryJobsConfig } from '@prb/summary';

export type WorkerConfig = AppConfig & { audit: AuditJobsConfig; summary: SummaryJobsConfig };

function variablesOf(load: () => unknown): string[] {
  try {
    load();
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.variables;
    throw error;
  }
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv): WorkerConfig {
  const variables = [
    ...variablesOf(() => loadConfig(env)),
    ...variablesOf(() => loadAuditJobsConfig(env)),
    ...variablesOf(() => loadSummaryJobsConfig(env)),
  ];
  if (variables.length > 0) throw new ConfigError(variables);
  return {
    ...loadConfig(env),
    audit: loadAuditJobsConfig(env),
    summary: loadSummaryJobsConfig(env),
  };
}
