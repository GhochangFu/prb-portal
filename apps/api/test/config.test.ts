// The settings of the API (loadApiConfig): the settings of all services (@prb/config), and for the
// group candidate the settings of the candidate accounts (R1-06). A bad setting gives 1 ConfigError
// that names the variables, never a value.
import { readFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { ConfigError } from '@prb/config';
import { loadBotCheckConfig } from '@prb/bot-check';
import { loadOtpConfig } from '@prb/notify';
import { AadhaarKeyRing, createAadhaarKeyRing, decryptAadhaar, encryptAadhaar } from '@prb/profile';
import { accountTestEnv, adminTestEnv, notifyTestEnv, staffTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/config.js';

// R1-117: the login of the admin group. The admin group refuses the login of S1.
const ADMIN_URL = 'postgres://prb_admin@localhost:5432/prb_central';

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
    env.AADHAAR_ENC_KEYS,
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
      loginDelayBaseSeconds: 60,
      loginAccountMaxFailures: 20,
      loginAccountLockSeconds: 60,
      loginTrustSeconds: 2592000,
      loginTrustMaxDevices: 5,
      registrationDraftTtlSeconds: 1800,
      argon2: { memoryKib: 19456, timeCost: 2, parallelism: 1 },
      portalOrigin: 'https://portal.prb.example.test',
      publicDrivesIpLimit: 120,
      publicDrivesCacheSeconds: 60,
      draftPdf: 'off',
      reuseDocuments: { drives: new Set(), never: new Set(['noc_certificate']) },
      aadhaarKeys: expect.any(AadhaarKeyRing) as unknown,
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

  it('TC-R1-06-03 (a-admin) the admin group with the staff settings and the 2 key settings loads and candidate is null', () => {
    const config = loadApiConfig({
      NODE_ENV: 'test',
      API_GROUP: 'admin',
      PORT: '3000',
      CENTRAL_DATABASE_URL: ADMIN_URL,
      REDIS_URL: 'redis://localhost:6379',
      LOG_LEVEL: 'info',
      ...adminTestEnv(),
    });
    expect(config.candidate).toBeNull();
    expect(config.apiGroup).toBe('admin');
    expect(config.helpdesk?.aadhaarKeys).toBeInstanceOf(AadhaarKeyRing);
    // The admin group reads none of the candidate settings: a bad value is not seen.
    const bad = loadApiConfig({
      ...s1(),
      ...adminTestEnv(),
      API_GROUP: 'admin',
      CENTRAL_DATABASE_URL: ADMIN_URL,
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
      loadApiConfig({
        ...env,
        NODE_ENV: 'production',
        TRUST_PROXY_HOPS: '2',
        PORTAL_ORIGIN: 'http://localhost:3101',
      }),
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
      'AADHAAR_ENC_KEYS',
      'AADHAAR_ENC_ACTIVE_KEY_ID',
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

  it('TC-R1-06-03 (names) only the candidate group and the admin group read the AADHAAR settings', () => {
    // R1-12 and R1-25: the candidate group and the admin group read AADHAAR_ENC_KEYS and
    // AADHAAR_ENC_ACTIVE_KEY_ID (the admin group only to decrypt). The other services do not.
    const admin = loadApiConfig({
      ...s1(),
      ...adminTestEnv(),
      API_GROUP: 'admin',
      CENTRAL_DATABASE_URL: ADMIN_URL,
    });
    expect(admin.candidate).toBeNull();
    expect(admin.helpdesk?.aadhaarKeys.keyIds).toEqual(['k1']);
    expect(
      failure(() =>
        loadApiConfig({
          ...without(s1(), 'AADHAAR_ENC_ACTIVE_KEY_ID'),
          ...staffTestEnv(),
          API_GROUP: 'admin',
          CENTRAL_DATABASE_URL: ADMIN_URL,
          AADHAAR_ENC_KEYS: 'x',
        }),
      ).variables,
    ).toEqual(['AADHAAR_ENC_ACTIVE_KEY_ID']);
    for (const file of [
      '../../otp/src/config.ts',
      '../../../packages/bot-check/src/config.ts',
      '../../../packages/notify/src/config.ts',
    ]) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8'), file).not.toContain('AADHAAR');
    }
  });

  it('TC-R1-97-92 the 2 settings', () => {
    const env = s1();
    expect(loadApiConfig(env).candidate).toMatchObject({
      publicDrivesIpLimit: 120,
      publicDrivesCacheSeconds: 60,
    });
    const settings = [
      ['PUBLIC_DRIVES_IP_LIMIT', 'publicDrivesIpLimit', ['1', '100000'], ['0', '100001', '1.5']],
      ['PUBLIC_DRIVES_CACHE_SECONDS', 'publicDrivesCacheSeconds', ['0', '300'], ['-1', '301']],
    ] as const;
    for (const [name, key, good, bad] of settings) {
      for (const value of good) {
        const { candidate } = loadApiConfig({ ...env, [name]: value });
        expect(candidate?.[key as keyof typeof candidate], `${name} ${value}`).toBe(Number(value));
      }
      for (const value of [...bad, 'x']) {
        const error = failure(() => loadApiConfig({ ...env, [name]: value }));
        expect(error.variables, `${name} ${value}`).toEqual([name]);
      }
    }
  });

  it('TC-R1-172-20 the settings of the documents of an earlier application', () => {
    const reuse = (changes: Record<string, string>) =>
      loadApiConfig({ ...s1(), ...changes }).candidate?.reuseDocuments;
    const noc = 'noc_certificate';
    expect(reuse({ REUSE_DOCUMENTS_DRIVES: '', REUSE_DOCUMENTS_NEVER: ' ' })).toStrictEqual({
      drives: new Set(),
      never: new Set([noc]),
    });
    expect(
      reuse({ REUSE_DOCUMENTS_DRIVES: 't_a, t_b', REUSE_DOCUMENTS_NEVER: 'licence' }),
    ).toStrictEqual({ drives: new Set(['t_a', 't_b']), never: new Set([noc, 'licence']) });
    for (const [name, value] of [
      ['REUSE_DOCUMENTS_DRIVES', 'T-Secret'],
      ['REUSE_DOCUMENTS_DRIVES', 't_a,,t_b'],
      ['REUSE_DOCUMENTS_NEVER', 'a b'],
    ] as const) {
      const error = failure(() => loadApiConfig({ ...s1(), [name]: value }));
      expect(error.variables).toEqual([name]);
      expect(error.message).not.toContain(value);
    }
  });

  it('TC-R1-153-71 DRAFT_PDF: fallback, required or off, default fallback', () => {
    const unset: Record<string, string | undefined> = { ...s1() };
    delete unset.DRAFT_PDF;
    expect(loadApiConfig(unset).candidate?.draftPdf).toBe('fallback');
    for (const value of ['fallback', 'required', 'off']) {
      expect(loadApiConfig({ ...s1(), DRAFT_PDF: value }).candidate?.draftPdf).toBe(value);
    }
    for (const value of ['', 'on', 'OFF']) {
      const error = failure(() => loadApiConfig({ ...s1(), DRAFT_PDF: value }));
      expect(error.variables, value).toEqual(['DRAFT_PDF']);
    }
  });

  it('TC-R1-06-04 the fake adapter is refused when NODE_ENV is production', () => {
    const env = { ...s1(), BOT_CHECK_ADAPTER: 'fake' };
    const error = failure(() =>
      loadApiConfig({ ...env, NODE_ENV: 'production', TRUST_PROXY_HOPS: '2' }),
    );
    expect(error.variables).toEqual(['BOT_CHECK_ADAPTER']);
    for (const nodeEnv of ['development', 'test']) {
      expect(loadApiConfig({ ...env, NODE_ENV: nodeEnv }).candidate?.botCheck.adapter).toBe('fake');
    }
  });
});

// KEY1 and KEY2 of S2: the base64 texts in AADHAAR_ENC_KEYS (`k1:<KEY1>,k2:<KEY2>`).
function keysOf(env: Record<string, string>): [string, string] {
  const items = (env.AADHAAR_ENC_KEYS ?? '').split(',');
  const key = (id: string): string => {
    const item = items.find((value) => value.startsWith(`${id}:`));
    expect(item, id).toBeDefined();
    return (item ?? '').slice(id.length + 1);
  };
  return [key('k1'), key('k2')];
}

// Each part of 8 characters of the text.
function partsOf(text: string): string[] {
  const parts: string[] = [];
  for (let at = 0; at + 8 <= text.length; at += 1) parts.push(text.slice(at, at + 8));
  return parts;
}

describe('loadApiConfig, Aadhaar key ring', () => {
  it('TC-R1-12-01 the settings give the key ring and do not show a key', () => {
    const env = s1();
    const config = loadApiConfig(env);
    const ring = config.candidate?.aadhaarKeys;
    expect(ring?.keyIds).toEqual(['k1', 'k2']);
    expect(ring?.activeKeyId).toBe('k2');
    if (ring === undefined) return;
    expect(env.AADHAAR_ENC_ACTIVE_KEY_ID).toBe('k2');
    const [key1, key2] = keysOf(env);
    // Each key of the settings has the 32 bytes of its setting: a text that a test ring encrypts
    // with k1 and with k2 decrypts with the ring of the settings.
    const bytes = new Map([
      ['k1', Buffer.from(key1, 'base64')],
      ['k2', Buffer.from(key2, 'base64')],
    ]);
    expect(bytes.get('k1')?.length).toBe(32);
    expect(bytes.get('k2')?.length).toBe(32);
    const accountId = '7b0c2b8e-3f43-4d4a-9a55-0e1f6b1c2d3e';
    for (const keyId of ['k1', 'k2']) {
      const test = createAadhaarKeyRing(bytes, keyId);
      const stored = encryptAadhaar(test, accountId, '234123412346');
      expect(stored.keyId).toBe(keyId);
      expect(decryptAadhaar(ring, accountId, stored)).toBe('234123412346');
    }
    // No text of the settings shows a key.
    const texts = [JSON.stringify(config), inspect(config, { depth: 10, showHidden: true })];
    for (const text of texts) {
      for (const part of [...partsOf(key1), ...partsOf(key2)]) {
        expect(text.includes(part), part).toBe(false);
      }
    }
  });

  it('TC-R1-12-02 (m) the candidate group does not start with no key in production', () => {
    const full: Record<string, string> = {
      ...s1(),
      NODE_ENV: 'production',
      TRUST_PROXY_HOPS: '2',
    };
    const error = failure(() => loadApiConfig(without(full, 'AADHAAR_ENC_KEYS')));
    expect(error.variables).toEqual(['AADHAAR_ENC_KEYS']);
    // No part of 8 characters of a key of the list.
    const keyParts = (full.AADHAAR_ENC_KEYS ?? '')
      .split(',')
      .flatMap((item) => partsOf(item.slice(item.indexOf(':') + 1)));
    expectNoValue(error, [...secretsOf(full), ...keyParts]);
  });

  it('TC-R1-39-14 the 2 groups read REDIS_QUEUE_URL', () => {
    const candidate = s1();
    const admin = {
      ...s1(),
      ...staffTestEnv(),
      API_GROUP: 'admin',
      CENTRAL_DATABASE_URL: ADMIN_URL,
    };
    for (const environment of [candidate, admin]) {
      const set = loadApiConfig({ ...environment, REDIS_QUEUE_URL: 'redis://queue-redis:6380' });
      expect(set.redisQueueUrl, environment.API_GROUP).toBe('redis://queue-redis:6380');
      const unset = loadApiConfig(environment);
      expect(unset.redisQueueUrl, environment.API_GROUP).toBe(unset.redisUrl);
    }
  });

  it('TC-R1-40-10 (api) a bad endpoint is named with the other bad settings', () => {
    const bad = { OTEL_EXPORTER_OTLP_ENDPOINT: 'otel-collector:4318', PORT: '0' };
    const candidate = failure(() => loadApiConfig({ ...s1(), ...bad }));
    expect(candidate.variables).toEqual(['PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']);
    expect(candidate.message).toBe(
      'Invalid or missing settings: PORT, OTEL_EXPORTER_OTLP_ENDPOINT',
    );
    expectNoValue(candidate, ['otel-collector', '4318']);
    // The admin group names the same 2 settings.
    const admin = failure(() =>
      loadApiConfig({
        ...s1(),
        ...staffTestEnv(),
        API_GROUP: 'admin',
        CENTRAL_DATABASE_URL: ADMIN_URL,
        ...bad,
      }),
    );
    expect(admin.variables).toEqual(['PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']);
  });

  // R1-117: each group has its own database login.
  const urlsOf = (user: string, encoded: string): string[] => [
    `postgres://${user}:pw-r1-117@localhost:5432/prb_central`,
    `postgres://${encoded}:pw-r1-117@localhost:5432/prb_central`,
    // The driver takes the user of the parameter, not of the first part.
    `postgres://other:pw-r1-117@localhost:5432/prb_central?user=${user}`,
  ];
  const adminEnv = (url: string) => ({
    ...s1(),
    ...adminTestEnv(),
    API_GROUP: 'admin',
    CENTRAL_DATABASE_URL: url,
  });

  const candidateEnv = (url: string) => ({ ...s1(), CENTRAL_DATABASE_URL: url });

  it('TC-R1-117-20 each group refuses the database login of the other group', () => {
    for (const url of urlsOf('prb_app', 'prb%5Fapp')) {
      const error = failure(() => loadApiConfig(adminEnv(url)));
      expect(error.variables).toEqual(['CENTRAL_DATABASE_URL']);
      expectNoValue(error, ['pw-r1-117', 'prb_app', 'localhost']);
    }
    for (const url of urlsOf('prb_admin', 'prb%5Fadmin')) {
      const error = failure(() => loadApiConfig({ ...s1(), CENTRAL_DATABASE_URL: url }));
      expect(error.variables).toEqual(['CENTRAL_DATABASE_URL']);
      expectNoValue(error, ['pw-r1-117', 'prb_admin', 'localhost']);
    }
    // No user name: the driver would take the login from PGUSER.
    for (const group of [adminEnv, candidateEnv]) {
      const none = failure(() => loadApiConfig(group('postgres://localhost:5432/prb_central')));
      expect(none.variables).toEqual(['CENTRAL_DATABASE_URL']);
    }
    // A URL that the driver cannot read.
    const unread = failure(() =>
      loadApiConfig(
        adminEnv('postgres://prb_admin@localhost:5432/prb_central?sslrootcert=/no-file-r1-117'),
      ),
    );
    expect(unread.variables).toEqual(['CENTRAL_DATABASE_URL']);
    expectNoValue(unread, ['r1-117']);
    // A bad URL is named 1 time, with the other bad settings.
    const both = failure(() => loadApiConfig({ ...adminEnv('no url'), PORT: '0' }));
    expect([...both.variables].sort()).toEqual(['CENTRAL_DATABASE_URL', 'PORT']);
  });

  it('TC-R1-117-21 each group starts with its own database login', () => {
    for (const url of urlsOf('prb_admin', 'prb%5Fadmin')) {
      expect(loadApiConfig(adminEnv(url)).centralDatabaseUrl).toBe(url);
    }
    for (const url of urlsOf('prb_app', 'prb%5Fapp')) {
      expect(loadApiConfig({ ...s1(), CENTRAL_DATABASE_URL: url }).centralDatabaseUrl).toBe(url);
    }
  });
});
