// The 4 settings of the trusted-device cookie (R1-70): the life of a trust and the cap of the
// devices of an account, for the candidates and for the staff. A bad setting gives 1 ConfigError
// that names the variable, never a value. No setting turns off the account lock or makes each
// cookie trusted.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { accountTestEnv, adminTestEnv, notifyTestEnv } from '@prb/testing';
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
  ['LOGIN_TRUST_SECONDS', 86400, 7776000, 'loginTrustSeconds'],
  ['LOGIN_TRUST_MAX_DEVICES', 1, 20, 'loginTrustMaxDevices'],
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

// The names of all fields of a loaded config, in each nested plain object.
function fieldNames(value: unknown, out: string[] = []): string[] {
  if (value === null || typeof value !== 'object' || Buffer.isBuffer(value)) return out;
  if (Object.getPrototypeOf(value) !== Object.prototype) return out;
  for (const [key, inner] of Object.entries(value)) {
    out.push(key);
    fieldNames(inner, out);
  }
  return out;
}

describe('loadApiConfig, trusted-device cookie', () => {
  it('TC-R1-70-10 the 4 trust settings have bounds and defaults, and no setting turns off the lock', () => {
    // (a) No new setting: the defaults.
    const defaults = { loginTrustSeconds: 2592000, loginTrustMaxDevices: 5 };
    expect(loadApiConfig(s1()).candidate).toMatchObject(defaults);
    expect(loadApiConfig(s7()).staff).toMatchObject(defaults);

    // (b) The bounds. Each bad value names only its setting, and the message has no value.
    for (const staff of [false, true]) {
      for (const [setting, min, max, field] of ROWS) {
        const name = staff ? `STAFF_${setting}` : setting;
        const env = staff ? s7() : s1();
        expect(load(staff, { ...env, [name]: String(min) })?.[field]).toBe(min);
        expect(load(staff, { ...env, [name]: String(max) })?.[field]).toBe(max);
        const messages = new Set<string>();
        for (const bad of [
          String(min - 1),
          String(max + 1),
          '',
          '0',
          '-1',
          '3e6',
          '2592000.5',
          '30d',
        ]) {
          const error = failure(() => load(staff, { ...env, [name]: bad }));
          expect(error.variables, `${name}=${bad}`).toEqual([name]);
          messages.add(error.message);
        }
        expect(messages.size, name).toBe(1);
      }
    }

    // Each group reads only its own settings.
    expect(loadApiConfig({ ...s1(), STAFF_LOGIN_TRUST_SECONDS: '30d' }).candidate).toMatchObject(
      defaults,
    );
    expect(loadApiConfig({ ...s7(), LOGIN_TRUST_SECONDS: '30d' }).staff).toMatchObject(defaults);

    // No other setting with TRUST in its name: no setting turns off the lock or trusts each cookie.
    for (const file of ['../src/config.ts', '../../../packages/staff/src/config.ts']) {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8');
      const names = new Set(text.match(/\b[A-Z][A-Z0-9_]*TRUST[A-Z0-9_]*\b/g) ?? []);
      for (const found of names) {
        expect([
          'LOGIN_TRUST_SECONDS',
          'LOGIN_TRUST_MAX_DEVICES',
          'STAFF_LOGIN_TRUST_SECONDS',
          'STAFF_LOGIN_TRUST_MAX_DEVICES',
          'TRUST_PROXY_HOPS',
        ]).toContain(found);
      }
    }
    for (const nodeEnv of ['development', 'test']) {
      for (const env of [s1(), s7()]) {
        const config = loadApiConfig({ ...env, NODE_ENV: nodeEnv });
        const group = env.API_GROUP === 'admin' ? config.staff : config.candidate;
        expect(group).toMatchObject(defaults);
        const trustFields = fieldNames(config).filter((key) => /trust/i.test(key));
        expect(new Set(trustFields)).toEqual(
          new Set(['trustProxyHops', 'loginTrustSeconds', 'loginTrustMaxDevices']),
        );
      }
    }
  });
});
