// The settings of the admin group (R1-07): loadApiConfig reads the staff settings only when
// API_GROUP is admin. The candidate group does not change.
import { ConfigError } from '@prb/config';
import { accountTestEnv, notifyTestEnv, adminTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/config.js';

// The settings of R1-01.
// R1-117: the admin group has its own login.
const ADMIN_URL = 'postgres://prb_admin@localhost:5432/prb_central';
const R1_01 = {
  NODE_ENV: 'test',
  PORT: '3000',
  CENTRAL_DATABASE_URL: 'postgres://prb_app@localhost:5432/prb_central',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'info',
  TRUST_PROXY_HOPS: '1',
};

// S7: the admin group with the staff settings, with new keys at each call.
function s7(): Record<string, string> {
  return { ...R1_01, API_GROUP: 'admin', CENTRAL_DATABASE_URL: ADMIN_URL, ...adminTestEnv() };
}

// S1: the candidate group of R1-06.
function s1(): Record<string, string> {
  return { ...R1_01, API_GROUP: 'candidate', ...notifyTestEnv(), ...accountTestEnv() };
}

function failure(load: () => unknown): ConfigError {
  let error: unknown;
  try {
    load();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  return error as ConfigError;
}

function without(env: Record<string, string>, name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
}

describe('loadApiConfig, admin group', () => {
  it('TC-R1-07-04 (a) CONSOLE_ORIGIN is required, has no path, and is https in production', () => {
    const env = s7();
    for (const bad of [
      without(env, 'CONSOLE_ORIGIN'),
      { ...env, CONSOLE_ORIGIN: 'https://console.prb.example.test/x' },
      {
        ...env,
        NODE_ENV: 'production',
        TRUST_PROXY_HOPS: '2',
        CONSOLE_ORIGIN: 'http://console.prb.example.test',
      },
    ]) {
      const error = failure(() => loadApiConfig(bad));
      expect(error.variables).toEqual(['CONSOLE_ORIGIN']);
      for (const secret of [env.STAFF_SESSION_HMAC_KEY ?? '', env.STAFF_TOTP_KEY ?? '']) {
        expect(error.message).not.toContain(secret);
      }
    }
  });

  it('TC-R1-07-04 (b) the admin group loads with no R1-06 setting', () => {
    const env = s7();
    const config = loadApiConfig(env);
    expect(config.apiGroup).toBe('admin');
    expect(config.candidate).toBeNull();
    expect(config.staff?.consoleOrigin).toBe('https://console.prb.example.test');
    expect(config.staff?.sessionHmacKey).toBe(env.STAFF_SESSION_HMAC_KEY);
    expect(config.staff?.totpKey).toHaveLength(32);
    // The R1-01 names come first, then the staff names.
    const error = failure(() =>
      loadApiConfig({ ...env, PORT: 'x', STAFF_SESSION_HMAC_KEY: 'short' }),
    );
    expect(error.variables).toEqual(['PORT', 'STAFF_SESSION_HMAC_KEY']);
  });

  it('TC-R1-07-04 (c) the candidate group loads as before and has no staff field', () => {
    const env = s1();
    const config = loadApiConfig(env);
    expect(config.candidate).not.toBeNull();
    expect('staff' in config).toBe(false);
    // The candidate group reads no staff setting: a bad value is not seen.
    const bad = loadApiConfig({
      ...env,
      CONSOLE_ORIGIN: 'x',
      STAFF_SESSION_HMAC_KEY: 'short',
      STAFF_TOTP_KEY: 'x',
      STAFF_LOGIN_IP_LIMIT: '0',
    });
    expect(bad.candidate).toStrictEqual(config.candidate);
    expect('staff' in bad).toBe(false);
  });
});
