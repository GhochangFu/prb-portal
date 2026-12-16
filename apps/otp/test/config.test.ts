// The settings of the OTP service (loadOtpAppConfig, owner decision O1): the settings of the
// process, the OTP settings of @prb/notify (item plan P1), the bot-check settings and the URL of
// the recipient directory (R1-06). A bad setting gives 1 ConfigError that names the variables,
// never a value. The OTP service reads no other database setting, no group and no adapter
// setting. It reads its port from OTP_PORT (lead change L10).
import { readFileSync } from 'node:fs';
import { loadBotCheckConfig } from '@prb/bot-check';
import { ConfigError } from '@prb/config';
import { loadOtpConfig } from '@prb/notify';
import { loadTelemetryConfig } from '@prb/telemetry';
import { accountTestEnv, notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadOtpAppConfig } from '../src/config.js';

// The 2 keys of notifyTestEnv(), without the adapter settings of the worker.
function keys(): { OTP_HMAC_KEY: string; NOTIFY_JOB_KEY: string } {
  const env = notifyTestEnv();
  return { OTP_HMAC_KEY: env.OTP_HMAC_KEY, NOTIFY_JOB_KEY: env.NOTIFY_JOB_KEY };
}

const DIRECTORY_URL = 'postgres://prb_otp_dir@127.0.0.1:5432/prb_central';

// The settings of TC-R1-05-73, without the 2 keys of notifyTestEnv(). The settings of the bot
// check and the directory URL are in it (R1-06).
function base(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    OTP_PORT: '3100',
    LOG_LEVEL: 'info',
    REDIS_URL: 'redis://localhost:6379',
    OTP_DIRECTORY_DATABASE_URL: DIRECTORY_URL,
    ...accountTestEnv(),
  };
}

// All settings of S1.
function full(): Record<string, string> {
  return { ...base(), ...keys() };
}

// The 5 numeric settings of the bot check: [name, lowest, highest, the field of botCheck].
const NUMERIC = [
  ['BOT_CHECK_DIFFICULTY_BITS', 8, 28, 'difficultyBits'],
  ['BOT_CHECK_CHALLENGE_TTL_SECONDS', 60, 900, 'challengeTtlSeconds'],
  ['BOT_CHECK_IP_FREE', 1, 10000, 'ipFree'],
  ['BOT_CHECK_DEVICE_FREE', 1, 10000, 'deviceFree'],
  ['BOT_CHECK_WINDOW_SECONDS', 60, 86400, 'windowSeconds'],
] as const;

// The error shows no value of the environment.
function expectNoValue(error: ConfigError, values: (string | undefined)[]): void {
  for (const text of [error.message, String(error), JSON.stringify(error)]) {
    for (const value of values) {
      if (value !== undefined) expect(text).not.toContain(value);
    }
  }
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

describe('loadOtpAppConfig', () => {
  it('TC-R1-05-03 (OTP service) the OTP service needs the 2 keys and shows no value', () => {
    const { NOTIFY_JOB_KEY } = keys();
    const missing = failure(() => loadOtpAppConfig({ ...base(), NOTIFY_JOB_KEY }));
    expect(missing.variables).toEqual(['OTP_HMAC_KEY']);
    for (const text of [missing.message, String(missing), JSON.stringify(missing)]) {
      expect(text).not.toContain(NOTIFY_JOB_KEY);
    }

    // 1 ConfigError with the variables of the process and of the OTP settings.
    const both = failure(() => loadOtpAppConfig({ ...base(), LOG_LEVEL: 'loud', NOTIFY_JOB_KEY }));
    expect(both.variables).toEqual(['LOG_LEVEL', 'OTP_HMAC_KEY']);

    // NODE_ENV=production with the 2 keys and no adapter setting loads: the OTP service reads no
    // adapter setting.
    const k = keys();
    const production = loadOtpAppConfig({
      ...base(),
      NODE_ENV: 'production',
      TRUST_PROXY_HOPS: '2',
      ...k,
    });
    expect(production.nodeEnv).toBe('production');
    expect(production.otp.otpHmacKey).toBe(k.OTP_HMAC_KEY);
    expect(production.otp.notifyJobKey.toString('base64')).toBe(k.NOTIFY_JOB_KEY);
    expect(production.otp.otpTtlSeconds).toBe(600);
  });

  it('TC-R1-05-73 (a) the settings of the OTP service', () => {
    const env = full();
    expect(loadOtpAppConfig(env)).toStrictEqual({
      nodeEnv: 'test',
      port: 3100,
      redisUrl: 'redis://localhost:6379',
      redisQueueUrl: 'redis://localhost:6379',
      logLevel: 'info',
      trustProxyHops: 0,
      directoryDatabaseUrl: DIRECTORY_URL,
      portalOrigin: 'https://portal.prb.example.test',
      otp: loadOtpConfig(env),
      botCheck: loadBotCheckConfig(env),
      telemetry: loadTelemetryConfig(env),
    });
    expect(loadOtpAppConfig({ ...env, TRUST_PROXY_HOPS: '2' }).trustProxyHops).toBe(2);
    // PORT is the port of the API. It does not replace OTP_PORT.
    const port = failure(() => loadOtpAppConfig({ ...env, OTP_PORT: undefined, PORT: '3000' }));
    expect(port.variables).toEqual(['OTP_PORT']);
    for (const bad of ['0', '65536', 'abc', '']) {
      expect(failure(() => loadOtpAppConfig({ ...env, OTP_PORT: bad })).variables).toEqual([
        'OTP_PORT',
      ]);
    }
    for (const [name, bad] of [
      ['NODE_ENV', 'staging'],
      ['REDIS_URL', 'http://localhost:6379'],
      ['TRUST_PROXY_HOPS', '11'],
      ['OTP_DIRECTORY_DATABASE_URL', 'http://localhost:5432/prb_central'],
    ] as const) {
      expect(failure(() => loadOtpAppConfig({ ...env, [name]: bad })).variables).toEqual([name]);
    }
  });

  it('TC-R1-05-73 (b) no values give 1 ConfigError with all names and no value', () => {
    const error = failure(() => loadOtpAppConfig({}));
    expect(error.variables).toEqual([
      'NODE_ENV',
      'OTP_PORT',
      'REDIS_URL',
      'OTP_DIRECTORY_DATABASE_URL',
      'LOG_LEVEL',
      'PORTAL_ORIGIN',
      'OTP_HMAC_KEY',
      'NOTIFY_JOB_KEY',
      'BOT_CHECK_ADAPTER',
    ]);
    expect(error.message).toBe(
      'Invalid or missing settings: NODE_ENV, OTP_PORT, REDIS_URL, OTP_DIRECTORY_DATABASE_URL, LOG_LEVEL, PORTAL_ORIGIN, OTP_HMAC_KEY, NOTIFY_JOB_KEY, BOT_CHECK_ADAPTER',
    );
  });

  it('TC-R1-05-73 (c) the OTP service reads 1 database setting, the directory URL, and no group', () => {
    const password = testPassword('app');
    const env = {
      ...base(),
      ...keys(),
      CENTRAL_DATABASE_URL: `not-a-url ${password}`,
      API_GROUP: 'admin',
    };
    const config = loadOtpAppConfig(env);
    expect(config.port).toBe(3100);
    expect(JSON.stringify(config)).not.toContain(password);
    expect('apiGroup' in config || 'centralDatabaseUrl' in config).toBe(false);
  });

  it('TC-R1-06-03 (a) S1 loads with the defaults', () => {
    const env = full();
    const config = loadOtpAppConfig(env);
    expect(config.directoryDatabaseUrl).toBe(DIRECTORY_URL);
    expect(config.botCheck).toStrictEqual(loadBotCheckConfig(env));
    // The defaults of the bot check, when no setting names a number.
    const defaults = loadOtpAppConfig({
      NODE_ENV: 'test',
      OTP_PORT: '3100',
      LOG_LEVEL: 'info',
      REDIS_URL: 'redis://localhost:6379',
      OTP_DIRECTORY_DATABASE_URL: DIRECTORY_URL,
      PORTAL_ORIGIN: 'https://portal.prb.example.test',
      BOT_CHECK_ADAPTER: 'pow',
      BOT_CHECK_HMAC_KEY: env.BOT_CHECK_HMAC_KEY,
      ...keys(),
    });
    expect(defaults.botCheck).toStrictEqual({
      adapter: 'pow',
      hmacKey: env.BOT_CHECK_HMAC_KEY,
      difficultyBits: 18,
      challengeTtlSeconds: 300,
      ipFree: 10,
      deviceFree: 5,
      windowSeconds: 600,
    });
    expect(defaults.otp.otpTtlSeconds).toBe(600);
  });

  it.each(NUMERIC)('TC-R1-06-03 (b) the range of %s', (name, min, max, field) => {
    const env = full();
    // The loaded value is the value of the setting, at the lowest and at the highest value.
    for (const value of [min, max]) {
      const botCheck = loadOtpAppConfig({ ...env, [name]: String(value) }).botCheck;
      expect(botCheck[field], `${name}=${String(value)}`).toStrictEqual(value);
    }
    for (const bad of [String(min - 1), String(max + 1)]) {
      const error = failure(() => loadOtpAppConfig({ ...env, [name]: bad }));
      expect(error.variables).toEqual([name]);
      expectNoValue(error, [env.OTP_HMAC_KEY, env.NOTIFY_JOB_KEY, env.BOT_CHECK_HMAC_KEY]);
    }
  });

  it('TC-R1-06-03 (c) the bot-check key needs 32 characters', () => {
    const env = full();
    const short = (env.BOT_CHECK_HMAC_KEY ?? '').slice(0, 31);
    const error = failure(() => loadOtpAppConfig({ ...env, BOT_CHECK_HMAC_KEY: short }));
    expect(error.variables).toEqual(['BOT_CHECK_HMAC_KEY']);
    expectNoValue(error, [short, env.OTP_HMAC_KEY, env.NOTIFY_JOB_KEY]);
  });

  it('TC-R1-06-03 (d) pow needs BOT_CHECK_HMAC_KEY', () => {
    const env = full();
    const without = { ...env, BOT_CHECK_HMAC_KEY: undefined };
    const error = failure(() => loadOtpAppConfig(without));
    expect(error.variables).toEqual(['BOT_CHECK_HMAC_KEY']);
    expectNoValue(error, [env.OTP_HMAC_KEY, env.NOTIFY_JOB_KEY, env.BOT_CHECK_HMAC_KEY]);
  });

  it('TC-R1-06-03 (e) the OTP service needs OTP_DIRECTORY_DATABASE_URL', () => {
    const env = full();
    const error = failure(() =>
      loadOtpAppConfig({ ...env, OTP_DIRECTORY_DATABASE_URL: undefined }),
    );
    expect(error.variables).toEqual(['OTP_DIRECTORY_DATABASE_URL']);
    const password = testPassword('otp-dir');
    const bad = failure(() =>
      loadOtpAppConfig({
        ...env,
        OTP_DIRECTORY_DATABASE_URL: `mysql://prb_otp_dir:${password}@localhost/prb_central`,
      }),
    );
    expect(bad.variables).toEqual(['OTP_DIRECTORY_DATABASE_URL']);
    expectNoValue(bad, [password, env.OTP_HMAC_KEY, env.NOTIFY_JOB_KEY, env.BOT_CHECK_HMAC_KEY]);
    for (const scheme of ['postgres', 'postgresql']) {
      const url = `${scheme}://prb_otp_dir@localhost:5432/prb_central`;
      expect(
        loadOtpAppConfig({ ...env, OTP_DIRECTORY_DATABASE_URL: url }).directoryDatabaseUrl,
      ).toBe(url);
    }
  });

  it('TC-R1-06-03 (names) the OTP service reads no AADHAAR setting', () => {
    // R1-12: only the candidate group of apps/api reads the 2 AADHAAR settings.
    for (const file of [
      '../src/config.ts',
      '../../../packages/bot-check/src/config.ts',
      '../../../packages/notify/src/config.ts',
    ]) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8'), file).not.toContain('AADHAAR');
    }
  });

  it('TC-R1-06-119 (settings) the OTP service needs PORTAL_ORIGIN, an origin, https, or http in development and test', () => {
    const env = full();
    expect(loadOtpAppConfig(env).portalOrigin).toBe('https://portal.prb.example.test');
    const missing = failure(() => loadOtpAppConfig({ ...env, PORTAL_ORIGIN: undefined }));
    expect(missing.variables).toEqual(['PORTAL_ORIGIN']);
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
      const error = failure(() => loadOtpAppConfig({ ...env, PORTAL_ORIGIN: bad }));
      expect(error.variables, bad).toEqual(['PORTAL_ORIGIN']);
      // The error has not the bad value itself (an empty value is in each text).
      const secrets = [env.OTP_HMAC_KEY, env.NOTIFY_JOB_KEY, env.BOT_CHECK_HMAC_KEY];
      expectNoValue(error, bad === '' ? secrets : [bad, ...secrets]);
    }
    for (const nodeEnv of ['development', 'test']) {
      const origin = 'http://localhost:3101';
      const config = loadOtpAppConfig({ ...env, NODE_ENV: nodeEnv, PORTAL_ORIGIN: origin });
      expect(config.portalOrigin).toBe(origin);
    }
    const production = failure(() =>
      loadOtpAppConfig({
        ...env,
        NODE_ENV: 'production',
        TRUST_PROXY_HOPS: '2',
        PORTAL_ORIGIN: 'http://localhost:3101',
      }),
    );
    expect(production.variables).toEqual(['PORTAL_ORIGIN']);
  });

  it('TC-R1-06-04 the fake adapter is refused when NODE_ENV is production', () => {
    const env = { ...base(), ...keys(), BOT_CHECK_ADAPTER: 'fake' };
    const error = failure(() =>
      loadOtpAppConfig({ ...env, NODE_ENV: 'production', TRUST_PROXY_HOPS: '2' }),
    );
    expect(error.variables).toEqual(['BOT_CHECK_ADAPTER']);
    for (const nodeEnv of ['development', 'test']) {
      expect(loadOtpAppConfig({ ...env, NODE_ENV: nodeEnv }).botCheck.adapter).toBe('fake');
    }
  });

  it('TC-R1-39-12 the OTP service reads REDIS_QUEUE_URL', () => {
    // ENVO: the settings of R1-05 and R1-06 with REDIS_URL redis://127.0.0.1:6379.
    const envo = { ...full(), REDIS_URL: 'redis://127.0.0.1:6379' };
    // (a) No setting and (b) an empty setting: the value of REDIS_URL.
    expect(loadOtpAppConfig(envo).redisQueueUrl).toBe('redis://127.0.0.1:6379');
    expect(loadOtpAppConfig({ ...envo, REDIS_QUEUE_URL: '' }).redisQueueUrl).toBe(
      'redis://127.0.0.1:6379',
    );
    // (c) A set value; REDIS_URL does not change.
    const set = loadOtpAppConfig({ ...envo, REDIS_QUEUE_URL: 'redis://queue-redis:6380' });
    expect(set.redisQueueUrl).toBe('redis://queue-redis:6380');
    expect(set.redisUrl).toBe('redis://127.0.0.1:6379');
    // (d) 1 error with the 2 names and no value.
    const error = failure(() =>
      loadOtpAppConfig({ ...envo, REDIS_QUEUE_URL: 'http://queue:6379', OTP_PORT: '0' }),
    );
    expect(error.variables).toEqual(['OTP_PORT', 'REDIS_QUEUE_URL']);
    expect(error.message).toBe('Invalid or missing settings: OTP_PORT, REDIS_QUEUE_URL');
    expectNoValue(error, ['queue:6379', 'http://queue']);
  });

  it('TC-R1-40-10 (otp) a bad endpoint is named with the other bad settings', () => {
    const error = failure(() =>
      loadOtpAppConfig({
        ...full(),
        OTEL_EXPORTER_OTLP_ENDPOINT: 'otel-collector:4318',
        OTP_PORT: '0',
      }),
    );
    expect(error.variables).toEqual(['OTP_PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']);
    expect(error.message).toBe(
      'Invalid or missing settings: OTP_PORT, OTEL_EXPORTER_OTLP_ENDPOINT',
    );
    expectNoValue(error, ['otel-collector', '4318']);
  });
});

describe('loadOtpAppConfig, TRUST_PROXY_HOPS in production', () => {
  it('TC-R1-46-70 (otp) the OTP service does not start in production with no TRUST_PROXY_HOPS', () => {
    const env = { ...full(), NODE_ENV: 'production' };
    const error = failure(() => loadOtpAppConfig(env));
    expect(error.variables).toEqual(['TRUST_PROXY_HOPS']);
    expectNoValue(
      error,
      Object.values(env).filter((value) => value.length >= 8),
    );
    expect(loadOtpAppConfig({ ...env, TRUST_PROXY_HOPS: '2' }).trustProxyHops).toBe(2);
    expect(loadOtpAppConfig(full()).trustProxyHops).toBe(0);
  });
});
