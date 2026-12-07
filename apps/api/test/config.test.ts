// The settings of the API (loadApiConfig): the settings of all services and, for the candidate
// group, the OTP settings of @prb/notify (item plan P1). The admin group reads no OTP key.
import { ConfigError } from '@prb/config';
import { notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import { LogCapture, testConfig } from './helpers.js';

// Made at run time (no secret text in the repository).
const DB_PASSWORD = testPassword('app');
const urls = { postgresUrl: inject('postgresUrl'), redisUrl: inject('redisUrl') };

// The settings of all services, without a key and without an adapter setting.
function base(group: string): Record<string, string> {
  return {
    NODE_ENV: 'test',
    API_GROUP: group,
    PORT: '3000',
    CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
    REDIS_URL: 'redis://localhost:6379',
    LOG_LEVEL: 'info',
  };
}

// The 2 keys of notifyTestEnv(), without the adapter settings of the worker.
function keys(): { OTP_HMAC_KEY: string; NOTIFY_JOB_KEY: string } {
  const env = notifyTestEnv();
  return { OTP_HMAC_KEY: env.OTP_HMAC_KEY, NOTIFY_JOB_KEY: env.NOTIFY_JOB_KEY };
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

describe('loadApiConfig', () => {
  it('TC-R1-05-03 (API) the candidate group needs the 2 keys and the admin group does not', async () => {
    const { NOTIFY_JOB_KEY } = keys();
    const missing = failure(() => loadApiConfig({ ...base('candidate'), NOTIFY_JOB_KEY }));
    expect(missing.variables).toContain('OTP_HMAC_KEY');
    for (const text of [missing.message, String(missing), JSON.stringify(missing)]) {
      expect(text).not.toContain(NOTIFY_JOB_KEY);
      expect(text).not.toContain(DB_PASSWORD);
    }

    // 1 ConfigError with the variables of both load functions.
    const both = failure(() =>
      loadApiConfig({ ...base('candidate'), LOG_LEVEL: 'loud', NOTIFY_JOB_KEY }),
    );
    expect(both.variables).toEqual(['LOG_LEVEL', 'OTP_HMAC_KEY']);

    const admin = loadApiConfig(base('admin'));
    expect(admin.apiGroup).toBe('admin');
    expect('otp' in admin).toBe(false);
    // The admin group does not read the keys: a bad key does not stop it.
    expect('otp' in loadApiConfig({ ...base('admin'), OTP_HMAC_KEY: 'short' })).toBe(false);

    const k = keys();
    const production = loadApiConfig({ ...base('candidate'), NODE_ENV: 'production', ...k });
    expect(production.nodeEnv).toBe('production');
    expect(production.otp?.otpHmacKey).toBe(k.OTP_HMAC_KEY);
    expect(production.otp?.notifyJobKey.toString('base64')).toBe(k.NOTIFY_JOB_KEY);
    expect(production.otp?.otpTtlSeconds).toBe(300);

    const config = testConfig('candidate', urls);
    delete config.otp;
    const rejected = await createApp(config, { logStream: new LogCapture() }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(rejected).toBeInstanceOf(ConfigError);
    expect((rejected as ConfigError).variables).toEqual(['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY']);
  });
});
