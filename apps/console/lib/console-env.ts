// The settings of the console server. This is the only file of app, components and lib that reads
// process.env.
import 'server-only';
import { ConfigError, loadTrustProxyHops } from '@prb/config';

export interface ConsoleEnv {
  /** ADMIN_API_URL: the origin of the admin group of the API. The browser never gets it. */
  adminApiUrl: string;
}

/**
 * The console settings of an environment. ADMIN_API_URL is required: an http: or https: origin,
 * with no path, no query and no user. If not, a ConfigError that names only the variable (the
 * message has no value).
 */
export function loadConsoleEnv(env: NodeJS.ProcessEnv): ConsoleEnv {
  const value = env.ADMIN_API_URL;
  let url: URL | undefined;
  try {
    url = value === undefined ? undefined : new URL(value);
  } catch {
    url = undefined;
  }
  if (
    url === undefined ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.origin !== value
  ) {
    throw new ConfigError(['ADMIN_API_URL']);
  }
  return { adminApiUrl: url.origin };
}

let loaded: ConsoleEnv | undefined;

/** The settings of process.env, checked at the first use (planner decision D9) and then kept. */
export function consoleEnv(): ConsoleEnv {
  loaded ??= loadConsoleEnv(process.env);
  return loaded;
}

/**
 * TRUST_PROXY_HOPS of process.env: the number of trusted proxies in front of the console (R1-46
 * owner review), with the rule of the API (@prb/config): 0 to 10, default 0, no default in
 * production. A bad or missing value gives a ConfigError with the name only. Read at each use (a
 * small check), so it needs no ADMIN_API_URL.
 */
export function consoleTrustProxyHops(): number {
  return loadTrustProxyHops(process.env);
}

// The hosts of the loopback: an http store on them is allowed in production too (the e2e set-up
// runs next start, which is production, with a local store of http).
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * FILES_S3_PUBLIC_ENDPOINT of an environment: the origin of the file store in the signed links of
 * the API (the setting of the API, R1-15). The file route of the helpdesk (R1-25) sends a link
 * only to this origin. Required: an https: origin, or an http: origin when NODE_ENV is not
 * production or the host is a loopback host; no path, no query and no user. If not, a
 * ConfigError that names only the variable (the message has no value).
 */
export function loadFilesOrigin(env: NodeJS.ProcessEnv): string {
  const value = env.FILES_S3_PUBLIC_ENDPOINT;
  const url = value !== undefined && URL.canParse(value) ? new URL(value) : undefined;
  const http =
    url?.protocol === 'http:' && (env.NODE_ENV !== 'production' || LOOPBACK.has(url.hostname));
  if (url === undefined || !(url.protocol === 'https:' || http) || url.origin !== value) {
    throw new ConfigError(['FILES_S3_PUBLIC_ENDPOINT']);
  }
  return url.origin;
}

/** FILES_S3_PUBLIC_ENDPOINT of process.env, read at each use (a small check). */
export function consoleFilesOrigin(): string {
  return loadFilesOrigin(process.env);
}

// The limits of the warning time before the end of the staff session (R1-52, planner decision P1).
const WARNING_DEFAULT_SECONDS = 300;
const WARNING_MIN_SECONDS = 30;
const WARNING_MAX_SECONDS = 600;

/**
 * CONSOLE_SESSION_WARNING_SECONDS of an environment: the time before the end of the staff session
 * when the console shows the warning (R1-52). Whole seconds, 30 to 600, default 300 (owner answer Q1). A bad value
 * gives a ConfigError that names only the variable (the message has no value).
 */
export function loadSessionWarningSeconds(env: NodeJS.ProcessEnv): number {
  const value = env.CONSOLE_SESSION_WARNING_SECONDS;
  if (value === undefined) return WARNING_DEFAULT_SECONDS;
  const seconds = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
  if (!(seconds >= WARNING_MIN_SECONDS && seconds <= WARNING_MAX_SECONDS)) {
    throw new ConfigError(['CONSOLE_SESSION_WARNING_SECONDS']);
  }
  return seconds;
}

let warningSeconds: number | undefined;

/** CONSOLE_SESSION_WARNING_SECONDS of process.env, checked at the first use and then kept. */
export function sessionWarningSeconds(): number {
  warningSeconds ??= loadSessionWarningSeconds(process.env);
  return warningSeconds;
}
