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
