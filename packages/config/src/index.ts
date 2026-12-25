// Typed and validated settings for all services. A bad setting stops the start, and the error
// names the variables but never shows a value, because a value can hold a password (design §16).
import { z } from 'zod';

export type ApiGroup = 'candidate' | 'admin';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  apiGroup: ApiGroup;
  port: number;
  centralDatabaseUrl: string;
  redisUrl: string;
  redisQueueUrl: string; // REDIS_QUEUE_URL; not set or empty: the value of REDIS_URL (design §15)
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug';
  // The number of reverse proxies in front of the API whose X-Forwarded-For is trusted (0 to 10).
  trustProxyHops: number;
}

export class ConfigError extends Error {
  readonly variables: string[];

  constructor(variables: string[]) {
    super(`Invalid or missing settings: ${variables.join(', ')}`);
    this.name = 'ConfigError';
    this.variables = variables;
  }
}

// The names of the bad variables of a loader, or an empty list. Another error goes to the caller.
export function namesOf(load: () => unknown): string[] {
  try {
    load();
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.variables;
    throw error;
  }
}

// True for a key of .env.example (R1-35): each one starts with 'fake-' or with the standard base64 of
// that text. The keys are in the repository, so a service that is not a development or test
// environment must not start with one. A missing or other NODE_ENV counts as production.
export function isExampleSecret(env: NodeJS.ProcessEnv, value: string | undefined): boolean {
  if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') return false;
  return value !== undefined && (value.startsWith('fake-') || value.startsWith('ZmFrZS'));
}

// The rule of PORTAL_ORIGIN for the 2 groups of the API and the OTP service (owner review 2 I2; 1 copy, item gate
// run 4 G6), and of the 2 addresses of the file store (R1-35): an origin with no path, no query and no fragment; https, or http when NODE_ENV is
// development or test.
export function portalOriginSchema(env: NodeJS.ProcessEnv) {
  const httpAllowed = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  return z.string().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    if (url.origin !== value) return false;
    return url.protocol === 'https:' || (url.protocol === 'http:' && httpAllowed);
  });
}

function urlWithScheme(schemes: readonly string[]) {
  return z.string().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return schemes.includes(url.protocol) && url.hostname !== '';
  });
}

// The rule of REDIS_URL and REDIS_QUEUE_URL: a redis:// or rediss:// (TLS) URL with a host.
export function redisUrlSchema() {
  return urlWithScheme(['redis:', 'rediss:']);
}

// The rule of TRUST_PROXY_HOPS: a whole number from 0 to 10. Not set: 0 (no proxy:
// X-Forwarded-For is not used), but only outside production (see requireTrustProxyHops).
export function trustProxyHopsSchema() {
  return z
    .string()
    .regex(/^[0-9]{1,2}$/)
    .refine((value) => Number(value) <= 10)
    .optional();
}

// TRUST_PROXY_HOPS has no default when NODE_ENV is production (R1-46 owner review, 2026-12-16).
// Behind a CDN or a load balancer (design §16.1) the default 0 makes the address of the proxy the
// client address of each request: the limits of 1 IP address (the login limit, the OTP limit) then
// stop all clients, and the audit log keeps the address of the proxy. A service that reads the
// client address calls this and does not start: ConfigError with the name only.
export function requireTrustProxyHops(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production' && env.TRUST_PROXY_HOPS === undefined) {
    throw new ConfigError(['TRUST_PROXY_HOPS']);
  }
}

// TRUST_PROXY_HOPS alone, with the rule of trustProxyHopsSchema and of requireTrustProxyHops: for a
// service that reads no other setting of loadConfig (the console). Throws ConfigError with the name.
export function loadTrustProxyHops(env: NodeJS.ProcessEnv): number {
  requireTrustProxyHops(env);
  const result = trustProxyHopsSchema().safeParse(env.TRUST_PROXY_HOPS);
  if (!result.success) throw new ConfigError(['TRUST_PROXY_HOPS']);
  return result.data === undefined ? 0 : Number(result.data);
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  API_GROUP: z.enum(['candidate', 'admin']),
  PORT: z
    .string()
    .regex(/^[1-9][0-9]{0,4}$/)
    .transform(Number)
    .refine((port) => port <= 65535),
  CENTRAL_DATABASE_URL: urlWithScheme(['postgres:', 'postgresql:']),
  REDIS_URL: redisUrlSchema(),
  // Not set or empty: the queues use REDIS_URL. A value of only spaces is not empty.
  REDIS_QUEUE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    redisUrlSchema().optional(),
  ),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']),
  TRUST_PROXY_HOPS: trustProxyHopsSchema(),
});

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only the paths of the issues: an issue can hold the received value.
    const variables = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new ConfigError(variables);
  }
  const s = result.data;
  return {
    nodeEnv: s.NODE_ENV,
    apiGroup: s.API_GROUP,
    port: s.PORT,
    centralDatabaseUrl: s.CENTRAL_DATABASE_URL,
    redisUrl: s.REDIS_URL,
    redisQueueUrl: s.REDIS_QUEUE_URL ?? s.REDIS_URL,
    logLevel: s.LOG_LEVEL,
    trustProxyHops: s.TRUST_PROXY_HOPS === undefined ? 0 : Number(s.TRUST_PROXY_HOPS),
  };
}
