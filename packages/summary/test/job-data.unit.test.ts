import { describe, expect, it } from 'vitest';
import { SummaryError } from '../src/errors.js';
import { DRIVE_CODE_PATTERN, parseRebuildJobData } from '../src/job-data.js';

describe('parseRebuildJobData', () => {
  it.each([
    [{}, {}],
    [{ driveCode: 'drive_a' }, { driveCode: 'drive_a' }],
    // The job function refuses this code (invalid_drive_code).
    [{ driveCode: 'x; drop' }, { driveCode: 'x; drop' }],
  ])('TC-R1-04-62 (job data) %j is job data', (data, expected) => {
    expect(parseRebuildJobData(data)).toEqual(expected);
  });

  it.each([
    [{ driveCode: 'drive_a', extra: 1 }],
    [{ driveCode: 1 }],
    [null],
    [undefined],
    [[]],
    ['drive_a'],
  ])('TC-R1-04-62 (job data) %j is refused', (data) => {
    expect(() => parseRebuildJobData(data)).toThrow(SummaryError);
    try {
      parseRebuildJobData(data);
    } catch (e) {
      expect((e as SummaryError).code).toBe('invalid_job_data');
    }
  });
});

describe('DRIVE_CODE_PATTERN', () => {
  it.each(['drive_a', `a${'9'.repeat(52)}`])('TC-R1-04-57 (pattern) accepts %s', (code) => {
    expect(DRIVE_CODE_PATTERN.test(code)).toBe(true);
  });

  it.each([
    '',
    'Drive_A',
    'drive_a; drop table candidate_summary',
    'ড্রাইভ',
    '1a',
    `a${'9'.repeat(53)}`,
  ])('TC-R1-04-57 (pattern) refuses %j', (code) => {
    expect(DRIVE_CODE_PATTERN.test(code)).toBe(false);
  });
});
