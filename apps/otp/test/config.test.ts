// The settings of the OTP service (loadOtpAppConfig, owner decision O1): the settings of the
// process and the OTP settings of @prb/notify (item plan P1). A bad setting gives 1 ConfigError
// that names the variables, never a value. The OTP service reads no database setting, no group
// and no adapter setting. It reads its port from OTP_PORT (lead change L10).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ConfigError } from '@prb/config';
import { loadOtpConfig } from '@prb/notify';
import { notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadOtpAppConfig } from '../src/config.js';

const mainJs = fileURLToPath(new URL('../dist/main.js', import.meta.url));

// The 2 keys of notifyTestEnv(), without the adapter settings of the worker.
function keys(): { OTP_HMAC_KEY: string; NOTIFY_JOB_KEY: string } {
  const env = notifyTestEnv();
  return { OTP_HMAC_KEY: env.OTP_HMAC_KEY, NOTIFY_JOB_KEY: env.NOTIFY_JOB_KEY };
}

// The settings of TC-R1-05-73, without the keys.
function base(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    OTP_PORT: '3100',
    LOG_LEVEL: 'info',
    REDIS_URL: 'redis://localhost:6379',
  };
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
    const production = loadOtpAppConfig({ ...base(), NODE_ENV: 'production', ...k });
    expect(production.nodeEnv).toBe('production');
    expect(production.otp.otpHmacKey).toBe(k.OTP_HMAC_KEY);
    expect(production.otp.notifyJobKey.toString('base64')).toBe(k.NOTIFY_JOB_KEY);
    expect(production.otp.otpTtlSeconds).toBe(300);
  });

  it('TC-R1-05-73 (a) the settings of the OTP service', () => {
    const env = { ...base(), ...keys() };
    expect(loadOtpAppConfig(env)).toStrictEqual({
      nodeEnv: 'test',
      port: 3100,
      redisUrl: 'redis://localhost:6379',
      logLevel: 'info',
      trustProxyHops: 0,
      otp: loadOtpConfig(env),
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
      'LOG_LEVEL',
      'OTP_HMAC_KEY',
      'NOTIFY_JOB_KEY',
    ]);
    expect(error.message).toBe(
      'Invalid or missing settings: NODE_ENV, OTP_PORT, REDIS_URL, LOG_LEVEL, OTP_HMAC_KEY, NOTIFY_JOB_KEY',
    );
  });

  it('TC-R1-05-73 (c) the OTP service reads no database setting and no group', () => {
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

  it('TC-R1-05-73 (d) main.js stops with exit code 1 and writes only the names', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: { PATH: process.env.PATH },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    const started = Date.now();
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(1);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(stdout).toBe('');
    expect(stderr).toBe(
      'Invalid or missing settings: NODE_ENV, OTP_PORT, REDIS_URL, LOG_LEVEL, OTP_HMAC_KEY, NOTIFY_JOB_KEY\n',
    );
  });
});
