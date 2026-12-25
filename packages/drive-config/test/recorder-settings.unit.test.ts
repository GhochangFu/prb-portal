// The settings of the recorder (R1-108). No value is in an error text (design §16).
import { ConfigError } from '@prb/config';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadRecorderSettings } from '../src/recorder-entry.js';

const PASSWORD = testPassword('recorder');
const URL_TEXT = `postgres://prb_recorder:${PASSWORD}@db.example.test:5432/prb_central`;
const GOOD = { RECORDER_DATABASE_URL: URL_TEXT, RECORDER_RESERVED_DRIVE_CODES: '' };

/** The names of the ConfigError. */
function refused(env: NodeJS.ProcessEnv): string[] {
  try {
    loadRecorderSettings(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      expect(error.message).not.toContain(PASSWORD);
      expect(error.message).not.toContain('db.example.test');
      expect(error.message).not.toContain('Efr');
      return error.variables;
    }
    throw error;
  }
  return [];
}

describe('loadRecorderSettings', () => {
  it('TC-R1-108-97 (settings) the URL and the list of the reserved codes', () => {
    expect(loadRecorderSettings(GOOD)).toStrictEqual({
      databaseUrl: URL_TEXT,
      reservedDriveCodes: new Set(),
    });
    const RECORDER_RESERVED_DRIVE_CODES = 'efr_rifleman_2027, kp_cons_2027';
    expect(
      loadRecorderSettings({ ...GOOD, RECORDER_RESERVED_DRIVE_CODES }).reservedDriveCodes,
    ).toStrictEqual(new Set(['efr_rifleman_2027', 'kp_cons_2027']));
  });

  it('TC-R1-108-97 (settings) the list must be there, and each code has the form of a drive code', () => {
    expect(refused({ RECORDER_DATABASE_URL: URL_TEXT })).toEqual(['RECORDER_RESERVED_DRIVE_CODES']);
    for (const value of [' ', ',', 'efr_rifleman_2027,', 'Efr_2027', '2027_efr', 'a b', 'a;b']) {
      expect(refused({ ...GOOD, RECORDER_RESERVED_DRIVE_CODES: value }), value).toEqual([
        'RECORDER_RESERVED_DRIVE_CODES',
      ]);
    }
  });

  it('TC-R1-108-117 (settings) the owner login must not be there, also not empty', () => {
    for (const value of [URL_TEXT, '']) {
      expect(refused({ ...GOOD, MIGRATION_DATABASE_URL: value })).toEqual([
        'MIGRATION_DATABASE_URL',
      ]);
    }
  });

  it('TC-R1-108-117 (settings) a wrong URL', () => {
    expect(refused({})).toEqual(['RECORDER_DATABASE_URL', 'RECORDER_RESERVED_DRIVE_CODES']);
    const sslFile = `${URL_TEXT}?sslrootcert=/no/such/${PASSWORD}`;
    for (const value of ['', 'x', URL_TEXT.replace('postgres:', 'https:'), 'postgres:x', sslFile]) {
      expect(refused({ ...GOOD, RECORDER_DATABASE_URL: value })).toEqual(['RECORDER_DATABASE_URL']);
    }
  });

  it('TC-R1-108-117 (settings, example) the example password only in development and test', () => {
    const RECORDER_DATABASE_URL = URL_TEXT.replace(PASSWORD, 'fake-dev-recorder-password');
    const env = { ...GOOD, RECORDER_DATABASE_URL };
    expect(refused(env)).toEqual(['RECORDER_DATABASE_URL']);
    expect(refused({ ...env, NODE_ENV: 'production' })).toEqual(['RECORDER_DATABASE_URL']);
    expect(refused({ ...env, NODE_ENV: 'development' })).toEqual([]);
  });
});
