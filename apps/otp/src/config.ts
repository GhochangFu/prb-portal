// The settings of the OTP service apps/otp (owner decision O1): the settings of the process, the
// OTP settings of @prb/notify (item plan P1), the settings of the bot check, the URL of the
// recipient directory (R1-06) and the origin of the portal (owner review 2 I2). A bad setting gives 1 ConfigError that names the variables of all,
// never a value. The OTP service reads no other database setting, no group and no adapter setting:
// it writes Redis, adds jobs (owner decision O2) and reads the directory with the login
// prb_otp_dir. Its port comes from OTP_PORT, so that 1 .env file serves the API and the OTP
// service (lead change L10).
import { loadBotCheckConfig, type BotCheckConfig } from '@prb/bot-check';
import {
  ConfigError,
  namesOf,
  portalOriginSchema,
  requireTrustProxyHops,
  trustProxyHopsSchema,
} from '@prb/config';
import type { LogLevel } from '@prb/http';
import { loadOtpConfig, type OtpConfig } from '@prb/notify';
import { loadTelemetryConfig, type TelemetryConfig } from '@prb/telemetry';
import { z } from 'zod';

export interface OtpAppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  redisUrl: string;
  redisQueueUrl: string; // REDIS_QUEUE_URL; default REDIS_URL (design §15)
  directoryDatabaseUrl: string; // OTP_DIRECTORY_DATABASE_URL, the login prb_otp_dir
  logLevel: LogLevel;
  // The number of reverse proxies in front of the service whose X-Forwarded-For is trusted (0 to
  // 10). The OTP limits for each IP address use the address that this setting gives.
  trustProxyHops: number;
  // PORTAL_ORIGIN: each request that changes data needs this Origin (owner review 2 I2).
  portalOrigin: string;
  otp: OtpConfig;
  botCheck: BotCheckConfig;
  // OTEL_EXPORTER_OTLP_ENDPOINT, TELEMETRY_EXPORTER, OTEL_METRIC_EXPORT_INTERVAL (R1-40).
  telemetry: TelemetryConfig;
}

// The rule of REDIS_URL and REDIS_QUEUE_URL: a redis:// or rediss:// URL with a host.
function redisUrl() {
  return z.string().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return ['redis:', 'rediss:'].includes(url.protocol) && url.hostname !== '';
  });
}

// The same rules as the settings of all services (@prb/config). PORTAL_ORIGIN has the rule of the
// API (portalOriginSchema of @prb/config): https, or http in development and test, and no path, no
// query and no fragment.
function schemaOf(env: NodeJS.ProcessEnv) {
  return z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    OTP_PORT: z
      .string()
      .regex(/^[1-9][0-9]{0,4}$/)
      .transform(Number)
      .refine((port) => port <= 65535),
    REDIS_URL: redisUrl(),
    // Not set or empty: the queue uses REDIS_URL. A value of only spaces is not empty.
    REDIS_QUEUE_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      redisUrl().optional(),
    ),
    OTP_DIRECTORY_DATABASE_URL: z.string().refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return ['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname !== '';
    }),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']),
    // A whole number from 0 to 10. The default is 0, but not in production (@prb/config).
    TRUST_PROXY_HOPS: trustProxyHopsSchema(),
    PORTAL_ORIGIN: portalOriginSchema(env),
  });
}

export function loadOtpAppConfig(env: NodeJS.ProcessEnv): OtpAppConfig {
  const result = schemaOf(env).safeParse(env);
  // Only the paths of the issues: an issue can hold the received value.
  const variables = result.success
    ? []
    : [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
  variables.push(
    ...namesOf(() => {
      requireTrustProxyHops(env);
    }),
  );
  variables.push(...namesOf(() => loadOtpConfig(env)));
  variables.push(...namesOf(() => loadBotCheckConfig(env)));
  variables.push(...namesOf(() => loadTelemetryConfig(env)));
  if (!result.success || variables.length > 0) throw new ConfigError(variables);
  const s = result.data;
  return {
    nodeEnv: s.NODE_ENV,
    port: s.OTP_PORT,
    redisUrl: s.REDIS_URL,
    redisQueueUrl: s.REDIS_QUEUE_URL ?? s.REDIS_URL,
    directoryDatabaseUrl: s.OTP_DIRECTORY_DATABASE_URL,
    logLevel: s.LOG_LEVEL,
    trustProxyHops: s.TRUST_PROXY_HOPS === undefined ? 0 : Number(s.TRUST_PROXY_HOPS),
    portalOrigin: s.PORTAL_ORIGIN,
    otp: loadOtpConfig(env),
    botCheck: loadBotCheckConfig(env),
    telemetry: loadTelemetryConfig(env),
  };
}
