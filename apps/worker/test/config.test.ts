// The settings of the worker (loadWorkerConfig): the settings of all services, the audit
// settings, the summary settings and the notify settings. A bad setting gives a ConfigError that
// names the variables, never a value.
import { ConfigError } from '@prb/config';
import { loadOtpConfig } from '@prb/notify';
import { loadTelemetryConfig } from '@prb/telemetry';
import { notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';

// Made at run time (no secret text in the repository).
const SECRET = testPassword('s3');
const DB_PASSWORD = testPassword('app');
// The settings of @prb/notify (R1-05), with keys made at run time.
const NOTIFY = notifyTestEnv();
// With a NODE_ENV that is not development or test, the notify settings refuse the fake SMS adapter
// and the memory email adapter (R1-05, TC-R1-05-04 (e)).
const FAKE_ADAPTERS = ['SMS_ADAPTER', 'EMAIL_ADAPTER'];
// No adapter setting: the worker starts without the notification worker (lead change L6).
const NO_ADAPTERS = { SMS_ADAPTER: undefined, EMAIL_ADAPTER: undefined };

// The valid worker environment of TC-R1-03-80.
function env(changes: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const all: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
    REDIS_URL: 'redis://localhost:6379',
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ACCESS_KEY_ID: 's3-test-id',
    AUDIT_S3_SECRET_ACCESS_KEY: SECRET,
    AUDIT_RETENTION_DAYS: '3650',
    ...NOTIFY,
    ...changes,
  };
  // A change to undefined removes the variable.
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
}

// The error of a load that must fail. Its texts never hold the secret key or the database password.
function configError(environment: NodeJS.ProcessEnv): ConfigError {
  let error: unknown;
  try {
    loadWorkerConfig(environment);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  const configErrorOf = error as ConfigError;
  for (const text of [configErrorOf.message, String(error), JSON.stringify(error)]) {
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(DB_PASSWORD);
  }
  return configErrorOf;
}

function variablesOf(environment: NodeJS.ProcessEnv): string[] {
  return configError(environment).variables;
}

describe('loadWorkerConfig', () => {
  it('TC-R1-03-80 the retention days are a whole number from 1 to 36500, and the bucket is not empty', () => {
    const config = loadWorkerConfig(env());
    expect(config).toEqual({
      nodeEnv: 'test',
      apiGroup: 'candidate',
      port: 3000,
      centralDatabaseUrl: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
      redisUrl: 'redis://localhost:6379',
      redisQueueUrl: 'redis://localhost:6379',
      logLevel: 'info',
      trustProxyHops: 0,
      audit: {
        s3: {
          bucket: 'prb-audit-test',
          endpoint: undefined,
          region: 'ap-south-1',
          accessKeyId: 's3-test-id',
          secretAccessKey: SECRET,
        },
        retentionDays: 3650,
        linkIntervalSeconds: 60,
        unlinkedMaxAgeMinutes: 60,
        checkWindowDays: 7,
      },
      summary: { copyIntervalSeconds: 5, batchSize: 1000 },
      // The values of TC-R1-05-01.
      notify: {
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
        otpHmacKey: NOTIFY.OTP_HMAC_KEY,
        notifyJobKey: Buffer.from(NOTIFY.NOTIFY_JOB_KEY, 'base64'),
        concurrency: 20,
        smsAdapter: 'fake',
        emailAdapter: 'memory',
        emailFrom: 'no-reply@prb.example.test',
        smsDltEntityId: '1001000000000000001',
        allowFakeSenders: false,
        smtpRequireTls: false,
      },
      files: null,
      documents: { chromiumPath: undefined, renderTimeoutMs: 30000 },
      telemetry: loadTelemetryConfig(env()),
    });
    for (const days of [1, 3650, 36500]) {
      expect(
        loadWorkerConfig(env({ AUDIT_RETENTION_DAYS: String(days) })).audit.retentionDays,
      ).toBe(days);
    }
    for (const bad of ['0', '-1', '36501', '3.5', 'abc', '', undefined]) {
      expect(variablesOf(env({ AUDIT_RETENTION_DAYS: bad })), String(bad)).toEqual([
        'AUDIT_RETENTION_DAYS',
      ]);
    }
    expect(variablesOf(env({ AUDIT_S3_BUCKET: '' }))).toEqual(['AUDIT_S3_BUCKET']);
    expect(variablesOf(env({ AUDIT_S3_BUCKET: undefined }))).toEqual(['AUDIT_S3_BUCKET']);
  });

  it('TC-R1-03-80 (all variables) a bad setting of all services and a bad audit setting are named together', () => {
    expect(
      variablesOf(env({ REDIS_URL: 'http://localhost:6379', AUDIT_RETENTION_DAYS: '0' })),
    ).toEqual(['REDIS_URL', 'AUDIT_RETENTION_DAYS']);
  });

  it('TC-R1-39-13 the worker reads REDIS_QUEUE_URL', () => {
    // (a) No setting: the value of REDIS_URL.
    const unset = loadWorkerConfig(env());
    expect(unset.redisQueueUrl).toBe(unset.redisUrl);
    // (b) A set value.
    expect(
      loadWorkerConfig(env({ REDIS_QUEUE_URL: 'redis://queue-redis:6380' })).redisQueueUrl,
    ).toBe('redis://queue-redis:6380');
    // (c) A bad value is named together with a bad audit setting.
    expect(
      variablesOf(env({ REDIS_QUEUE_URL: 'queue-redis', AUDIT_RETENTION_DAYS: 'abc' })),
    ).toEqual(['REDIS_QUEUE_URL', 'AUDIT_RETENTION_DAYS']);
  });

  it('TC-R1-03-80 (endpoint) AUDIT_S3_ENDPOINT is optional, and must be an http or https URL', () => {
    expect(
      loadWorkerConfig(env({ AUDIT_S3_ENDPOINT: 'http://localhost:8333' })).audit.s3.endpoint,
    ).toBe('http://localhost:8333');
    expect(
      loadWorkerConfig(env({ AUDIT_S3_ENDPOINT: 'https://s3.ap-south-1.amazonaws.com' })).audit.s3
        .endpoint,
    ).toBe('https://s3.ap-south-1.amazonaws.com');
    for (const bad of ['localhost:8333', 'not a url', '', 'ftp://localhost:8333', 'http://']) {
      expect(variablesOf(env({ AUDIT_S3_ENDPOINT: bad })), bad).toEqual(['AUDIT_S3_ENDPOINT']);
    }
  });

  it('TC-R1-03-80 (endpoint user info) AUDIT_S3_ENDPOINT with a user name or password is refused without the secret', () => {
    for (const bad of [
      'http://key:secret@localhost:9000',
      'http://key@localhost:9000',
      'http://:secret@localhost:9000',
    ]) {
      expect(variablesOf(env({ AUDIT_S3_ENDPOINT: bad })), bad).toEqual(['AUDIT_S3_ENDPOINT']);
      try {
        loadWorkerConfig(env({ AUDIT_S3_ENDPOINT: bad }));
        expect.unreachable();
      } catch (error) {
        expect((error as Error).message).not.toContain('secret');
        expect(String(error)).not.toContain('secret');
        expect(JSON.stringify(error)).not.toContain('secret');
      }
    }
    expect(
      loadWorkerConfig(env({ AUDIT_S3_ENDPOINT: 'http://localhost:9000' })).audit.s3.endpoint,
    ).toBe('http://localhost:9000');
  });

  it('TC-R1-03-80 (endpoint http only in development and test) a plain http endpoint is refused in production and without a known NODE_ENV', () => {
    const http = 'http://store:8333';
    const https = 'https://s3.ap-south-1.amazonaws.com';
    // The worker environment without the 2 adapter settings: the notification worker is off
    // (lead change L6), so the notify settings name no variable.
    const noAdapters = (changes: Record<string, string | undefined>) =>
      env({ ...NO_ADAPTERS, ...changes });
    // production, or a missing or other NODE_ENV (fail closed): http is refused.
    expect(variablesOf(noAdapters({ NODE_ENV: 'production', AUDIT_S3_ENDPOINT: http }))).toEqual([
      'AUDIT_S3_ENDPOINT',
    ]);
    expect(variablesOf(noAdapters({ NODE_ENV: undefined, AUDIT_S3_ENDPOINT: http }))).toEqual([
      'NODE_ENV',
      'AUDIT_S3_ENDPOINT',
    ]);
    expect(variablesOf(noAdapters({ NODE_ENV: 'staging', AUDIT_S3_ENDPOINT: http }))).toEqual([
      'NODE_ENV',
      'AUDIT_S3_ENDPOINT',
    ]);
    // With another bad audit setting, both are named.
    expect(
      variablesOf(
        noAdapters({ NODE_ENV: 'production', AUDIT_S3_ENDPOINT: http, AUDIT_RETENTION_DAYS: '0' }),
      ),
    ).toEqual(['AUDIT_S3_ENDPOINT', 'AUDIT_RETENTION_DAYS']);
    // https and "not set" (AWS) work in each environment; http in development and test.
    for (const nodeEnv of ['production', 'development', 'test']) {
      expect(
        loadWorkerConfig(noAdapters({ NODE_ENV: nodeEnv, AUDIT_S3_ENDPOINT: https })).audit.s3
          .endpoint,
        nodeEnv,
      ).toBe(https);
      expect(
        loadWorkerConfig(noAdapters({ NODE_ENV: nodeEnv, AUDIT_S3_ENDPOINT: undefined })).audit.s3
          .endpoint,
        nodeEnv,
      ).toBeUndefined();
    }
    for (const nodeEnv of ['development', 'test']) {
      expect(
        loadWorkerConfig(noAdapters({ NODE_ENV: nodeEnv, AUDIT_S3_ENDPOINT: http })).audit.s3
          .endpoint,
        nodeEnv,
      ).toBe(http);
    }
    // In production the fake adapters stay refused: the endpoint is not named.
    for (const endpoint of [https, undefined]) {
      expect(
        variablesOf(env({ NODE_ENV: 'production', AUDIT_S3_ENDPOINT: endpoint })),
        String(endpoint),
      ).toEqual(FAKE_ADAPTERS);
    }
  });

  it('TC-R1-03-108 the link interval and the age of an unlinked row have a default and limits', () => {
    expect(loadWorkerConfig(env()).audit.linkIntervalSeconds).toBe(60);
    // 3600 s is 60 minutes, the default age: the age must be more than the interval, so this
    // test sets an age of 61 minutes for the interval 3600.
    for (const seconds of [10, 3600]) {
      expect(
        loadWorkerConfig(
          env({
            AUDIT_LINK_INTERVAL_SECONDS: String(seconds),
            AUDIT_UNLINKED_MAX_AGE_MINUTES: '61',
          }),
        ).audit.linkIntervalSeconds,
      ).toBe(seconds);
    }
    expect(
      loadWorkerConfig(env({ AUDIT_LINK_INTERVAL_SECONDS: '10' })).audit.linkIntervalSeconds,
    ).toBe(10);
    expect(variablesOf(env({ AUDIT_LINK_INTERVAL_SECONDS: '3600' }))).toEqual([
      'AUDIT_LINK_INTERVAL_SECONDS',
      'AUDIT_UNLINKED_MAX_AGE_MINUTES',
    ]);
    for (const bad of ['9', '3601', '0', '1.5', 'abc', '']) {
      expect(variablesOf(env({ AUDIT_LINK_INTERVAL_SECONDS: bad })), bad).toEqual([
        'AUDIT_LINK_INTERVAL_SECONDS',
      ]);
    }

    expect(loadWorkerConfig(env()).audit.unlinkedMaxAgeMinutes).toBe(60);
    for (const minutes of [5, 10080]) {
      expect(
        loadWorkerConfig(env({ AUDIT_UNLINKED_MAX_AGE_MINUTES: String(minutes) })).audit
          .unlinkedMaxAgeMinutes,
      ).toBe(minutes);
    }
    for (const bad of ['4', '10081', 'abc', '']) {
      expect(variablesOf(env({ AUDIT_UNLINKED_MAX_AGE_MINUTES: bad })), bad).toEqual([
        'AUDIT_UNLINKED_MAX_AGE_MINUTES',
      ]);
    }

    // The age in seconds must be more than the interval.
    expect(
      variablesOf(
        env({ AUDIT_LINK_INTERVAL_SECONDS: '600', AUDIT_UNLINKED_MAX_AGE_MINUTES: '10' }),
      ),
    ).toEqual(['AUDIT_LINK_INTERVAL_SECONDS', 'AUDIT_UNLINKED_MAX_AGE_MINUTES']);
    const config = loadWorkerConfig(
      env({ AUDIT_LINK_INTERVAL_SECONDS: '600', AUDIT_UNLINKED_MAX_AGE_MINUTES: '11' }),
    );
    expect(config.audit.linkIntervalSeconds).toBe(600);
    expect(config.audit.unlinkedMaxAgeMinutes).toBe(11);
  });

  it('TC-R1-03-115 the region has a default, and the 2 S3 keys are both set or both not set', () => {
    const none = env({ AUDIT_S3_ACCESS_KEY_ID: undefined, AUDIT_S3_SECRET_ACCESS_KEY: undefined });
    const config = loadWorkerConfig(none);
    expect(config.audit.s3.region).toBe('ap-south-1');
    expect(config.audit.s3.accessKeyId).toBeUndefined();
    expect(config.audit.s3.secretAccessKey).toBeUndefined();

    // (a) and (b)
    expect(loadWorkerConfig({ ...none, AUDIT_S3_REGION: 'ap-south-2' }).audit.s3.region).toBe(
      'ap-south-2',
    );
    expect(variablesOf({ ...none, AUDIT_S3_REGION: '' })).toEqual(['AUDIT_S3_REGION']);

    // (c) and (d): only 1 key.
    const bothKeys = ['AUDIT_S3_ACCESS_KEY_ID', 'AUDIT_S3_SECRET_ACCESS_KEY'];
    expect(variablesOf({ ...none, AUDIT_S3_ACCESS_KEY_ID: 's3-test-id' })).toEqual(bothKeys);
    expect(variablesOf({ ...none, AUDIT_S3_SECRET_ACCESS_KEY: SECRET })).toEqual(bothKeys);

    // (e)
    const both = loadWorkerConfig({
      ...none,
      AUDIT_S3_ACCESS_KEY_ID: 's3-test-id',
      AUDIT_S3_SECRET_ACCESS_KEY: SECRET,
    });
    expect(both.audit.s3.accessKeyId).toBe('s3-test-id');
    expect(both.audit.s3.secretAccessKey).toBe(SECRET);
  });

  it.each([
    [undefined, 5],
    ['1', 1],
    ['60', 60],
  ])(
    'TC-R1-04-65 the summary settings of the worker: SUMMARY_COPY_INTERVAL_SECONDS %s gives %s',
    (value, expected) => {
      const config = loadWorkerConfig(env({ SUMMARY_COPY_INTERVAL_SECONDS: value }));
      expect(config.summary.copyIntervalSeconds).toBe(expected);
    },
  );

  it.each(['0', '61', '1.5', 'abc', ''])(
    'TC-R1-04-65 the summary settings of the worker: SUMMARY_COPY_INTERVAL_SECONDS %j is refused',
    (value) => {
      expect(variablesOf(env({ SUMMARY_COPY_INTERVAL_SECONDS: value }))).toEqual([
        'SUMMARY_COPY_INTERVAL_SECONDS',
      ]);
    },
  );

  it.each([
    [undefined, 1000],
    ['1', 1],
    ['10000', 10000],
  ])(
    'TC-R1-04-65 the summary settings of the worker: SUMMARY_BATCH_SIZE %s gives %s',
    (value, expected) => {
      expect(loadWorkerConfig(env({ SUMMARY_BATCH_SIZE: value })).summary.batchSize).toBe(expected);
    },
  );

  it.each(['0', '10001', '-1', '2.5', 'x', ''])(
    'TC-R1-04-65 the summary settings of the worker: SUMMARY_BATCH_SIZE %j is refused',
    (value) => {
      expect(variablesOf(env({ SUMMARY_BATCH_SIZE: value }))).toEqual(['SUMMARY_BATCH_SIZE']);
    },
  );

  it('TC-R1-04-65 the summary settings of the worker: the bad settings are named together, in order', () => {
    expect(
      variablesOf(env({ SUMMARY_COPY_INTERVAL_SECONDS: '0', SUMMARY_BATCH_SIZE: '0' })),
    ).toEqual(['SUMMARY_COPY_INTERVAL_SECONDS', 'SUMMARY_BATCH_SIZE']);
    expect(variablesOf(env({ AUDIT_RETENTION_DAYS: '0', SUMMARY_BATCH_SIZE: '0' }))).toEqual([
      'AUDIT_RETENTION_DAYS',
      'SUMMARY_BATCH_SIZE',
    ]);
  });

  it('TC-R1-05-03 (worker) the worker needs the 2 keys', () => {
    // 31 characters: 1 character too short. Made at run time.
    const shortKey = testPassword('otp-hmac').slice(0, 31);
    expect(shortKey).toHaveLength(31);
    const texts = (error: ConfigError) => [
      error.message,
      String(error),
      JSON.stringify(error),
      error.stack ?? '',
      ...error.variables,
    ];

    const error = configError(env({ OTP_HMAC_KEY: shortKey }));
    expect(error.variables).toContain('OTP_HMAC_KEY');
    for (const text of texts(error)) expect(text).not.toContain(shortKey);

    const both = configError(env({ OTP_HMAC_KEY: shortKey, REDIS_URL: 'http://localhost:6379' }));
    expect(both.variables).toEqual(['REDIS_URL', 'OTP_HMAC_KEY']);
    for (const text of texts(both)) expect(text).not.toContain(shortKey);

    expect(variablesOf(env({ OTP_HMAC_KEY: undefined, NOTIFY_JOB_KEY: undefined }))).toEqual([
      'OTP_HMAC_KEY',
      'NOTIFY_JOB_KEY',
    ]);
  });
  it('TC-R1-05-04 (worker without adapters) no adapter setting gives notify null and reads no other notify setting', () => {
    const https = 'https://s3.ap-south-1.amazonaws.com';
    // Not set, or set to the empty text: both mean "no adapter".
    for (const adapters of [NO_ADAPTERS, { SMS_ADAPTER: '', EMAIL_ADAPTER: '' }]) {
      for (const nodeEnv of ['production', 'development', 'test']) {
        const config = loadWorkerConfig(
          env({ ...adapters, NODE_ENV: nodeEnv, AUDIT_S3_ENDPOINT: https }),
        );
        expect(config.notify, nodeEnv).toBeNull();
        expect(config.audit.s3.endpoint).toBe(https);
      }
    }
    // The other notify settings are not read: no key is necessary, and a bad value is not named.
    const unread = loadWorkerConfig(
      env({
        ...NO_ADAPTERS,
        NODE_ENV: 'production',
        AUDIT_S3_ENDPOINT: https,
        OTP_HMAC_KEY: undefined,
        NOTIFY_JOB_KEY: undefined,
        EMAIL_FROM: undefined,
        SMS_DLT_ENTITY_ID: undefined,
        OTP_TTL_SECONDS: 'abc',
        NOTIFY_CONCURRENCY: '0',
        SMTP_URL: 'http://127.0.0.1:1025',
      }),
    );
    expect(unread.notify).toBeNull();
    // A bad setting of the other parts is still named.
    expect(variablesOf(env({ ...NO_ADAPTERS, AUDIT_RETENTION_DAYS: '0' }))).toEqual([
      'AUDIT_RETENTION_DAYS',
    ]);
  });

  it('TC-R1-05-04 (worker without adapters) only 1 adapter setting names the other, and the fake adapters stay refused outside development and test', () => {
    const smtp = { EMAIL_ADAPTER: 'smtp', SMTP_URL: 'smtp://127.0.0.1:1025' };
    // Only 1 of the 2: the ConfigError names the other.
    for (const missing of [undefined, '']) {
      expect(variablesOf(env({ EMAIL_ADAPTER: missing })), String(missing)).toEqual([
        'EMAIL_ADAPTER',
      ]);
      expect(variablesOf(env({ SMS_ADAPTER: missing })), String(missing)).toEqual(['SMS_ADAPTER']);
      expect(variablesOf(env({ ...smtp, SMS_ADAPTER: missing })), String(missing)).toEqual([
        'SMS_ADAPTER',
      ]);
    }
    // Only 1 of the 2, and no keys: all missing variables are named.
    expect(
      variablesOf(
        env({ EMAIL_ADAPTER: undefined, OTP_HMAC_KEY: undefined, NOTIFY_JOB_KEY: undefined }),
      ),
    ).toEqual(['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY', 'EMAIL_ADAPTER']);
    // A set fake or memory adapter is refused with a NODE_ENV that is not development or test.
    expect(variablesOf(env({ NODE_ENV: 'production' }))).toEqual(FAKE_ADAPTERS);
    expect(variablesOf(env({ NODE_ENV: 'staging' }))).toEqual(['NODE_ENV', ...FAKE_ADAPTERS]);
    expect(variablesOf(env({ NODE_ENV: 'production', ...smtp }))).toEqual(['SMS_ADAPTER']);
    expect(
      variablesOf(env({ NODE_ENV: 'production', SMS_ADAPTER: undefined, EMAIL_ADAPTER: 'memory' })),
    ).toEqual(['SMS_ADAPTER', 'EMAIL_ADAPTER']);
    // Both set (development and test): the notify settings, as before.
    const both = loadWorkerConfig(env({ ...smtp }));
    expect(both.notify).toMatchObject({
      smsAdapter: 'fake',
      emailAdapter: 'smtp',
      smtpUrl: 'smtp://127.0.0.1:1025',
    });
  });

  it('TC-R1-110-07 only the worker reads the ZeptoMail settings', () => {
    const key = testPassword('zeptomail');
    const values = env({
      EMAIL_ADAPTER: 'zeptomail',
      ZEPTOMAIL_API_KEY: key,
      ZEPTOMAIL_API_URL: 'https://zeptomail.example.test',
    });
    const otp = loadOtpConfig(values);
    expect(Object.keys(otp)).not.toContain('zeptomailApiKey');
    expect(Object.keys(otp)).not.toContain('zeptomailApiUrl');
    expect(Object.values(otp)).not.toContain(key);
    expect(loadWorkerConfig(values).notify).toMatchObject({
      zeptomailApiKey: key,
      zeptomailApiUrl: 'https://zeptomail.example.test',
    });
  });

  it('TC-R1-40-10 (worker) a bad endpoint is named with the other bad settings', () => {
    const error = configError(
      env({ OTEL_EXPORTER_OTLP_ENDPOINT: 'otel-collector:4318', PORT: '0' }),
    );
    expect(error.variables).toEqual(['PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']);
    expect(error.message).toBe('Invalid or missing settings: PORT, OTEL_EXPORTER_OTLP_ENDPOINT');
    for (const text of [error.message, String(error), JSON.stringify(error)]) {
      expect(text).not.toContain('otel-collector');
    }
  });
});
