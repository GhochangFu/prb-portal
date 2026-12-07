// The settings of the API: the settings of all services (@prb/config) and, for the candidate
// group, the OTP settings of @prb/notify (item plan P1). A bad setting gives 1 ConfigError that
// names the variables of both, never a value. The admin group has no OTP route: it does not read
// the OTP keys.
import { type AppConfig, ConfigError, loadConfig } from '@prb/config';
import { loadOtpConfig, type OtpConfig } from '@prb/notify';

export type ApiConfig = AppConfig & { otp?: OtpConfig };

function variablesOf(load: () => unknown): string[] {
  try {
    load();
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.variables;
    throw error;
  }
}

export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const candidate = env.API_GROUP === 'candidate';
  const variables = [
    ...variablesOf(() => loadConfig(env)),
    ...(candidate ? variablesOf(() => loadOtpConfig(env)) : []),
  ];
  if (variables.length > 0) throw new ConfigError(variables);
  const config = loadConfig(env);
  return candidate ? { ...config, otp: loadOtpConfig(env) } : config;
}
