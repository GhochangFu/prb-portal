// The settings of the staff accounts (R1-07): loadStaffConfig. A bad setting gives 1 ConfigError
// that names the variables, never a value.
import { randomBytes } from 'node:crypto';
import { ConfigError } from '@prb/config';
import { staffTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadArgon2Params, loadFirstPasswordTtlSeconds, loadStaffConfig } from '../src/index.js';

// S7: the settings of the admin group, with new keys at each call.
function s7(): Record<string, string> {
  return { NODE_ENV: 'test', API_GROUP: 'admin', TRUST_PROXY_HOPS: '1', ...staffTestEnv() };
}

// [name, lowest, highest]
const NUMERIC = [
  ['STAFF_SESSION_IDLE_SECONDS', 300, 3600],
  ['STAFF_SESSION_ABSOLUTE_SECONDS', 3600, 43200],
  ['STAFF_PENDING_SECONDS', 60, 600],
  ['STAFF_LOGIN_MAX_FAILURES', 3, 10],
  ['STAFF_LOGIN_FAILURE_WINDOW_SECONDS', 60, 86400],
  ['STAFF_LOGIN_LOCK_SECONDS', 60, 3600],
  ['STAFF_LOGIN_IP_LIMIT', 5, 1000],
  ['STAFF_LOGIN_IP_WINDOW_SECONDS', 60, 3600],
  ['STAFF_FIRST_PASSWORD_TTL_SECONDS', 3600, 604800],
] as const;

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

// The error shows no value of the environment.
function expectNoValue(error: ConfigError, values: string[]): void {
  for (const text of [error.message, String(error), JSON.stringify(error)]) {
    for (const value of values) expect(text).not.toContain(value);
  }
}

function without(env: Record<string, string>, name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
}

function secretsOf(env: Record<string, string>): string[] {
  return [env.STAFF_SESSION_HMAC_KEY, env.STAFF_TOTP_KEY].filter(
    (value): value is string => value !== undefined && value !== '',
  );
}

describe('loadStaffConfig', () => {
  it('TC-R1-07-01 (a) S7 loads with the defaults of the notes', () => {
    const env = s7();
    const config = loadStaffConfig(env);
    expect(config).toStrictEqual({
      consoleOrigin: 'https://console.prb.example.test',
      portalOrigin: 'https://portal.prb.example.test',
      sessionHmacKey: env.STAFF_SESSION_HMAC_KEY,
      totpKey: Buffer.from(env.STAFF_TOTP_KEY ?? '', 'base64'),
      sessionIdleSeconds: 900,
      sessionAbsoluteSeconds: 28800,
      pendingSeconds: 300,
      loginMaxFailures: 5,
      loginFailureWindowSeconds: 900,
      loginLockSeconds: 900,
      loginDelayBaseSeconds: 60,
      loginAccountMaxFailures: 20,
      loginAccountLockSeconds: 60,
      loginTrustSeconds: 2592000,
      loginTrustMaxDevices: 5,
      loginIpLimit: 20,
      loginIpWindowSeconds: 600,
      firstPasswordTtlSeconds: 259200,
      contactChangeDailyLimit: 10,
      argon2: { memoryKib: 19456, timeCost: 2, parallelism: 1 },
    });
    // The values of the settings.
    const set = loadStaffConfig({
      ...env,
      STAFF_SESSION_IDLE_SECONDS: '600',
      STAFF_SESSION_ABSOLUTE_SECONDS: '7200',
      STAFF_PENDING_SECONDS: '120',
      STAFF_LOGIN_MAX_FAILURES: '4',
      STAFF_LOGIN_FAILURE_WINDOW_SECONDS: '300',
      STAFF_LOGIN_LOCK_SECONDS: '120',
      STAFF_LOGIN_IP_LIMIT: '50',
      STAFF_LOGIN_IP_WINDOW_SECONDS: '900',
      STAFF_FIRST_PASSWORD_TTL_SECONDS: '86400',
      ARGON2_MEMORY_KIB: '65536',
      ARGON2_TIME_COST: '3',
      ARGON2_PARALLELISM: '2',
    });
    expect(set).toMatchObject({
      sessionIdleSeconds: 600,
      sessionAbsoluteSeconds: 7200,
      pendingSeconds: 120,
      loginMaxFailures: 4,
      loginFailureWindowSeconds: 300,
      loginLockSeconds: 120,
      loginIpLimit: 50,
      loginIpWindowSeconds: 900,
      firstPasswordTtlSeconds: 86400,
      argon2: { memoryKib: 65536, timeCost: 3, parallelism: 2 },
    });
  });

  it.each(NUMERIC)('TC-R1-07-01 the range of %s', (name, min, max) => {
    const env = s7();
    expect(loadStaffConfig({ ...env, [name]: String(min) })).toBeDefined();
    expect(loadStaffConfig({ ...env, [name]: String(max) })).toBeDefined();
    for (const bad of [String(min - 1), String(max + 1), '', '9e2']) {
      const error = failure(() => loadStaffConfig({ ...env, [name]: bad }));
      expect(error.variables, bad).toEqual([name]);
      // The error has not the bad value itself (an empty value is in each text).
      expectNoValue(error, bad === '' ? secretsOf(env) : [bad, ...secretsOf(env)]);
    }
  });

  it('TC-R1-07-02 STAFF_SESSION_HMAC_KEY needs 32 characters', () => {
    const env = s7();
    const key = env.STAFF_SESSION_HMAC_KEY ?? '';
    const short = key.slice(0, 31);
    for (const bad of [
      without(env, 'STAFF_SESSION_HMAC_KEY'),
      { ...env, STAFF_SESSION_HMAC_KEY: '' },
    ]) {
      const error = failure(() => loadStaffConfig(bad));
      expect(error.variables).toEqual(['STAFF_SESSION_HMAC_KEY']);
      expectNoValue(error, secretsOf(env));
    }
    const error = failure(() => loadStaffConfig({ ...env, STAFF_SESSION_HMAC_KEY: short }));
    expect(error.variables).toEqual(['STAFF_SESSION_HMAC_KEY']);
    expectNoValue(error, [short, ...secretsOf(env)]);
    const exact = key.slice(0, 32);
    expect(loadStaffConfig({ ...env, STAFF_SESSION_HMAC_KEY: exact }).sessionHmacKey).toBe(exact);
  });

  it('TC-R1-07-03 STAFF_TOTP_KEY is base64 of exactly 32 bytes', () => {
    const env = s7();
    const notBase64 = randomBytes(32).toString('base64').split('');
    notBase64[10] = '!';
    const badValues = [
      randomBytes(31).toString('base64'),
      randomBytes(33).toString('base64'),
      notBase64.join(''),
    ];
    expect(notBase64).toHaveLength(44);
    for (const bad of [
      without(env, 'STAFF_TOTP_KEY'),
      { ...env, STAFF_TOTP_KEY: '' },
      ...badValues.map((value) => ({ ...env, STAFF_TOTP_KEY: value })),
    ]) {
      const error = failure(() => loadStaffConfig(bad));
      expect(error.variables).toEqual(['STAFF_TOTP_KEY']);
      expectNoValue(error, [...badValues, ...secretsOf(env)]);
    }
    const config = loadStaffConfig(env);
    expect(config.totpKey).toHaveLength(32);
    expect(config.totpKey.toString('base64')).toBe(env.STAFF_TOTP_KEY);
  });

  it('TC-R1-07-01 (order) 1 ConfigError names all bad settings in the order of the plan', () => {
    const env = s7();
    const empty = failure(() => loadStaffConfig({ NODE_ENV: 'test' }));
    expect(empty.variables).toEqual([
      'CONSOLE_ORIGIN',
      'PORTAL_ORIGIN',
      'STAFF_SESSION_HMAC_KEY',
      'STAFF_TOTP_KEY',
    ]);
    const bad: Record<string, string> = {};
    for (const [name] of NUMERIC) bad[name] = 'x';
    const all = failure(() =>
      loadStaffConfig({
        ...env,
        ...bad,
        CONSOLE_ORIGIN: 'x',
        PORTAL_ORIGIN: 'x',
        STAFF_SESSION_HMAC_KEY: 'x',
        STAFF_TOTP_KEY: 'x',
        ARGON2_MEMORY_KIB: 'x',
        ARGON2_TIME_COST: 'x',
        ARGON2_PARALLELISM: 'x',
      }),
    );
    expect(all.variables).toEqual([
      'CONSOLE_ORIGIN',
      'PORTAL_ORIGIN',
      'STAFF_SESSION_HMAC_KEY',
      'STAFF_TOTP_KEY',
      ...NUMERIC.map(([name]) => name),
      'ARGON2_MEMORY_KIB',
      'ARGON2_TIME_COST',
      'ARGON2_PARALLELISM',
    ]);
    expectNoValue(all, secretsOf(env));
  });

  it('TC-R1-105-92 PORTAL_ORIGIN is required: an origin, https outside development and test', () => {
    const env = s7();
    for (const bad of [
      without(env, 'PORTAL_ORIGIN'),
      { ...env, PORTAL_ORIGIN: 'https://portal.prb.example.test/log-in' },
      { ...env, PORTAL_ORIGIN: 'portal.prb.example.test' },
      { ...env, NODE_ENV: 'production', PORTAL_ORIGIN: 'http://portal.prb.example.test' },
    ]) {
      expect(failure(() => loadStaffConfig(bad)).variables).toEqual(['PORTAL_ORIGIN']);
    }
  });

  it('TC-R1-07-01 (argon2) loadArgon2Params reads only the 3 Argon2 settings', () => {
    expect(loadArgon2Params({})).toStrictEqual({ memoryKib: 19456, timeCost: 2, parallelism: 1 });
    expect(
      loadArgon2Params({
        ARGON2_MEMORY_KIB: '1048576',
        ARGON2_TIME_COST: '10',
        ARGON2_PARALLELISM: '8',
      }),
    ).toStrictEqual({ memoryKib: 1048576, timeCost: 10, parallelism: 8 });
    const error = failure(() =>
      loadArgon2Params({
        ARGON2_MEMORY_KIB: '19455',
        ARGON2_TIME_COST: '1',
        ARGON2_PARALLELISM: '9',
      }),
    );
    expect(error.variables).toEqual([
      'ARGON2_MEMORY_KIB',
      'ARGON2_TIME_COST',
      'ARGON2_PARALLELISM',
    ]);
  });

  it('TC-R1-07-01 (first password) loadFirstPasswordTtlSeconds reads only STAFF_FIRST_PASSWORD_TTL_SECONDS', () => {
    expect(loadFirstPasswordTtlSeconds({})).toBe(259200);
    expect(loadFirstPasswordTtlSeconds({ STAFF_FIRST_PASSWORD_TTL_SECONDS: '3600' })).toBe(3600);
    expect(loadFirstPasswordTtlSeconds({ STAFF_FIRST_PASSWORD_TTL_SECONDS: '604800' })).toBe(
      604800,
    );
    for (const bad of ['3599', '604801', '', '1e5']) {
      const error = failure(() =>
        loadFirstPasswordTtlSeconds({ STAFF_FIRST_PASSWORD_TTL_SECONDS: bad }),
      );
      expect(error.variables, bad).toEqual(['STAFF_FIRST_PASSWORD_TTL_SECONDS']);
    }
  });
});
