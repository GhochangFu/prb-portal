// The settings of the API (loadApiConfig): the settings of all services (@prb/config), and for the
// group candidate the settings of the candidate accounts (R1-06). A bad setting gives 1 ConfigError
// that names the variables, never a value.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { loadBotCheckConfig } from '@prb/bot-check';
import { loadOtpConfig } from '@prb/notify';
import { accountTestEnv, notifyTestEnv, staffTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/config.js';

// S1: the settings of the group candidate, with new keys at each call.
function s1(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: 'postgres://prb_app@localhost:5432/prb_central',
    REDIS_URL: 'redis://localhost:6379',
    LOG_LEVEL: 'info',
    ...notifyTestEnv(),
    ...accountTestEnv(),
  };
}

// [name, lowest, highest]
const CANDIDATE_NUMERIC = [
  ['SESSION_IDLE_SECONDS', 300, 7200],
  ['SESSION_ABSOLUTE_SECONDS', 3600, 86400],
  ['LOGIN_MAX_FAILURES', 3, 10],
  ['LOGIN_LOCK_SECONDS', 60, 3600],
  ['LOGIN_FAILURE_WINDOW_SECONDS', 60, 86400],
  ['REGISTRATION_DRAFT_TTL_SECONDS', 600, 3600],
  ['ARGON2_MEMORY_KIB', 19456, 1048576],
  ['ARGON2_TIME_COST', 2, 10],
  ['ARGON2_PARALLELISM', 1, 8],
] as const;
const BOT_CHECK_NUMERIC = [
  ['BOT_CHECK_DIFFICULTY_BITS', 8, 28],
  ['BOT_CHECK_CHALLENGE_TTL_SECONDS', 60, 900],
  ['BOT_CHECK_IP_FREE', 1, 10000],
  ['BOT_CHECK_DEVICE_FREE', 1, 10000],
  ['BOT_CHECK_WINDOW_SECONDS', 60, 86400],
] as const;
const NUMERIC = [...CANDIDATE_NUMERIC, ...BOT_CHECK_NUMERIC];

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

// The environment without 1 setting.
function without(env: Record<string, string>, name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
}

function secretsOf(env: Record<string, string>): string[] {
  return [
    env.SESSION_HMAC_KEY,
    env.BOT_CHECK_HMAC_KEY,
    env.OTP_HMAC_KEY,
    env.NOTIFY_JOB_KEY,
  ].filter((value): value is string => value !== undefined);
}

describe('loadApiConfig, candidate accounts', () => {
  it('TC-R1-06-03 (a) S1 loads with the defaults', () => {
    const env = s1();
    const config = loadApiConfig(env);
    expect(config.candidate).toStrictEqual({
      otp: loadOtpConfig(env),
      botCheck: loadBotCheckConfig(env),
      sessionHmacKey: env.SESSION_HMAC_KEY,
      sessionIdleSeconds: 1800,
      sessionAbsoluteSeconds: 28800,
      loginMaxFailures: 5,
      loginLockSeconds: 900,
      loginFailureWindowSeconds: 900,
      registrationDraftTtlSeconds: 1800,
      argon2: { memoryKib: 19456, timeCost: 2, parallelism: 1 },
      portalOrigin: 'https://portal.prb.example.test',
    });
    expect(config.apiGroup).toBe('candidate');
    // The values of the settings of the candidate group.
    const set = loadApiConfig({
      ...env,
      SESSION_IDLE_SECONDS: '600',
      SESSION_ABSOLUTE_SECONDS: '7200',
      LOGIN_MAX_FAILURES: '4',
      LOGIN_LOCK_SECONDS: '120',
      LOGIN_FAILURE_WINDOW_SECONDS: '300',
      REGISTRATION_DRAFT_TTL_SECONDS: '900',
      ARGON2_MEMORY_KIB: '65536',
      ARGON2_TIME_COST: '3',
      ARGON2_PARALLELISM: '2',
    }).candidate;
    expect(set).toMatchObject({
      sessionIdleSeconds: 600,
      sessionAbsoluteSeconds: 7200,
      loginMaxFailures: 4,
      loginLockSeconds: 120,
      loginFailureWindowSeconds: 300,
      registrationDraftTtlSeconds: 900,
      argon2: { memoryKib: 65536, timeCost: 3, parallelism: 2 },
    });
  });

  it('TC-R1-06-03 (a) the admin group with only the R1-01 settings loads and candidate is null', () => {
    const config = loadApiConfig({
      NODE_ENV: 'test',
      API_GROUP: 'admin',
      PORT: '3000',
      CENTRAL_DATABASE_URL: 'postgres://prb_app@localhost:5432/prb_central',
      REDIS_URL: 'redis://localhost:6379',
      LOG_LEVEL: 'info',
      ...staffTestEnv(),
    });
    expect(config.candidate).toBeNull();
    expect(config.apiGroup).toBe('admin');
    // The admin group reads none of the candidate settings: a bad value is not seen.
    const bad = loadApiConfig({
      ...s1(),
      ...staffTestEnv(),
      API_GROUP: 'admin',
      SESSION_HMAC_KEY: 'short',
    });
    expect(bad.candidate).toBeNull();
  });

  it.each(NUMERIC)('TC-R1-06-03 (b) the range of %s', (name, min, max) => {
    const env = s1();
    expect(loadApiConfig({ ...env, [name]: String(min) }).candidate).not.toBeNull();
    expect(loadApiConfig({ ...env, [name]: String(max) }).candidate).not.toBeNull();
    for (const bad of [String(min - 1), String(max + 1)]) {
      const error = failure(() => loadApiConfig({ ...env, [name]: bad }));
      expect(error.variables).toEqual([name]);
      // The error has not the bad value itself.
      expectNoValue(error, [bad, ...secretsOf(env)]);
    }
  });

  it('TC-R1-06-03 (c) SESSION_HMAC_KEY needs 32 characters', () => {
    const env = s1();
    const short = (env.SESSION_HMAC_KEY ?? '').slice(0, 31);
    const error = failure(() => loadApiConfig({ ...env, SESSION_HMAC_KEY: short }));
    expect(error.variables).toEqual(['SESSION_HMAC_KEY']);
    expectNoValue(error, [short, ...secretsOf(env)]);
    const exact = (env.SESSION_HMAC_KEY ?? '').slice(0, 32);
    expect(loadApiConfig({ ...env, SESSION_HMAC_KEY: exact }).candidate?.sessionHmacKey).toBe(
      exact,
    );
  });

  it('TC-R1-06-03 (d) pow needs BOT_CHECK_HMAC_KEY', () => {
    const env = s1();
    const error = failure(() => loadApiConfig(without(env, 'BOT_CHECK_HMAC_KEY')));
    expect(error.variables).toEqual(['BOT_CHECK_HMAC_KEY']);
    expectNoValue(error, secretsOf(env));
  });

  it('TC-R1-06-03 (e) PORTAL_ORIGIN is an origin, https, or http in development and test', () => {
    const env = s1();
    expect(failure(() => loadApiConfig(without(env, 'PORTAL_ORIGIN'))).variables).toEqual([
      'PORTAL_ORIGIN',
    ]);
    for (const bad of [
      'http://portal.prb.example.test/',
      'https://portal.prb.example.test/',
      'https://portal.prb.example.test/path',
      'https://portal.prb.example.test?a=1',
      'https://portal.prb.example.test#a',
      'ftp://portal.prb.example.test',
      'portal.prb.example.test',
      '',
    ]) {
      const error = failure(() => loadApiConfig({ ...env, PORTAL_ORIGIN: bad }));
      expect(error.variables, bad).toEqual(['PORTAL_ORIGIN']);
      // The error has not the bad value itself (an empty value is in each text).
      expectNoValue(error, bad === '' ? secretsOf(env) : [bad, ...secretsOf(env)]);
    }
    for (const nodeEnv of ['development', 'test']) {
      const origin = 'http://localhost:3101';
      const config = loadApiConfig({ ...env, NODE_ENV: nodeEnv, PORTAL_ORIGIN: origin });
      expect(config.candidate?.portalOrigin).toBe(origin);
    }
    const production = failure(() =>
      loadApiConfig({ ...env, NODE_ENV: 'production', PORTAL_ORIGIN: 'http://localhost:3101' }),
    );
    expect(production.variables).toEqual(['PORTAL_ORIGIN']);
    expectNoValue(production, ['http://localhost:3101', ...secretsOf(env)]);
  });

  it('TC-R1-06-03 (order) 1 ConfigError names all bad settings in the order of the plan', () => {
    const env = s1();
    const empty = failure(() => loadApiConfig({ API_GROUP: 'candidate' }));
    expect(empty.variables).toEqual([
      'NODE_ENV',
      'PORT',
      'CENTRAL_DATABASE_URL',
      'REDIS_URL',
      'LOG_LEVEL',
      'SESSION_HMAC_KEY',
      'PORTAL_ORIGIN',
      'OTP_HMAC_KEY',
      'NOTIFY_JOB_KEY',
      'BOT_CHECK_ADAPTER',
    ]);
    const bad: Record<string, string> = {};
    for (const [name] of CANDIDATE_NUMERIC) bad[name] = 'x';
    const all = failure(() =>
      loadApiConfig({
        ...env,
        ...bad,
        PORT: 'x',
        SESSION_HMAC_KEY: 'x',
        PORTAL_ORIGIN: 'x',
        OTP_TTL_SECONDS: 'x',
        BOT_CHECK_IP_FREE: 'x',
      }),
    );
    expect(all.variables).toEqual([
      'PORT',
      'SESSION_HMAC_KEY',
      ...CANDIDATE_NUMERIC.map(([name]) => name),
      'PORTAL_ORIGIN',
      'OTP_TTL_SECONDS',
      'BOT_CHECK_IP_FREE',
    ]);
    expectNoValue(all, secretsOf(env));
  });

  it('TC-R1-06-03 (names) no setting starts with AADHAAR', () => {
    for (const file of [
      '../src/config.ts',
      '../../otp/src/config.ts',
      '../../../packages/bot-check/src/config.ts',
      '../../../packages/notify/src/config.ts',
    ]) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8'), file).not.toContain('AADHAAR');
    }
  });

  it('TC-R1-06-04 the fake adapter is refused when NODE_ENV is production', () => {
    const env = { ...s1(), BOT_CHECK_ADAPTER: 'fake' };
    const error = failure(() => loadApiConfig({ ...env, NODE_ENV: 'production' }));
    expect(error.variables).toEqual(['BOT_CHECK_ADAPTER']);
    for (const nodeEnv of ['development', 'test']) {
      expect(loadApiConfig({ ...env, NODE_ENV: nodeEnv }).candidate?.botCheck.adapter).toBe('fake');
    }
  });
});
