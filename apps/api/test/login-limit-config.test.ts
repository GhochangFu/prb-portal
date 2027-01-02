// The 6 settings of the login limit (R1-46): the base of the pair delay, and the count and the
// length of the account lock, for the candidates and for the staff. A bad setting gives 1
// ConfigError that names the variables, never a value.
import { readFileSync } from 'node:fs';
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
};

// S1: the candidate group, with new keys at each call.
function s1(): Record<string, string> {
  return { ...R1_01, API_GROUP: 'candidate', ...notifyTestEnv(), ...accountTestEnv() };
}

// S7: the admin group with the staff settings, with new keys at each call.
function s7(): Record<string, string> {
  return { ...R1_01, API_GROUP: 'admin', CENTRAL_DATABASE_URL: ADMIN_URL, ...adminTestEnv() };
}

// [name, lowest, highest, field]
const ROWS = [
  ['LOGIN_DELAY_BASE_SECONDS', 1, 900, 'loginDelayBaseSeconds'],
  ['LOGIN_ACCOUNT_MAX_FAILURES', 10, 40, 'loginAccountMaxFailures'],
  ['LOGIN_ACCOUNT_LOCK_SECONDS', 60, 300, 'loginAccountLockSeconds'],
] as const;

type Field = (typeof ROWS)[number][3];

// The value of 1 field: from config.candidate (candidate group) or config.staff (admin group).
function load(staff: boolean, env: Record<string, string>): Record<Field, number> | undefined {
  const config = loadApiConfig(env);
  return staff ? config.staff : (config.candidate ?? undefined);
}

function failure(run: () => unknown): ConfigError {
  let error: unknown;
  try {
    run();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  return error as ConfigError;
}

describe('loadApiConfig, login limit', () => {
  it('TC-R1-46-11 the 6 new settings have bounds, defaults and the base-not-more-than-cap rule', () => {
    // (a) The defaults.
    const defaults = {
      loginDelayBaseSeconds: 60,
      loginAccountMaxFailures: 20,
      loginAccountLockSeconds: 60,
    };
    expect(loadApiConfig(s1()).candidate).toMatchObject(defaults);
    expect(loadApiConfig(s7()).staff).toMatchObject(defaults);

    // (b) The bounds.
    for (const staff of [false, true]) {
      for (const [setting, min, max, field] of ROWS) {
        const name = staff ? `STAFF_${setting}` : setting;
        const env = staff ? s7() : s1();
        expect(load(staff, { ...env, [name]: String(min) })?.[field]).toBe(min);
        expect(load(staff, { ...env, [name]: String(max) })?.[field]).toBe(max);
        for (const bad of [String(min - 1), String(max + 1), '', '6e1', '60.5']) {
          const error = failure(() => load(staff, { ...env, [name]: bad }));
          expect(error.variables, `${name}=${bad}`).toEqual([name]);
          if (bad !== '') expect(error.message).not.toContain(bad);
        }
      }
    }

    // (c) The base is more than the cap.
    expect(
      failure(() =>
        loadApiConfig({ ...s1(), LOGIN_DELAY_BASE_SECONDS: '120', LOGIN_LOCK_SECONDS: '60' }),
      ).variables,
    ).toEqual(['LOGIN_DELAY_BASE_SECONDS', 'LOGIN_LOCK_SECONDS']);
    expect(
      failure(() =>
        loadApiConfig({
          ...s7(),
          STAFF_LOGIN_DELAY_BASE_SECONDS: '120',
          STAFF_LOGIN_LOCK_SECONDS: '60',
        }),
      ).variables,
    ).toEqual(['STAFF_LOGIN_DELAY_BASE_SECONDS', 'STAFF_LOGIN_LOCK_SECONDS']);

    // (d) The base is equal to the cap.
    expect(
      loadApiConfig({ ...s1(), LOGIN_DELAY_BASE_SECONDS: '60', LOGIN_LOCK_SECONDS: '60' })
        .candidate,
    ).toMatchObject({ loginDelayBaseSeconds: 60, loginLockSeconds: 60 });
    expect(
      loadApiConfig({
        ...s7(),
        STAFF_LOGIN_DELAY_BASE_SECONDS: '60',
        STAFF_LOGIN_LOCK_SECONDS: '60',
      }).staff,
    ).toMatchObject({ loginDelayBaseSeconds: 60, loginLockSeconds: 60 });

    // (e) Each group reads only its own settings.
    expect(
      loadApiConfig({ ...s1(), STAFF_LOGIN_ACCOUNT_LOCK_SECONDS: '1' }).candidate,
    ).not.toBeNull();
    expect(loadApiConfig({ ...s7(), LOGIN_DELAY_BASE_SECONDS: '0' }).staff).toBeDefined();
  });
});

describe('loadApiConfig, TRUST_PROXY_HOPS in production', () => {
  it('TC-R1-46-70 (api) the 2 groups do not start in production with no TRUST_PROXY_HOPS', () => {
    for (const env of [s1(), s7()]) {
      const error = failure(() => loadApiConfig({ ...env, NODE_ENV: 'production' }));
      expect(error.variables, env.API_GROUP).toEqual(['TRUST_PROXY_HOPS']);
      for (const value of Object.values(env)) {
        if (value.length >= 8) expect(error.message).not.toContain(value);
      }
      for (const hops of ['0', '2']) {
        const config = loadApiConfig({ ...env, NODE_ENV: 'production', TRUST_PROXY_HOPS: hops });
        expect(config.trustProxyHops, env.API_GROUP).toBe(Number(hops));
      }
      // Outside production the default stays 0.
      expect(loadApiConfig(env).trustProxyHops).toBe(0);
    }
  });
});

// The setting names of the candidate group on main before R1-72 (written from the result of
// Object.keys(loadApiConfig(S1).candidate).sort()). R1-72 adds no setting. R1-97 adds the 2
// publicDrives settings and R1-153 adds draftPdf: they are not settings of the login limit.
const CANDIDATE_SETTINGS = [
  'aadhaarKeys',
  'argon2',
  'botCheck',
  'draftPdf',
  'loginAccountLockSeconds',
  'loginAccountMaxFailures',
  'loginDelayBaseSeconds',
  'loginFailureWindowSeconds',
  'loginLockSeconds',
  'loginMaxFailures',
  'loginTrustMaxDevices',
  'loginTrustSeconds',
  'otp',
  'portalOrigin',
  'publicDrivesCacheSeconds',
  'publicDrivesIpLimit',
  'registrationDraftTtlSeconds',
  'reuseDocuments',
  'sessionAbsoluteSeconds',
  'sessionHmacKey',
  'sessionIdleSeconds',
];

describe('loadApiConfig, the 2 layers of the login limit (R1-72)', () => {
  it('TC-R1-72-10 no setting turns off a layer of the login limit', () => {
    for (const nodeEnv of ['test', 'development']) {
      const config = loadApiConfig({ ...s1(), NODE_ENV: nodeEnv });
      expect(Object.keys(config.candidate ?? {}).sort(), nodeEnv).toEqual(CANDIDATE_SETTINGS);
    }
    const source = readFileSync(new URL('../src/config.ts', import.meta.url), 'utf8');
    const names = source.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g) ?? [];
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => /LAYER|DECOY|HIDDEN|VISIBLE|SUBJECT/.test(name))).toEqual([]);
  });
});
