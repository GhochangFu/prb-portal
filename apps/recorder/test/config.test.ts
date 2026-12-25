// The settings of the recorder (R1-108, design §16). No value is in an error text.
import { ConfigError } from '@prb/config';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadRecorderConfig } from '../src/config.js';

const PASSWORD = testPassword('recorder');
const URL_TEXT = `postgres://prb_recorder:${PASSWORD}@db.example.test:5432/prb_central`;
const GOOD = {
  NODE_ENV: 'production',
  RECORDER_DATABASE_URL: URL_TEXT,
  RECORDER_RESERVED_DRIVE_CODES: 'kp_cons_2028',
  LOG_LEVEL: 'info',
};

// The names of the ConfigError.
function refused(env: NodeJS.ProcessEnv): string[] {
  try {
    loadRecorderConfig(env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    expect(error.message).not.toContain(PASSWORD);
    expect(error.message).not.toContain('db.example.test');
    return error.variables;
  }
  return [];
}

describe('loadRecorderConfig', () => {
  it('TC-R1-108-117 (config) reads the settings of the package, the log level and the telemetry', () => {
    expect(loadRecorderConfig(GOOD)).toStrictEqual({
      databaseUrl: URL_TEXT,
      reservedDriveCodes: new Set(['kp_cons_2028']),
      logLevel: 'info',
      telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60_000, warnDisabled: true },
    });
  });

  it('TC-R1-108-117 (config) 1 error names each wrong setting', () => {
    expect(refused({ OTEL_EXPORTER_OTLP_ENDPOINT: 'ftp://x' })).toEqual([
      'RECORDER_DATABASE_URL',
      'RECORDER_RESERVED_DRIVE_CODES',
      'LOG_LEVEL',
      'OTEL_EXPORTER_OTLP_ENDPOINT',
    ]);
    for (const LOG_LEVEL of ['', 'trace', 'INFO']) {
      expect(refused({ ...GOOD, LOG_LEVEL })).toEqual(['LOG_LEVEL']);
    }
    expect(refused({ ...GOOD, MIGRATION_DATABASE_URL: '' })).toEqual(['MIGRATION_DATABASE_URL']);
  });

  it('TC-R1-108-117 (config, example) production refuses the example password', () => {
    const env = {
      ...GOOD,
      RECORDER_DATABASE_URL: URL_TEXT.replace(PASSWORD, 'fake-dev-recorder-password'),
    };
    expect(refused(env)).toEqual(['RECORDER_DATABASE_URL']);
    expect(refused({ ...env, NODE_ENV: undefined })).toEqual(['RECORDER_DATABASE_URL']);
    expect(refused({ ...env, NODE_ENV: 'development' })).toEqual([]);
  });

  it('TC-R1-108-123 (settings) the recorder reads no setting of a queue or an e-mail', () => {
    const read = new Set<string>();
    const env = new Proxy<NodeJS.ProcessEnv>(GOOD, {
      get(target, name) {
        if (typeof name === 'string') read.add(name);
        return Reflect.get(target, name) as unknown;
      },
    });
    const config = loadRecorderConfig(env);
    expect([...read].sort()).toEqual([
      'LOG_LEVEL',
      'MIGRATION_DATABASE_URL',
      'NODE_ENV',
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'OTEL_METRIC_EXPORT_INTERVAL',
      'RECORDER_DATABASE_URL',
      'RECORDER_RESERVED_DRIVE_CODES',
      'TELEMETRY_EXPORTER',
    ]);
    expect(Object.keys(config).sort()).toEqual([
      'databaseUrl',
      'logLevel',
      'reservedDriveCodes',
      'telemetry',
    ]);
  });
});
