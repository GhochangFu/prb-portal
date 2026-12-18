// R1-43: AUDIT_CHECK_WINDOW_DAYS, the window days of the windowed chain check (decision D9). A bad
// value gives a ConfigError that names the variables, never a value (design §16).
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadAuditJobsConfig } from '../src/index.js';

const SECRET = 's3-Test-Key7';

// The valid environment of the audit jobs of TC-R1-03-80.
function env(changes: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const all: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ACCESS_KEY_ID: 's3-test-id',
    AUDIT_S3_SECRET_ACCESS_KEY: SECRET,
    AUDIT_RETENTION_DAYS: '3650',
    ...changes,
  };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
}

function configError(environment: NodeJS.ProcessEnv, bad: readonly string[]): ConfigError {
  let error: unknown;
  try {
    loadAuditJobsConfig(environment);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  for (const text of [String(error), JSON.stringify(error), (error as Error).message]) {
    expect(text).not.toContain(SECRET);
    for (const value of bad) if (value.trim() !== '') expect(text).not.toContain(value);
  }
  return error as ConfigError;
}

describe('audit jobs config', () => {
  it('TC-R1-43-03 AUDIT_CHECK_WINDOW_DAYS is a whole number from 1 to 366, default 7', () => {
    expect(loadAuditJobsConfig(env()).checkWindowDays).toBe(7);
    expect(loadAuditJobsConfig(env({ AUDIT_CHECK_WINDOW_DAYS: '1' })).checkWindowDays).toBe(1);
    expect(loadAuditJobsConfig(env({ AUDIT_CHECK_WINDOW_DAYS: '366' })).checkWindowDays).toBe(366);

    for (const value of ['0', '367', '', '7.5', '-1', ' 7', 'seven', '99999999']) {
      const bad = value === '0' || value === '' || value === ' 7' ? [] : [value];
      expect(
        configError(env({ AUDIT_CHECK_WINDOW_DAYS: value }), bad).variables,
        JSON.stringify(value),
      ).toEqual(['AUDIT_CHECK_WINDOW_DAYS']);
    }
    expect(
      configError(env({ AUDIT_CHECK_WINDOW_DAYS: '0', AUDIT_RETENTION_DAYS: '0' }), []).variables,
    ).toEqual(['AUDIT_RETENTION_DAYS', 'AUDIT_CHECK_WINDOW_DAYS']);
  });
});
