import { randomBytes } from 'node:crypto';
import { ConfigError } from '@prb/config';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadNotifyConfig, loadOtpConfig } from '../src/index.js';

// The required values of S0. Each call makes new keys.
function env(): NodeJS.ProcessEnv {
  return { NODE_ENV: 'test', ...notifyTestEnv() };
}

type Loader = (env: NodeJS.ProcessEnv) => unknown;

function configError(load: Loader, values: NodeJS.ProcessEnv): ConfigError {
  try {
    load(values);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('the load function did not throw');
}

// Each text that can show an error: none may hold the given value.
function errorTexts(error: ConfigError): string[] {
  return [
    error.message,
    String(error),
    JSON.stringify(error),
    error.stack ?? '',
    JSON.stringify(error.variables),
  ];
}

// The environment with 1 value changed. An undefined value removes the name.
function withValue(
  values: NodeJS.ProcessEnv,
  name: string,
  value: string | undefined,
): NodeJS.ProcessEnv {
  const entries = Object.entries(values).filter(([key]) => key !== name);
  return Object.fromEntries(value === undefined ? entries : [...entries, [name, value]]);
}

function valuesOf(object: object): unknown[] {
  return Object.values(object);
}

// A text of n characters, made at run time (base64url of random bytes).
function randomText(length: number): string {
  return randomBytes(48).toString('base64url').slice(0, length);
}

const LOADERS: [string, Loader][] = [
  ['loadNotifyConfig', loadNotifyConfig],
  ['loadOtpConfig', loadOtpConfig],
];

// The 14 numeric settings: name, key of the result, lowest, highest.
const NUMBERS: [string, string, number, number][] = [
  ['OTP_TTL_SECONDS', 'otpTtlSeconds', 60, 900],
  ['OTP_MAX_TRIES', 'otpMaxTries', 1, 10],
  ['OTP_RESEND_COOLDOWN_SECONDS', 'resendCooldownSeconds', 30, 600],
  ['OTP_RECIPIENT_LIMIT', 'recipientLimit', 1, 100],
  ['OTP_RECIPIENT_WINDOW_SECONDS', 'recipientWindowSeconds', 600, 86400],
  ['OTP_RECIPIENT_DAY_LIMIT', 'recipientDayLimit', 1, 100],
  ['OTP_IP_LIMIT', 'ipLimit', 1, 10000],
  ['OTP_IP_WINDOW_SECONDS', 'ipWindowSeconds', 60, 86400],
  ['OTP_VERIFY_IP_LIMIT', 'verifyIpLimit', 1, 10000],
  ['OTP_VERIFY_IP_WINDOW_SECONDS', 'verifyIpWindowSeconds', 60, 86400],
  ['OTP_VERIFICATION_TTL_SECONDS', 'verificationTtlSeconds', 60, 1800],
  ['NOTIFY_ATTEMPTS', 'attempts', 1, 10],
  ['NOTIFY_BACKOFF_MS', 'backoffMs', 100, 60000],
  ['NOTIFY_CONCURRENCY', 'concurrency', 1, 100],
];

const OTP_CONFIG_KEYS = [
  'attempts',
  'backoffMs',
  'ipLimit',
  'ipWindowSeconds',
  'notifyJobKey',
  'otpHmacKey',
  'otpMaxTries',
  'otpTtlSeconds',
  'recipientDayLimit',
  'recipientLimit',
  'recipientWindowSeconds',
  'resendCooldownSeconds',
  'verificationTtlSeconds',
  'verifyIpLimit',
  'verifyIpWindowSeconds',
];

const NOTIFY_CONFIG_KEYS = [
  ...OTP_CONFIG_KEYS,
  'allowFakeSenders',
  'concurrency',
  'emailAdapter',
  'emailFrom',
  'smsAdapter',
  'smsDltEntityId',
  'smtpRequireTls',
].sort();

describe('loadNotifyConfig and loadOtpConfig', () => {
  it('TC-R1-06-01 the default life of a code is 600 s', () => {
    const values = withValue(env(), 'OTP_TTL_SECONDS', undefined);
    expect(loadOtpConfig(values).otpTtlSeconds).toBe(600);
    expect(loadNotifyConfig(values).otpTtlSeconds).toBe(600);
  });

  it('TC-R1-122-11 the default limit of the day is 15 codes for 1 recipient', () => {
    const values = withValue(env(), 'OTP_RECIPIENT_DAY_LIMIT', undefined);
    expect(loadOtpConfig(values).recipientDayLimit).toBe(15);
    expect(loadNotifyConfig(values).recipientDayLimit).toBe(15);
  });

  it('TC-R1-05-01 the required values give the defaults', () => {
    const values = env();
    const config = loadNotifyConfig(values);
    expect(config).toMatchObject({
      otpTtlSeconds: 600,
      otpMaxTries: 5,
      resendCooldownSeconds: 60,
      recipientLimit: 5,
      recipientWindowSeconds: 3600,
      recipientDayLimit: 15,
      ipLimit: 120,
      ipWindowSeconds: 600,
      verifyIpLimit: 240,
      verifyIpWindowSeconds: 600,
      verificationTtlSeconds: 600,
      attempts: 4,
      backoffMs: 2000,
      concurrency: 20,
      otpHmacKey: values.OTP_HMAC_KEY,
      smsAdapter: 'fake',
      emailAdapter: 'memory',
      emailFrom: 'no-reply@prb.example.test',
      smsDltEntityId: '1001000000000000001',
      allowFakeSenders: false,
      smtpRequireTls: false,
    });
    expect(config.notifyJobKey.equals(Buffer.from(values.NOTIFY_JOB_KEY ?? '', 'base64'))).toBe(
      true,
    );
    expect(config.notifyJobKey).toHaveLength(32);
    expect(Object.keys(config)).not.toContain('smtpUrl');

    // The API settings: the same values, without the worker settings.
    const otp = loadOtpConfig(values);
    expect(otp).toMatchObject({ otpTtlSeconds: 600, attempts: 4, backoffMs: 2000 });
    expect(otp.otpHmacKey).toBe(values.OTP_HMAC_KEY);
    expect(otp.notifyJobKey.equals(config.notifyJobKey)).toBe(true);
  });

  describe.each(NUMBERS)('TC-R1-05-02 %s', (name, key, lowest, highest) => {
    it.each([lowest, highest])(`TC-R1-05-02 ${name}=%s loads with that value`, (value) => {
      const config = loadNotifyConfig({ ...env(), [name]: String(value) });
      expect(config[key as keyof typeof config]).toBe(value);
      if (name !== 'NOTIFY_CONCURRENCY') {
        const otp = loadOtpConfig({ ...env(), [name]: String(value) });
        expect(otp[key as keyof typeof otp]).toBe(value);
      }
    });

    it.each([String(lowest - 1), String(highest + 1), '', 'abc', '1.5', '-1', '0x10'])(
      `TC-R1-05-02 ${name}=%j is refused and only the name is shown`,
      (value) => {
        const loaders = name === 'NOTIFY_CONCURRENCY' ? LOADERS.slice(0, 1) : LOADERS;
        for (const [, load] of loaders) {
          const error = configError(load, { ...env(), [name]: value });
          expect(error.variables).toEqual([name]);
          expect(error.message).toContain(name);
          // A short value can be in the line numbers of the stack: check the message only.
          if (value !== '') expect(error.message).not.toContain(value);
        }
      },
    );
  });

  describe.each(LOADERS)('TC-R1-05-03 %s', (_label, load) => {
    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['31 characters', randomText(31)],
    ])('TC-R1-05-03 OTP_HMAC_KEY %s is refused and never shown', (_case, value) => {
      const error = configError(load, withValue(env(), 'OTP_HMAC_KEY', value));
      expect(error.variables).toEqual(['OTP_HMAC_KEY']);
      if (value) {
        for (const text of errorTexts(error)) expect(text).not.toContain(value);
      }
    });

    it('TC-R1-05-03 OTP_HMAC_KEY of 32 characters loads', () => {
      const key = randomText(32);
      expect(loadOtpConfig({ ...env(), OTP_HMAC_KEY: key }).otpHmacKey).toBe(key);
      expect(load({ ...env(), OTP_HMAC_KEY: key })).toMatchObject({ otpHmacKey: key });
    });

    it.each([
      ['missing', undefined],
      ['base64 of 31 bytes', randomBytes(31).toString('base64')],
      ['base64 of 33 bytes', randomBytes(33).toString('base64')],
      ['not base64', 'not-base64!'],
    ])('TC-R1-05-03 NOTIFY_JOB_KEY %s is refused and never shown', (_case, value) => {
      const error = configError(load, withValue(env(), 'NOTIFY_JOB_KEY', value));
      expect(error.variables).toEqual(['NOTIFY_JOB_KEY']);
      if (value) {
        for (const text of errorTexts(error)) expect(text).not.toContain(value);
      }
    });

    it('TC-R1-05-03 NOTIFY_JOB_KEY of 32 bytes loads', () => {
      const bytes = randomBytes(32);
      const config = load({ ...env(), NOTIFY_JOB_KEY: bytes.toString('base64') }) as {
        notifyJobKey: Buffer;
      };
      expect(config.notifyJobKey.equals(bytes)).toBe(true);
    });

    it('TC-R1-05-03 2 bad keys are named in the order of the schema, with no value', () => {
      const hmac = randomText(31);
      const job = randomBytes(31).toString('base64');
      const error = configError(load, { ...env(), OTP_HMAC_KEY: hmac, NOTIFY_JOB_KEY: job });
      expect(error.variables).toEqual(['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY']);
      for (const text of errorTexts(error)) {
        expect(text).not.toContain(hmac);
        expect(text).not.toContain(job);
      }
    });
  });

  it.each(['development', 'test'])(
    'TC-R1-05-04 (a) NODE_ENV=%s loads the fake and the memory adapters',
    (nodeEnv) => {
      const config = loadNotifyConfig({ ...env(), NODE_ENV: nodeEnv });
      expect(config.smsAdapter).toBe('fake');
      expect(config.emailAdapter).toBe('memory');
    },
  );

  it.each([
    ['(b) without SMTP_URL', undefined],
    ['(c) with an http URL', 'http://127.0.0.1:1025'],
    ['(c) with a URL that is not valid', 'smtp//127.0.0.1:1025'],
    ['(c) with no host', 'smtp:'],
  ])('TC-R1-05-04 %s EMAIL_ADAPTER=smtp is refused', (_case, url) => {
    const values = withValue({ ...env(), EMAIL_ADAPTER: 'smtp' }, 'SMTP_URL', url);
    expect(configError(loadNotifyConfig, values).variables).toEqual(['SMTP_URL']);
  });

  it.each(['smtp://127.0.0.1:1025', 'smtps://mail.example.test:465'])(
    'TC-R1-05-04 (d) EMAIL_ADAPTER=smtp with SMTP_URL=%s loads',
    (url) => {
      const config = loadNotifyConfig({ ...env(), EMAIL_ADAPTER: 'smtp', SMTP_URL: url });
      expect(config.emailAdapter).toBe('smtp');
      expect(config.smtpUrl).toBe(url);
    },
  );

  it('TC-R1-05-04 (e) NODE_ENV=production refuses the fake and the memory adapters', () => {
    expect(configError(loadNotifyConfig, { ...env(), NODE_ENV: 'production' }).variables).toEqual([
      'SMS_ADAPTER',
      'EMAIL_ADAPTER',
    ]);
    // Owner decision O7: the same with NOTIFY_ALLOW_FAKE_SENDERS=false.
    expect(
      configError(loadNotifyConfig, {
        ...env(),
        NODE_ENV: 'production',
        NOTIFY_ALLOW_FAKE_SENDERS: 'false',
      }).variables,
    ).toEqual(['SMS_ADAPTER', 'EMAIL_ADAPTER']);
    // A NODE_ENV that is not development or test has the same rule.
    expect(
      configError(loadNotifyConfig, withValue(env(), 'NODE_ENV', undefined)).variables,
    ).toEqual(['SMS_ADAPTER', 'EMAIL_ADAPTER']);
    // With production, only the fake SMS adapter is refused when the email adapter is smtp.
    expect(
      configError(loadNotifyConfig, {
        ...env(),
        NODE_ENV: 'production',
        EMAIL_ADAPTER: 'smtp',
        SMTP_URL: 'smtp://127.0.0.1:1025',
      }).variables,
    ).toEqual(['SMS_ADAPTER']);
  });

  // Owner decision O7: an explicit setting (default off) lets a system that is not development or
  // test use the fake SMS and the memory email senders (for example a staging system).
  describe('TC-R1-05-69 NOTIFY_ALLOW_FAKE_SENDERS', () => {
    const production = (value: string | undefined): NodeJS.ProcessEnv =>
      withValue({ ...env(), NODE_ENV: 'production' }, 'NOTIFY_ALLOW_FAKE_SENDERS', value);

    it('TC-R1-05-69 (a) true loads the fake and the memory adapters with NODE_ENV=production', () => {
      const config = loadNotifyConfig(production('true'));
      expect(config.allowFakeSenders).toBe(true);
      expect(config.smsAdapter).toBe('fake');
      expect(config.emailAdapter).toBe('memory');
    });

    it('TC-R1-05-69 (b) false refuses them', () => {
      expect(configError(loadNotifyConfig, production('false')).variables).toEqual([
        'SMS_ADAPTER',
        'EMAIL_ADAPTER',
      ]);
    });

    it.each(['TRUE', '1', 'yes', ''])('TC-R1-05-69 (c) %j is refused and never shown', (value) => {
      const error = configError(loadNotifyConfig, production(value));
      expect(error.variables).toContain('NOTIFY_ALLOW_FAKE_SENDERS');
      if (value !== '') expect(error.message).not.toContain(value);
    });

    it('TC-R1-05-69 (d) NODE_ENV=test without the setting gives false', () => {
      expect(loadNotifyConfig(env()).allowFakeSenders).toBe(false);
    });

    it('TC-R1-05-69 (e) loadOtpConfig does not read the setting', () => {
      const config = loadOtpConfig({ ...env(), NOTIFY_ALLOW_FAKE_SENDERS: 'yes' });
      expect(Object.keys(config).sort()).toEqual(OTP_CONFIG_KEYS);
    });
  });

  it('TC-R1-05-04 (f) SMS_ADAPTER=twilio and (g) SMS_ADAPTER missing are refused', () => {
    expect(configError(loadNotifyConfig, { ...env(), SMS_ADAPTER: 'twilio' }).variables).toEqual([
      'SMS_ADAPTER',
    ]);
    expect(
      configError(loadNotifyConfig, withValue(env(), 'SMS_ADAPTER', undefined)).variables,
    ).toEqual(['SMS_ADAPTER']);
  });

  it('TC-R1-05-04 (API) loadOtpConfig with NODE_ENV=production and no adapter setting loads', () => {
    const values = env();
    const config = loadOtpConfig({
      NODE_ENV: 'production',
      OTP_HMAC_KEY: values.OTP_HMAC_KEY,
      NOTIFY_JOB_KEY: values.NOTIFY_JOB_KEY,
    });
    expect(config.otpHmacKey).toBe(values.OTP_HMAC_KEY);
    expect(Object.keys(config).sort()).toEqual(OTP_CONFIG_KEYS);
  });

  it.each([
    ['EMAIL_ADAPTER', 'sendgrid'],
    ['EMAIL_ADAPTER', undefined],
    ['EMAIL_FROM', undefined],
    ['EMAIL_FROM', 'no-reply'],
    ['EMAIL_FROM', 'no reply@prb.example.test'],
    ['EMAIL_FROM', 'no-reply@-prb.example.test'],
    ['EMAIL_FROM', 'no-reply@prb-.example.test'],
    ['EMAIL_FROM', 'no-reply@localhost'],
    ['EMAIL_FROM', `${'a'.repeat(65)}@prb.example.test`],
    ['EMAIL_FROM', `no-reply@${Array(4).fill('a'.repeat(63)).join('.')}.test`],
    ['SMS_DLT_ENTITY_ID', undefined],
    ['SMS_DLT_ENTITY_ID', '100100000000000000'],
    ['SMS_DLT_ENTITY_ID', '10010000000000000011'],
    ['SMS_DLT_ENTITY_ID', '100100000000000000a'],
  ])('TC-R1-05-04 (other adapter settings) %s=%j is refused', (name, value) => {
    expect(configError(loadNotifyConfig, withValue(env(), name, value)).variables).toEqual([name]);
  });

  it('TC-R1-05-04 (other adapter settings) EMAIL_FROM is kept in its normal form', () => {
    expect(
      loadNotifyConfig({ ...env(), EMAIL_FROM: ' No-Reply@PRB.Example.Test ' }).emailFrom,
    ).toBe('no-reply@prb.example.test');
  });

  it.each(['test', 'development'])(
    'TC-R1-05-26 (settings object) no setting chooses a code (NODE_ENV=%s)',
    (nodeEnv) => {
      const values: NodeJS.ProcessEnv = {
        ...env(),
        NODE_ENV: nodeEnv,
        OTP_FIXED_CODE: '000000',
        OTP_MASTER_CODE: '666666',
        OTP_BYPASS: 'true',
        MASTER_OTP: '000000',
        OTP_TEST_CODE: '123456',
      };
      const otp = loadOtpConfig(values);
      const notify = loadNotifyConfig(values);
      expect(Object.keys(otp).sort()).toEqual(OTP_CONFIG_KEYS);
      expect(Object.keys(notify).sort()).toEqual(NOTIFY_CONFIG_KEYS);
      for (const value of [...valuesOf(otp), ...valuesOf(notify)]) {
        expect(['000000', '666666', '123456', 'true']).not.toContain(value);
      }
    },
  );
});
