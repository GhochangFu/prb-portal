// The settings of the staff accounts (R1-07). Only the admin group of the API reads them. A bad
// setting gives 1 ConfigError that names the variables, never a value: a value can be a key.
import type { Argon2Params } from '@prb/accounts';
import { ConfigError, isExampleSecret, portalOriginSchema, redisUrlSchema } from '@prb/config';
import { z } from 'zod';

export interface StaffConfig {
  consoleOrigin: string; // CONSOLE_ORIGIN
  // R1-105: the portal address in the e-mail that tells a candidate how to confirm a request.
  portalOrigin: string; // PORTAL_ORIGIN
  sessionHmacKey: string; // STAFF_SESSION_HMAC_KEY, 32 characters or more
  totpKey: Buffer; // STAFF_TOTP_KEY: standard base64 of exactly 32 bytes
  sessionIdleSeconds: number; // 300 to 3600, default 900
  sessionAbsoluteSeconds: number; // 3600 to 43200, default 28800
  pendingSeconds: number; // 60 to 600, default 300
  loginMaxFailures: number; // 3 to 10, default 5
  loginFailureWindowSeconds: number; // 60 to 86400, default 900
  loginLockSeconds: number; // 60 to 3600, default 900
  // The login limit of step 1 (R1-46). The base is not more than loginLockSeconds (the cap of the
  // delay).
  loginDelayBaseSeconds: number; // 1 to 900, default 60
  loginAccountMaxFailures: number; // 10 to 40, default 20
  loginAccountLockSeconds: number; // 60 to 300, default 60
  // The trusted-device cookie (R1-70): the fixed life of a trust and the cap of the trusted devices
  // of an account.
  loginTrustSeconds: number; // 86400 to 7776000, default 2592000
  loginTrustMaxDevices: number; // 1 to 20, default 5
  loginIpLimit: number; // 5 to 1000, default 20
  loginIpWindowSeconds: number; // 60 to 3600, default 600
  firstPasswordTtlSeconds: number; // 3600 to 604800, default 259200 (72 h)
  // R1-105: the requests for a change of a lost mobile number or e-mail address that 1 staff
  // member can open in 1 day.
  contactChangeDailyLimit: number; // 1 to 100, default 10
  argon2: Argon2Params;
}

// A whole number from min to max (at most 7 digits). No value gives the default.
function wholeNumber(min: number, max: number, fallback: number) {
  return z
    .string()
    .regex(/^[0-9]{1,7}$/)
    .refine((value) => Number(value) >= min && Number(value) <= max)
    .optional()
    .transform((value) => (value === undefined ? fallback : Number(value)));
}

// The bounds are inside the bounds of the verify of @prb/accounts (memory 8 to 1048576 KiB, time
// 1 to 10, parallelism 1 to 16).
// The life of a system-made first password (a one-time password, design §16). The command
// create-super-admin reads it too.
const firstPasswordShape = {
  STAFF_FIRST_PASSWORD_TTL_SECONDS: wholeNumber(3600, 604800, 259200),
};

const argon2Shape = {
  ARGON2_MEMORY_KIB: wholeNumber(19456, 1048576, 19456),
  ARGON2_TIME_COST: wholeNumber(2, 10, 2),
  ARGON2_PARALLELISM: wholeNumber(1, 8, 1),
};

// The settings, in the order of their names in a ConfigError.
function staffSchema(env: NodeJS.ProcessEnv) {
  return z.object({
    // https, or http in development and test; no path, no query and no fragment (@prb/config).
    CONSOLE_ORIGIN: portalOriginSchema(env),
    PORTAL_ORIGIN: portalOriginSchema(env),
    // The 2 keys: not a key of .env.example outside development and test (R1-35).
    STAFF_SESSION_HMAC_KEY: z
      .string()
      .min(32)
      .refine((value) => !isExampleSecret(env, value)),
    // 43 characters and '=' are always exactly 32 bytes.
    STAFF_TOTP_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .refine((value) => !isExampleSecret(env, value)),
    STAFF_SESSION_IDLE_SECONDS: wholeNumber(300, 3600, 900),
    STAFF_SESSION_ABSOLUTE_SECONDS: wholeNumber(3600, 43200, 28800),
    STAFF_PENDING_SECONDS: wholeNumber(60, 600, 300),
    STAFF_LOGIN_MAX_FAILURES: wholeNumber(3, 10, 5),
    STAFF_LOGIN_FAILURE_WINDOW_SECONDS: wholeNumber(60, 86400, 900),
    STAFF_LOGIN_LOCK_SECONDS: wholeNumber(60, 3600, 900),
    STAFF_LOGIN_DELAY_BASE_SECONDS: wholeNumber(1, 900, 60),
    STAFF_LOGIN_ACCOUNT_MAX_FAILURES: wholeNumber(10, 40, 20),
    STAFF_LOGIN_ACCOUNT_LOCK_SECONDS: wholeNumber(60, 300, 60),
    STAFF_LOGIN_TRUST_SECONDS: wholeNumber(86400, 7776000, 2592000),
    STAFF_LOGIN_TRUST_MAX_DEVICES: wholeNumber(1, 20, 5),
    STAFF_LOGIN_IP_LIMIT: wholeNumber(5, 1000, 20),
    STAFF_LOGIN_IP_WINDOW_SECONDS: wholeNumber(60, 3600, 600),
    ...firstPasswordShape,
    CONTACT_CHANGE_DAILY_LIMIT: wholeNumber(1, 100, 10),
    ...argon2Shape,
  });
}

// Parse the environment, or throw 1 ConfigError with the names of the bad settings. Only the paths
// of the issues go into the error: an issue can hold the received value.
function parse<T extends z.ZodObject>(schema: T, env: NodeJS.ProcessEnv): z.output<T> {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const bad = new Set(result.error.issues.map((issue) => String(issue.path[0])));
  throw new ConfigError(Object.keys(schema.shape).filter((name) => bad.has(name)));
}

export function loadArgon2Params(env: NodeJS.ProcessEnv): Argon2Params {
  const s = parse(z.object(argon2Shape), env);
  return {
    memoryKib: s.ARGON2_MEMORY_KIB,
    timeCost: s.ARGON2_TIME_COST,
    parallelism: s.ARGON2_PARALLELISM,
  };
}

export function loadFirstPasswordTtlSeconds(env: NodeJS.ProcessEnv): number {
  return parse(z.object(firstPasswordShape), env).STAFF_FIRST_PASSWORD_TTL_SECONDS;
}

// The settings of the clear of the login limit by the break-glass command reset-super-admin-2fa
// (owner review of 2026-12-16): the Redis of the API, the HMAC key of the key names and the 3
// settings of the TTL and the window, with the same rules as loadStaffConfig.
export interface StaffLoginUnlockConfig {
  redisUrl: string; // REDIS_URL
  sessionHmacKey: string; // STAFF_SESSION_HMAC_KEY
  windowSeconds: number; // STAFF_LOGIN_FAILURE_WINDOW_SECONDS
  lockSeconds: number; // STAFF_LOGIN_LOCK_SECONDS
  accountLockSeconds: number; // STAFF_LOGIN_ACCOUNT_LOCK_SECONDS
  trustSeconds: number; // STAFF_LOGIN_TRUST_SECONDS (R1-70: the TTL of the trust generation key)
}

export function loadStaffLoginUnlockConfig(env: NodeJS.ProcessEnv): StaffLoginUnlockConfig {
  const schema = z.object({
    REDIS_URL: redisUrlSchema(),
    ...staffSchema(env).pick({
      STAFF_SESSION_HMAC_KEY: true,
      STAFF_LOGIN_FAILURE_WINDOW_SECONDS: true,
      STAFF_LOGIN_LOCK_SECONDS: true,
      STAFF_LOGIN_ACCOUNT_LOCK_SECONDS: true,
      STAFF_LOGIN_TRUST_SECONDS: true,
    }).shape,
  });
  const s = parse(schema, env);
  return {
    redisUrl: s.REDIS_URL,
    sessionHmacKey: s.STAFF_SESSION_HMAC_KEY,
    windowSeconds: s.STAFF_LOGIN_FAILURE_WINDOW_SECONDS,
    lockSeconds: s.STAFF_LOGIN_LOCK_SECONDS,
    accountLockSeconds: s.STAFF_LOGIN_ACCOUNT_LOCK_SECONDS,
    trustSeconds: s.STAFF_LOGIN_TRUST_SECONDS,
  };
}

export function loadStaffConfig(env: NodeJS.ProcessEnv): StaffConfig {
  const s = parse(staffSchema(env), env);
  // The base of the login delay is not more than its cap (R1-46).
  if (s.STAFF_LOGIN_DELAY_BASE_SECONDS > s.STAFF_LOGIN_LOCK_SECONDS) {
    throw new ConfigError(['STAFF_LOGIN_DELAY_BASE_SECONDS', 'STAFF_LOGIN_LOCK_SECONDS']);
  }
  return {
    consoleOrigin: s.CONSOLE_ORIGIN,
    portalOrigin: s.PORTAL_ORIGIN,
    sessionHmacKey: s.STAFF_SESSION_HMAC_KEY,
    totpKey: Buffer.from(s.STAFF_TOTP_KEY, 'base64'),
    sessionIdleSeconds: s.STAFF_SESSION_IDLE_SECONDS,
    sessionAbsoluteSeconds: s.STAFF_SESSION_ABSOLUTE_SECONDS,
    pendingSeconds: s.STAFF_PENDING_SECONDS,
    loginMaxFailures: s.STAFF_LOGIN_MAX_FAILURES,
    loginFailureWindowSeconds: s.STAFF_LOGIN_FAILURE_WINDOW_SECONDS,
    loginLockSeconds: s.STAFF_LOGIN_LOCK_SECONDS,
    loginDelayBaseSeconds: s.STAFF_LOGIN_DELAY_BASE_SECONDS,
    loginAccountMaxFailures: s.STAFF_LOGIN_ACCOUNT_MAX_FAILURES,
    loginAccountLockSeconds: s.STAFF_LOGIN_ACCOUNT_LOCK_SECONDS,
    loginTrustSeconds: s.STAFF_LOGIN_TRUST_SECONDS,
    loginTrustMaxDevices: s.STAFF_LOGIN_TRUST_MAX_DEVICES,
    loginIpLimit: s.STAFF_LOGIN_IP_LIMIT,
    loginIpWindowSeconds: s.STAFF_LOGIN_IP_WINDOW_SECONDS,
    firstPasswordTtlSeconds: s.STAFF_FIRST_PASSWORD_TTL_SECONDS,
    contactChangeDailyLimit: s.CONTACT_CHANGE_DAILY_LIMIT,
    argon2: {
      memoryKib: s.ARGON2_MEMORY_KIB,
      timeCost: s.ARGON2_TIME_COST,
      parallelism: s.ARGON2_PARALLELISM,
    },
  };
}
