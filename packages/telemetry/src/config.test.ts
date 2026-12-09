import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadTelemetryConfig } from './index.js';

const ENVT = { NODE_ENV: 'test' };
const ENDPOINT = 'http://otel-collector:4318';

function configError(env: NodeJS.ProcessEnv): ConfigError {
  try {
    loadTelemetryConfig(env);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('loadTelemetryConfig did not throw');
}

// CE(n1, ...): 1 ConfigError with exactly these names and the fixed message.
function expectCE(env: NodeJS.ProcessEnv, ...names: string[]): ConfigError {
  const e = configError(env);
  expect(e.variables).toEqual(names);
  expect(e.message).toBe(`Invalid or missing settings: ${names.join(', ')}`);
  return e;
}

describe('loadTelemetryConfig', () => {
  it('TC-R1-40-01 no setting gives the exporter none and the interval 60000', () => {
    expect(loadTelemetryConfig(ENVT)).toEqual({
      exporter: 'none',
      endpoint: null,
      metricIntervalMs: 60000,
      warnDisabled: false,
    });
  });

  it('TC-R1-40-02 an endpoint gives the exporter otlp', () => {
    const config = loadTelemetryConfig({ ...ENVT, OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT });
    expect(config.exporter).toBe('otlp');
    expect(config.endpoint).toBe(ENDPOINT);
    expect(config.warnDisabled).toBe(false);
  });

  it.each(['https://otlp.example.net', 'https://otlp.example.net:4318/otlp'])(
    'TC-R1-40-03 an https endpoint and an endpoint with a path are accepted in production (%s)',
    (endpoint) => {
      const config = loadTelemetryConfig({
        NODE_ENV: 'production',
        OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
      });
      expect(config.exporter).toBe('otlp');
      expect(config.endpoint).toBe(endpoint);
    },
  );

  it('TC-R1-40-04 (settings) otlp with no endpoint gives none and no error', () => {
    for (const env of [
      { ...ENVT, TELEMETRY_EXPORTER: 'otlp' },
      { ...ENVT, TELEMETRY_EXPORTER: 'otlp', OTEL_EXPORTER_OTLP_ENDPOINT: '' },
    ]) {
      const config = loadTelemetryConfig(env);
      expect(config.exporter).toBe('none');
      expect(config.endpoint).toBeNull();
      expect(config.warnDisabled).toBe(true);
    }
    // Planner: production with no telemetry setting warns; an explicit none does not.
    expect(loadTelemetryConfig({ NODE_ENV: 'production' })).toEqual({
      exporter: 'none',
      endpoint: null,
      metricIntervalMs: 60000,
      warnDisabled: true,
    });
    expect(
      loadTelemetryConfig({ NODE_ENV: 'production', TELEMETRY_EXPORTER: 'none' }).warnDisabled,
    ).toBe(false);
  });

  it.each([
    'grpc://otel-collector:4317',
    'otel-collector:4318',
    'http://',
    '   ',
    'ftp://otel-collector',
  ])('TC-R1-40-05 a bad endpoint names OTEL_EXPORTER_OTLP_ENDPOINT (%j)', (value) => {
    expectCE({ ...ENVT, OTEL_EXPORTER_OTLP_ENDPOINT: value }, 'OTEL_EXPORTER_OTLP_ENDPOINT');
  });

  it('TC-R1-40-06 the error does not show the endpoint', () => {
    const e = expectCE(
      { ...ENVT, OTEL_EXPORTER_OTLP_ENDPOINT: 'ftp://user:otel-pw-5531@otel-collector:4318' },
      'OTEL_EXPORTER_OTLP_ENDPOINT',
    );
    for (const text of [e.message, String(e), e.stack ?? '', JSON.stringify(e)]) {
      for (const value of ['otel-pw-5531', 'otel-collector', '4318']) {
        expect(text).not.toContain(value);
      }
    }
  });

  it('TC-R1-40-06 (planner) a user name or a password in an http endpoint is refused', () => {
    expectCE(
      { ...ENVT, OTEL_EXPORTER_OTLP_ENDPOINT: 'http://user:otel-pw-5531@otel-collector:4318' },
      'OTEL_EXPORTER_OTLP_ENDPOINT',
    );
  });

  it('TC-R1-40-07 TELEMETRY_EXPORTER accepts otlp, console and none', () => {
    const env = { ...ENVT, OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT };
    expect(loadTelemetryConfig({ ...env, TELEMETRY_EXPORTER: 'otlp' }).exporter).toBe('otlp');
    expect(loadTelemetryConfig({ ...env, TELEMETRY_EXPORTER: 'console' }).exporter).toBe(
      'console',
    );
    expect(loadTelemetryConfig({ ...env, TELEMETRY_EXPORTER: 'none' }).exporter).toBe('none');
    expect(loadTelemetryConfig({ ...env, TELEMETRY_EXPORTER: '' }).exporter).toBe('otlp');
    for (const value of ['jaeger', 'OTLP', ' otlp']) {
      expectCE({ ...env, TELEMETRY_EXPORTER: value }, 'TELEMETRY_EXPORTER');
    }
  });

  it('TC-R1-40-08 console is refused in production', () => {
    expect(
      loadTelemetryConfig({ NODE_ENV: 'development', TELEMETRY_EXPORTER: 'console' }).exporter,
    ).toBe('console');
    expect(loadTelemetryConfig({ NODE_ENV: 'test', TELEMETRY_EXPORTER: 'console' }).exporter).toBe(
      'console',
    );
    expectCE({ NODE_ENV: 'production', TELEMETRY_EXPORTER: 'console' }, 'TELEMETRY_EXPORTER');
  });

  it('TC-R1-40-09 the metric interval is a whole number from 1000 to 300000', () => {
    const interval = (value: string) =>
      loadTelemetryConfig({ ...ENVT, OTEL_METRIC_EXPORT_INTERVAL: value }).metricIntervalMs;
    expect(interval('1000')).toBe(1000);
    expect(interval('300000')).toBe(300000);
    expect(interval('')).toBe(60000);
    for (const value of ['999', '300001', '60s', '1e4', '-1000', '0']) {
      expectCE({ ...ENVT, OTEL_METRIC_EXPORT_INTERVAL: value }, 'OTEL_METRIC_EXPORT_INTERVAL');
    }
  });

  it('TC-R1-40-05 (planner) the error names all bad settings in a fixed order', () => {
    expectCE(
      {
        NODE_ENV: 'production',
        OTEL_METRIC_EXPORT_INTERVAL: '0',
        TELEMETRY_EXPORTER: 'console',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'otel-collector:4318',
      },
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'TELEMETRY_EXPORTER',
      'OTEL_METRIC_EXPORT_INTERVAL',
    );
  });
});
