// The settings of the worker: the settings of all services (@prb/config) and the settings of the
// audit jobs (@prb/audit). A bad setting gives 1 ConfigError that names the variables of both,
// never a value.
import { ConfigError, loadConfig, type AppConfig } from '@prb/config';
import { loadAuditJobsConfig, type AuditJobsConfig } from '@prb/audit';

export type WorkerConfig = AppConfig & { audit: AuditJobsConfig };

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
  ];
  if (variables.length > 0) throw new ConfigError(variables);
  return { ...loadConfig(env), audit: loadAuditJobsConfig(env) };
}
