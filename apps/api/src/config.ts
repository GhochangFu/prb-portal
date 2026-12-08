// The settings of the API: the settings of all services (@prb/config) and, for the group
// candidate, the settings of the candidate accounts (R1-06): the session, the login limits, the
// Argon2 cost, the portal origin, the OTP settings (owner answer Q1) and the bot check. The admin
// group reads none of them. A bad setting gives 1 ConfigError that names the variables, never a
// value: a value can be a key.
import type { Argon2Params } from '@prb/accounts';
import { loadBotCheckConfig, type BotCheckConfig } from '@prb/bot-check';
import { type AppConfig, ConfigError, loadConfig } from '@prb/config';
import { loadOtpConfig, type OtpConfig } from '@prb/notify';
import { z } from 'zod';

export interface CandidateConfig {
  otp: OtpConfig;
  botCheck: BotCheckConfig;
  sessionHmacKey: string; // SESSION_HMAC_KEY, 32 characters or more
  sessionIdleSeconds: number; // 300 to 7200, default 1800
  sessionAbsoluteSeconds: number; // 3600 to 86400, default 28800
  loginMaxFailures: number; // 3 to 10, default 5
  loginLockSeconds: number; // 60 to 3600, default 900
  loginFailureWindowSeconds: number; // 60 to 86400, default 900
  registrationDraftTtlSeconds: number; // 600 to 3600, default 1800
  // The bounds are inside the bounds of the verify of @prb/accounts (memory 8 to 1048576 KiB, time
  // 1 to 10, parallelism 1 to 16).
  argon2: Argon2Params;
  portalOrigin: string; // PORTAL_ORIGIN
}

// candidate is null in the admin group.
export type ApiConfig = AppConfig & { candidate: CandidateConfig | null };

// A whole number from min to max (at most 7 digits). No value gives the default.
function wholeNumber(min: number, max: number, fallback: number) {
  return z
    .string()
    .regex(/^[0-9]{1,7}$/)
    .refine((value) => Number(value) >= min && Number(value) <= max)
    .optional()
    .transform((value) => (value === undefined ? fallback : Number(value)));
}

// The settings of the candidate group, in the order of their names in a ConfigError.
function candidateSchema(env: NodeJS.ProcessEnv) {
  // https, or http in development and test. An origin has no path, no query and no fragment.
  const httpAllowed = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  return z.object({
    SESSION_HMAC_KEY: z.string().min(32),
    SESSION_IDLE_SECONDS: wholeNumber(300, 7200, 1800),
    SESSION_ABSOLUTE_SECONDS: wholeNumber(3600, 86400, 28800),
    LOGIN_MAX_FAILURES: wholeNumber(3, 10, 5),
    LOGIN_LOCK_SECONDS: wholeNumber(60, 3600, 900),
    LOGIN_FAILURE_WINDOW_SECONDS: wholeNumber(60, 86400, 900),
    REGISTRATION_DRAFT_TTL_SECONDS: wholeNumber(600, 3600, 1800),
    ARGON2_MEMORY_KIB: wholeNumber(19456, 1048576, 19456),
    ARGON2_TIME_COST: wholeNumber(2, 10, 2),
    ARGON2_PARALLELISM: wholeNumber(1, 8, 1),
    PORTAL_ORIGIN: z.string().refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      if (url.origin !== value) return false;
      return url.protocol === 'https:' || (url.protocol === 'http:' && httpAllowed);
    }),
  });
}

// The names of the bad variables of a loader, or an empty list.
function namesOf(load: () => unknown): string[] {
  try {
    load();
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.variables;
    throw error;
  }
}

export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const names = namesOf(() => loadConfig(env));
  if (env.API_GROUP !== 'candidate') {
    if (names.length > 0) throw new ConfigError(names);
    return { ...loadConfig(env), candidate: null };
  }
  const schema = candidateSchema(env);
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only the paths of the issues: an issue can hold the received value.
    const bad = new Set(result.error.issues.map((issue) => String(issue.path[0])));
    names.push(...Object.keys(schema.shape).filter((name) => bad.has(name)));
  }
  names.push(...namesOf(() => loadOtpConfig(env)));
  names.push(...namesOf(() => loadBotCheckConfig(env)));
  if (names.length > 0 || !result.success) throw new ConfigError(names);
  const s = result.data;
  return {
    ...loadConfig(env),
    candidate: {
      otp: loadOtpConfig(env),
      botCheck: loadBotCheckConfig(env),
      sessionHmacKey: s.SESSION_HMAC_KEY,
      sessionIdleSeconds: s.SESSION_IDLE_SECONDS,
      sessionAbsoluteSeconds: s.SESSION_ABSOLUTE_SECONDS,
      loginMaxFailures: s.LOGIN_MAX_FAILURES,
      loginLockSeconds: s.LOGIN_LOCK_SECONDS,
      loginFailureWindowSeconds: s.LOGIN_FAILURE_WINDOW_SECONDS,
      registrationDraftTtlSeconds: s.REGISTRATION_DRAFT_TTL_SECONDS,
      argon2: {
        memoryKib: s.ARGON2_MEMORY_KIB,
        timeCost: s.ARGON2_TIME_COST,
        parallelism: s.ARGON2_PARALLELISM,
      },
      portalOrigin: s.PORTAL_ORIGIN,
    },
  };
}
