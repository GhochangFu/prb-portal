// The settings of the API: the settings of all services (@prb/config). The API reads no OTP
// setting: the OTP routes are in the OTP service apps/otp (owner decision O1).
import { type AppConfig, loadConfig } from '@prb/config';

export type ApiConfig = AppConfig;

export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig {
  return loadConfig(env);
}
