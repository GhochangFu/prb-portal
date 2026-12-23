// The setting of the staff change of a lost mobile number or e-mail address (R1-105):
// CONTACT_CHANGE_DAILY_LIMIT. Only the admin group reads it. The 24-hour wait has no setting.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { accountTestEnv, adminTestEnv, notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/config.js';

const NAME = 'CONTACT_CHANGE_DAILY_LIMIT';

// The settings of R1-01.
const R1_01 = {
  NODE_ENV: 'test',
  PORT: '3000',
  CENTRAL_DATABASE_URL: 'postgres://prb_app@localhost:5432/prb_central',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'info',
};

// The candidate group and the admin group, with new keys at each call.
function candidate(): Record<string, string> {
  return { ...R1_01, API_GROUP: 'candidate', ...notifyTestEnv(), ...accountTestEnv() };
}
function admin(): Record<string, string> {
  return {
    ...R1_01,
    API_GROUP: 'admin',
    CENTRAL_DATABASE_URL: 'postgres://prb_admin@localhost:5432/prb_central',
    ...adminTestEnv(),
  };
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

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8');
}

describe('loadApiConfig, contact change', () => {
  it('TC-R1-105-04 CONTACT_CHANGE_DAILY_LIMIT: 1 to 100, default 10, admin group only', () => {
    const limit = (env: Record<string, string>) =>
      loadApiConfig(env).staff?.contactChangeDailyLimit;
    expect(limit(admin())).toBe(10);
    expect(limit({ ...admin(), [NAME]: '1' })).toBe(1);
    expect(limit({ ...admin(), [NAME]: '100' })).toBe(100);
    for (const bad of ['0', '101', '', '-1', '2.5', 'ten']) {
      const error = failure(() => loadApiConfig({ ...admin(), [NAME]: bad }));
      expect(error.variables, bad).toEqual([NAME]);
      expect(error.message, bad).toContain(NAME);
      // An empty value is in each text.
      if (bad !== '') {
        expect(error.message.replace(NAME, ''), bad).not.toContain(bad);
      }
    }
    // The candidate group does not read the setting.
    expect(loadApiConfig({ ...candidate(), [NAME]: 'ten' }).candidate).not.toBeNull();

    // No setting changes or stops the 24-hour wait: it is a constant in the code.
    const wait = /WAIT|24_HOUR|86400/;
    const names = [
      '../../../packages/staff/src/config.ts',
      '../src/config.ts',
      '../../../.env.example',
    ].flatMap((path) =>
      [...read(path).matchAll(/^\s*(?:#\s*)?([A-Z][A-Z0-9_]+)\s*[:=]/gm)].map((m) => m[1] ?? ''),
    );
    expect(names).toContain(NAME);
    expect(names.filter((name) => wait.test(name))).toEqual([]);

    // The 2 documents name the setting with its bounds.
    for (const path of ['../../../.env.example', '../../../README.md']) {
      const lines = read(path)
        .split('\n')
        .filter((line) => line.includes(NAME));
      expect(
        lines.some((line) => line.includes('1 to 100. Default 10.')),
        path,
      ).toBe(true);
    }
  });
});
