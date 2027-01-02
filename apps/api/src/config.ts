// The settings of the API: the settings of all services (@prb/config) and, for the group
// candidate, the settings of the candidate accounts (R1-06): the session, the login limits, the
// Argon2 cost, the portal origin, the OTP settings (owner answer Q1), the bot check, and the
// Aadhaar key ring of the profile (R1-12, owner decision 2). The admin group reads none of them
// but the key ring (R1-25: only to decrypt the number for the helpdesk) and the OTP settings (R1-45:
// the staff password reset); it reads also the settings of the staff accounts (R1-07). A bad setting gives 1 ConfigError that
// names the variables, never a value: a value can be a key.
import type { Argon2Params } from '@prb/accounts';
import { parseConnectionUrl } from '@prb/audit';
import { loadBotCheckConfig, type BotCheckConfig } from '@prb/bot-check';
import {
  type AppConfig,
  ConfigError,
  isExampleSecret,
  loadConfig,
  namesOf,
  portalOriginSchema,
  requireTrustProxyHops,
} from '@prb/config';
import { loadFilesScan } from '@prb/files';
import { loadOtpConfig, type OtpConfig } from '@prb/notify';
import { type AadhaarKeyRing, loadAadhaarKeyRing } from '@prb/profile';
import { loadStaffConfig, type StaffConfig } from '@prb/staff';
import { loadTelemetryConfig, type TelemetryConfig } from '@prb/telemetry';
import { z } from 'zod';
import { loadReuseConfig, type ReuseConfig } from './application/reuse-config.js';
import type { HelpdeskConfig } from './helpdesk/helpdesk.module.js';

export interface CandidateConfig {
  otp: OtpConfig;
  botCheck: BotCheckConfig;
  sessionHmacKey: string; // SESSION_HMAC_KEY, 32 characters or more
  sessionIdleSeconds: number; // 300 to 7200, default 1800
  sessionAbsoluteSeconds: number; // 3600 to 86400, default 28800
  loginMaxFailures: number; // 3 to 10, default 5
  loginLockSeconds: number; // 60 to 3600, default 900
  loginFailureWindowSeconds: number; // 60 to 86400, default 900
  // The login limit (R1-46). The base is not more than loginLockSeconds (the cap of the delay).
  loginDelayBaseSeconds: number; // 1 to 900, default 60
  loginAccountMaxFailures: number; // 10 to 40, default 20
  loginAccountLockSeconds: number; // 60 to 300, default 60
  // The trusted-device cookie (R1-70): the fixed life of a trust and the cap of the trusted devices
  // of an account.
  loginTrustSeconds: number; // 86400 to 7776000, default 2592000
  loginTrustMaxDevices: number; // 1 to 20, default 5
  registrationDraftTtlSeconds: number; // 600 to 3600, default 1800
  // The bounds are inside the bounds of the verify of @prb/accounts (memory 8 to 1048576 KiB, time
  // 1 to 10, parallelism 1 to 16).
  argon2: Argon2Params;
  portalOrigin: string; // PORTAL_ORIGIN
  // The public read route of the published drives (R1-97): the requests of 1 IP address in 60 s,
  // and the life of the facts in the memory of the process (0: no cache).
  publicDrivesIpLimit: number; // 1 to 100000, default 120
  publicDrivesCacheSeconds: number; // 0 to 300, default 60
  // R1-153: the draft PDF before the submit. fallback: necessary, with a way out when no PDF can be
  // made. required: no way out. off: not necessary.
  draftPdf: 'fallback' | 'required' | 'off'; // default fallback
  reuseDocuments: ReuseConfig; // R1-172: the documents of an earlier application, default off
  // AADHAAR_ENC_KEYS and AADHAAR_ENC_ACTIVE_KEY_ID. JSON.stringify and inspect show only the key
  // IDs.
  aadhaarKeys: AadhaarKeyRing;
}

// The 2 settings of the key ring, in the order of their names in a ConfigError.
const KEY_RING_SETTINGS = ['AADHAAR_ENC_KEYS', 'AADHAAR_ENC_ACTIVE_KEY_ID'] as const;

// The names of the bad key ring settings. The loader stops at the first bad setting: a missing
// setting is named here first, so that 1 ConfigError names the 2 settings when both are missing.
function keyRingNames(env: NodeJS.ProcessEnv): string[] {
  const missing = KEY_RING_SETTINGS.filter((name) => env[name] === undefined);
  if (missing.length > 0) return missing;
  return namesOf(() => loadAadhaarKeyRing(env));
}

// R1-117: each group has its own database login (owner answer Q9 of 2026-12-23). The process does
// not start with the login of the other group. The user name comes from the same parser as the
// connections. No query: the start does not wait for PostgreSQL. A URL with no user name is refused:
// the driver would take the login from PGUSER.
const LOGIN_OF_OTHER_GROUP = { candidate: 'prb_admin', admin: 'prb_app' } as const;

function requireOwnLogin({ apiGroup, centralDatabaseUrl }: AppConfig): void {
  let user: string | undefined;
  try {
    user = parseConnectionUrl(centralDatabaseUrl).user;
  } catch {
    // The driver cannot read the URL. Its message can hold a part of the URL: only the name.
  }
  if (user === undefined || user === '' || user === LOGIN_OF_OTHER_GROUP[apiGroup]) {
    throw new ConfigError(['CENTRAL_DATABASE_URL']);
  }
}

// candidate is null in the admin group. staff is there only in the admin group: the candidate
// group has no staff field. telemetry: the settings of R1-40 (both groups).
export type ApiConfig = AppConfig & {
  candidate: CandidateConfig | null;
  staff?: StaffConfig;
  // Only in the admin group: the key ring to decrypt the Aadhaar number for the helpdesk (R1-25),
  // and FILES_SCAN (R1-173), which has no default in production.
  helpdesk?: HelpdeskConfig;
  // Only in the admin group (R1-45): the OTP settings of the staff password reset (OTP_HMAC_KEY,
  // NOTIFY_JOB_KEY and the OTP_* values). NOTIFY_JOB_KEY must have the value of the worker.
  staffOtp?: OtpConfig;
  telemetry: TelemetryConfig;
};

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
  return z.object({
    // Not a key of .env.example outside development and test (R1-35).
    SESSION_HMAC_KEY: z
      .string()
      .min(32)
      .refine((value) => !isExampleSecret(env, value)),
    SESSION_IDLE_SECONDS: wholeNumber(300, 7200, 1800),
    SESSION_ABSOLUTE_SECONDS: wholeNumber(3600, 86400, 28800),
    LOGIN_MAX_FAILURES: wholeNumber(3, 10, 5),
    LOGIN_LOCK_SECONDS: wholeNumber(60, 3600, 900),
    LOGIN_FAILURE_WINDOW_SECONDS: wholeNumber(60, 86400, 900),
    LOGIN_DELAY_BASE_SECONDS: wholeNumber(1, 900, 60),
    LOGIN_ACCOUNT_MAX_FAILURES: wholeNumber(10, 40, 20),
    LOGIN_ACCOUNT_LOCK_SECONDS: wholeNumber(60, 300, 60),
    LOGIN_TRUST_SECONDS: wholeNumber(86400, 7776000, 2592000),
    LOGIN_TRUST_MAX_DEVICES: wholeNumber(1, 20, 5),
    REGISTRATION_DRAFT_TTL_SECONDS: wholeNumber(600, 3600, 1800),
    ARGON2_MEMORY_KIB: wholeNumber(19456, 1048576, 19456),
    ARGON2_TIME_COST: wholeNumber(2, 10, 2),
    ARGON2_PARALLELISM: wholeNumber(1, 8, 1),
    // https, or http in development and test; no path, no query and no fragment (@prb/config).
    PORTAL_ORIGIN: portalOriginSchema(env),
    PUBLIC_DRIVES_IP_LIMIT: wholeNumber(1, 100000, 120),
    PUBLIC_DRIVES_CACHE_SECONDS: wholeNumber(0, 300, 60),
    DRAFT_PDF: z.enum(['fallback', 'required', 'off']).default('fallback'),
  });
}

export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const names = namesOf(() => {
    requireOwnLogin(loadConfig(env));
  });
  // The API reads the client address: TRUST_PROXY_HOPS has no default in production (R1-46).
  names.push(
    ...namesOf(() => {
      requireTrustProxyHops(env);
    }),
  );
  if (env.API_GROUP !== 'candidate') {
    const admin = env.API_GROUP === 'admin';
    if (admin) {
      names.push(...namesOf(() => loadStaffConfig(env)));
      names.push(...keyRingNames(env));
      names.push(...namesOf(() => loadFilesScan(env)));
      names.push(...namesOf(() => loadOtpConfig(env)));
    }
    names.push(...namesOf(() => loadTelemetryConfig(env)));
    if (names.length > 0) throw new ConfigError(names);
    return {
      ...loadConfig(env),
      candidate: null,
      staff: loadStaffConfig(env),
      ...(admin
        ? {
            helpdesk: { aadhaarKeys: loadAadhaarKeyRing(env), filesScan: loadFilesScan(env) },
            staffOtp: loadOtpConfig(env),
          }
        : {}),
      telemetry: loadTelemetryConfig(env),
    };
  }
  const schema = candidateSchema(env);
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only the paths of the issues: an issue can hold the received value.
    const bad = new Set(result.error.issues.map((issue) => String(issue.path[0])));
    names.push(...Object.keys(schema.shape).filter((name) => bad.has(name)));
  } else if (result.data.LOGIN_DELAY_BASE_SECONDS > result.data.LOGIN_LOCK_SECONDS) {
    // The base of the login delay is not more than its cap (R1-46).
    names.push('LOGIN_DELAY_BASE_SECONDS', 'LOGIN_LOCK_SECONDS');
  }
  names.push(...namesOf(() => loadOtpConfig(env)));
  names.push(...namesOf(() => loadBotCheckConfig(env)));
  names.push(...namesOf(() => loadReuseConfig(env)));
  names.push(...keyRingNames(env));
  names.push(...namesOf(() => loadTelemetryConfig(env)));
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
      loginDelayBaseSeconds: s.LOGIN_DELAY_BASE_SECONDS,
      loginAccountMaxFailures: s.LOGIN_ACCOUNT_MAX_FAILURES,
      loginAccountLockSeconds: s.LOGIN_ACCOUNT_LOCK_SECONDS,
      loginTrustSeconds: s.LOGIN_TRUST_SECONDS,
      loginTrustMaxDevices: s.LOGIN_TRUST_MAX_DEVICES,
      registrationDraftTtlSeconds: s.REGISTRATION_DRAFT_TTL_SECONDS,
      argon2: {
        memoryKib: s.ARGON2_MEMORY_KIB,
        timeCost: s.ARGON2_TIME_COST,
        parallelism: s.ARGON2_PARALLELISM,
      },
      portalOrigin: s.PORTAL_ORIGIN,
      publicDrivesIpLimit: s.PUBLIC_DRIVES_IP_LIMIT,
      publicDrivesCacheSeconds: s.PUBLIC_DRIVES_CACHE_SECONDS,
      draftPdf: s.DRAFT_PDF,
      reuseDocuments: loadReuseConfig(env),
      aadhaarKeys: loadAadhaarKeyRing(env),
    },
    telemetry: loadTelemetryConfig(env),
  };
}
