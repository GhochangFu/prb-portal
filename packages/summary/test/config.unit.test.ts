import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadSummaryJobsConfig } from '../src/config.js';

function configError(env: NodeJS.ProcessEnv): ConfigError {
  try {
    loadSummaryJobsConfig(env);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('loadSummaryJobsConfig did not throw');
}

describe('loadSummaryJobsConfig', () => {
  it.each([
    [undefined, 5],
    ['1', 1],
    ['60', 60],
  ])('TC-R1-04-65 (package) SUMMARY_COPY_INTERVAL_SECONDS %s gives %s', (value, expected) => {
    const env = value === undefined ? {} : { SUMMARY_COPY_INTERVAL_SECONDS: value };
    expect(loadSummaryJobsConfig(env).copyIntervalSeconds).toBe(expected);
  });

  it.each(['0', '61', '1.5', 'abc', ''])(
    'TC-R1-04-65 (package) SUMMARY_COPY_INTERVAL_SECONDS %j is refused',
    (value) => {
      expect(configError({ SUMMARY_COPY_INTERVAL_SECONDS: value }).variables).toEqual([
        'SUMMARY_COPY_INTERVAL_SECONDS',
      ]);
    },
  );

  it.each([
    [undefined, 1000],
    ['1', 1],
    ['10000', 10000],
  ])('TC-R1-04-65 (package) SUMMARY_BATCH_SIZE %s gives %s', (value, expected) => {
    const env = value === undefined ? {} : { SUMMARY_BATCH_SIZE: value };
    expect(loadSummaryJobsConfig(env).batchSize).toBe(expected);
  });

  it.each(['0', '10001', '-1', '2.5', 'x', ''])(
    'TC-R1-04-65 (package) SUMMARY_BATCH_SIZE %j is refused',
    (value) => {
      expect(configError({ SUMMARY_BATCH_SIZE: value }).variables).toEqual(['SUMMARY_BATCH_SIZE']);
    },
  );

  it('TC-R1-04-65 (package) both bad settings are named, in order', () => {
    const error = configError({ SUMMARY_COPY_INTERVAL_SECONDS: '0', SUMMARY_BATCH_SIZE: '0' });
    expect(error.variables).toEqual(['SUMMARY_COPY_INTERVAL_SECONDS', 'SUMMARY_BATCH_SIZE']);
  });
});
