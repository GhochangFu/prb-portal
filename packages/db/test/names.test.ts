import { describe, expect, it } from 'vitest';
import { driveDatabaseName, InvalidDriveCodeError } from '../src/index.js';

describe('driveDatabaseName', () => {
  it('TC-R1-02-18 gives prb_drive_<code> for the first and the last allowed code', () => {
    expect(driveDatabaseName('a')).toBe('prb_drive_a');
    expect(driveDatabaseName('wbp_constable_2026')).toBe('prb_drive_wbp_constable_2026');
    const longest = driveDatabaseName(`a${'b'.repeat(52)}`);
    expect(longest).toBe(`prb_drive_a${'b'.repeat(52)}`);
    expect(longest).toHaveLength(63);
  });

  it.each([
    `a${'b'.repeat(53)}`,
    '',
    'WBP_Constable',
    '1drive',
    'wbp-constable',
    'wbp constable',
    'wbp_constable_2026 ',
    'x; drop database prb_central',
    'x" owner prb_app --',
    'কনস্টেবল_২০২৬',
  ])('TC-R1-02-19 refuses the drive code %j', (code) => {
    let error: unknown;
    try {
      driveDatabaseName(code);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(InvalidDriveCodeError);
    expect((error as InvalidDriveCodeError).code).toBe('invalid_drive_code');
  });
});
