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

function urlWithScheme(schemes: readonly string[]) {
  return z.string().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return schemes.includes(url.protocol) && url.hostname !== '';
  });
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
  REDIS_URL: urlWithScheme(['redis:', 'rediss:']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']),
  // A whole number from 0 to 10. The default is 0 (no proxy: X-Forwarded-For is not used).
  TRUST_PROXY_HOPS: z
    .string()
    .regex(/^[0-9]{1,2}$/)
    .refine((value) => Number(value) <= 10)
    .optional(),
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
    logLevel: s.LOG_LEVEL,
    trustProxyHops: s.TRUST_PROXY_HOPS === undefined ? 0 : Number(s.TRUST_PROXY_HOPS),
  };
}
